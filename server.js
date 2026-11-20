// Mening 3D dunyom — umumiy (ko'p o'yinchi) server
// Ishga tushirish: Node.js o'rnatilgan kompyuterda  node server.js  (yoki start_server.bat ni ikki marta bosing)
// Qo'shimcha dastur (npm install) KERAK EMAS. Internet ham kerak emas, faqat bir xil Wi-Fi/LAN.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = process.env.PORT || 3000;
const HTML = path.join(__dirname, 'Dunyo_3D.html');
const SAVE = path.join(__dirname, 'dunyo_saqlash.json');
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PLAYERS = 12;
const NX = 300, NY = 36, NZ = 300;

// ---- umumiy dunyo: o'zgargan bloklar (saqlanadi) ----
// Har bir xona (2 xonali raqam) o'z dunyosiga ega
const rooms = new Map(); // kod -> Map(indeks -> blok)
const roomEdits = code => { let m = rooms.get(code); if (!m) { m = new Map(); rooms.set(code, m); } return m; };
try {
  const j = JSON.parse(fs.readFileSync(SAVE, 'utf8'));
  if (j.v === 2 && j.rooms) for (const k of Object.keys(j.rooms)) rooms.set(k, new Map(j.rooms[k]));
  else if (j.v === 1 && Array.isArray(j.e)) rooms.set('00', new Map(j.e));
  console.log('Oldingi dunyolar yuklandi: ' + rooms.size + ' ta xona');
} catch (e) {}
let dirty = false;
function saveNow() {
  try {
    const o = {};
    for (const [k, m] of rooms) if (m.size) o[k] = [...m];
    fs.writeFileSync(SAVE, JSON.stringify({ v: 2, rooms: o })); dirty = false;
  } catch (e) {}
}
setInterval(() => { if (dirty) saveNow(); }, 5000);
process.on('SIGINT', () => { saveNow(); process.exit(0); });

// ---- HTTP: o'yin faylini beradi ----
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/' || u === '/Dunyo_3D.html') {
    fs.readFile(HTML, (err, d) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end("Dunyo_3D.html topilmadi. server.js bilan bir papkada turishi kerak.");
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(d);
    });
    return;
  }
  res.writeHead(404); res.end('404');
});

// ---- WebSocket (qo'lda yozilgan, kutubxonasiz) ----
const clients = new Map();
let nextId = 1;

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || clients.size >= MAX_PLAYERS) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const c = { id: nextId++, room: '00', socket, buf: Buffer.alloc(0), name: '', hero: 0, p: null, joined: false, alive: true };
  clients.set(c.id, c);
  socket.on('data', d => { c.buf = Buffer.concat([c.buf, d]); parse(c); });
  socket.on('close', () => drop(c));
  socket.on('error', () => drop(c));
});

function parse(c) {
  while (c.buf.length >= 2) {
    const b0 = c.buf[0], b1 = c.buf[1], op = b0 & 15, masked = (b1 & 128) !== 0;
    let len = b1 & 127, off = 2;
    if (len === 126) { if (c.buf.length < 4) return; len = c.buf.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (c.buf.length < 10) return; len = Number(c.buf.readBigUInt64BE(2)); off = 10; }
    const need = off + (masked ? 4 : 0) + len;
    if (c.buf.length < need) return;
    let payload = c.buf.slice(off + (masked ? 4 : 0), need);
    if (masked) {
      const m = c.buf.slice(off, off + 4);
      payload = Buffer.from(payload);
      for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3];
    }
    c.buf = c.buf.slice(need);
    if (op === 8) { c.socket.end(); return; }
    if (op === 9) { sendRaw(c, 10, payload); continue; }
    if (op === 1) { try { onMsg(c, JSON.parse(payload.toString('utf8'))); } catch (e) {} }
  }
}

function sendRaw(c, op, payload) {
  if (!c.alive) return;
  let hdr;
  const n = payload.length;
  if (n < 126) hdr = Buffer.from([0x80 | op, n]);
  else if (n < 65536) { hdr = Buffer.alloc(4); hdr[0] = 0x80 | op; hdr[1] = 126; hdr.writeUInt16BE(n, 2); }
  else { hdr = Buffer.alloc(10); hdr[0] = 0x80 | op; hdr[1] = 127; hdr.writeBigUInt64BE(BigInt(n), 2); }
  try { c.socket.write(Buffer.concat([hdr, payload])); } catch (e) {}
}
const send = (c, obj) => sendRaw(c, 1, Buffer.from(JSON.stringify(obj)));
function bcast(obj, except, room) {
  const b = Buffer.from(JSON.stringify(obj));
  for (const o of clients.values()) if (o !== except && o.joined && o.room === (except ? except.room : room)) sendRaw(o, 1, b);
}
function drop(c) {
  if (!c.alive) return;
  c.alive = false;
  clients.delete(c.id);
  if (c.joined) { bcast({ t: 'leave', id: c.id }, null, c.room); console.log('- ' + c.name + ' chiqib ketdi (' + countJoined() + ' ta o\'yinchi)'); }
}
const countJoined = () => [...clients.values()].filter(c => c.joined).length;
const num = v => (typeof v === 'number' && isFinite(v)) ? v : 0;

function onMsg(c, m) {
  if (m.t === 'join') {
    c.room = /^\d{2}$/.test(String(m.room)) ? String(m.room) : '00';
    c.name = String(m.name || 'Mehmon').slice(0, 14);
    c.hero = (m.hero | 0) & 7;
    c.p = { x: num(m.pos && m.pos[0]), y: num(m.pos && m.pos[1]), z: num(m.pos && m.pos[2]), yaw: 0, ph: 0, amt: 0, air: false };
    const players = [];
    for (const o of clients.values()) if (o !== c && o.joined && o.room === c.room) players.push(Object.assign({ id: o.id, name: o.name, hero: o.hero }, o.p));
    send(c, { t: 'welcome', id: c.id, room: c.room, edits: [...roomEdits(c.room)], players });
    c.joined = true;
    bcast(Object.assign({ t: 'join', id: c.id, name: c.name, hero: c.hero }, c.p), c);
    console.log('+ ' + c.name + ' [xona ' + c.room + '] qo\'shildi (' + countJoined() + ' ta o\'yinchi)');
  } else if (m.t === 'p' && c.joined) {
    c.p = { x: num(m.x), y: num(m.y), z: num(m.z), yaw: num(m.yaw), ph: num(m.ph), amt: num(m.amt), air: !!m.air };
    bcast(Object.assign({ t: 'p', id: c.id }, c.p), c);
  } else if (m.t === 'set' && c.joined) {
    const i = m.i | 0, v = m.v | 0;
    if (i < 0 || i >= NX * NY * NZ || v < 0 || v > 40) return;
    roomEdits(c.room).set(i, v); dirty = true;
    bcast({ t: 'set', i, v }, c);
  }
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('=== Mening 3D dunyom serveri ishga tushdi ===');
  console.log('Bolalar brauzerga (Chrome/Edge) shu manzillardan BIRINI yozsin:');
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log('    http://' + a.address + ':' + PORT);
  }
  console.log('(Shu kompyuterning o\'zida:  http://localhost:' + PORT + ')');
  console.log('');
  console.log('To\'xtatish: shu oynada Ctrl+C yoki oynani yoping.');
  console.log('Dunyo "dunyo_saqlash.json" fayliga avtomatik saqlanadi. Yangidan boshlash uchun shu faylni o\'chiring.');
  console.log('');
});
