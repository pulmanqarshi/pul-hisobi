#!/usr/bin/env python3
"""Dollar kursini goldenpages.uz dan oladi va rates.json ni yangilaydi.
Agar sahifa tuzilishi o'zgarib, o'qib bo'lmasa - eski fayl o'zgarmaydi."""
import json, re, sys, urllib.request, html, datetime

URL = "https://www.goldenpages.uz/uz/kurs-obmena-dollara-v-uzbekistane/"
req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
raw = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "ignore")
raw = re.sub(r"(?is)<(script|style).*?</\1>", " ", raw)
text = html.unescape(re.sub(r"(?s)<[^>]+>", "\n", raw))
text = re.sub(r"[ \t\r\xa0]+", " ", text)
lines = [l.strip() for l in text.split("\n") if l.strip()]

def block(start, stop):
    i = next((k for k, l in enumerate(lines) if l.lower().startswith(start)), None)
    if i is None:
        return []
    out, k = [], i + 1
    while k < len(lines) and len(out) < 3:
        if stop and lines[k].lower().startswith(stop):
            break
        m = re.fullmatch(r"(\d{2}) ?(\d{3})", lines[k])
        if m and k > 0:
            name = lines[k - 1]
            out.append([name.title().replace("'S", "'s"), int(m.group(1) + m.group(2))])
        k += 1
    return out

buy = block("sotib olish", "sotish")
sell = block("sotish", "bugungi")
m = re.search(r"kursi:?\s*([\d ]+[.,]\d+)\s*so", text)
if len(buy) < 3 or len(sell) < 3:
    print("Parse qilib bo'lmadi, fayl o'zgarmadi"); sys.exit(0)

d = json.load(open("rates.json", encoding="utf-8"))
d["usd"]["buy"], d["usd"]["sell"] = buy, sell
if m:
    d["usd"]["cbu"] = float(m.group(1).replace(" ", "").replace(",", "."))
d["updated"] = (datetime.datetime.utcnow() + datetime.timedelta(hours=5)).strftime("%Y-%m-%d %H:%M")
json.dump(d, open("rates.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("OK", buy, sell)
