from __future__ import annotations

import json
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import rutls

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "ccrv.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
SPARK = ("https://query1.finance.yahoo.com/v7/finance/spark?symbols={syms}&range=1mo&interval=1d",
         "https://query2.finance.yahoo.com/v8/finance/spark?symbols={syms}&range=1mo&interval=1d")
CODES = "FGHJKMNQUVXZ"
DAY = 86400

COMMODITIES = [
    ("CL", "NYM", CODES, 13, "WTI crude", "Нефть WTI", "$/bbl", "energy"),
    ("NG", "NYM", CODES, 13, "Natural gas (Henry Hub)", "Газ (Henry Hub)", "$/MMBtu", "energy"),
    ("HO", "NYM", CODES, 12, "Heating oil (ULSD)", "Дизельное топливо (ULSD)", "$/gal", "energy"),
    ("RB", "NYM", CODES, 12, "Gasoline (RBOB)", "Бензин (RBOB)", "$/gal", "energy"),
    ("GC", "CMX", "GJMQVZ", 7, "Gold", "Золото", "$/oz", "metals"),
    ("SI", "CMX", "FHKNUZ", 7, "Silver", "Серебро", "$/oz", "metals"),
    ("HG", "CMX", "HKNUZ", 7, "Copper", "Медь", "$/lb", "metals"),
    ("PL", "NYM", "FJNV", 5, "Platinum", "Платина", "$/oz", "metals"),
    ("ZC", "CBT", "HKNUZ", 7, "Corn", "Кукуруза", "¢/bu", "ags"),
    ("ZW", "CBT", "HKNUZ", 7, "Wheat", "Пшеница", "¢/bu", "ags"),
    ("ZS", "CBT", "FHKNQUX", 8, "Soybeans", "Соя", "¢/bu", "ags"),
    ("KC", "NYB", "HKNUZ", 6, "Coffee", "Кофе", "¢/lb", "ags"),
    ("SB", "NYB", "HKNV", 6, "Sugar", "Сахар", "¢/lb", "ags"),
    ("CC", "NYB", "HKNUZ", 6, "Cocoa", "Какао", "$/t", "ags"),
    ("LE", "CME", "GJMQVZ", 6, "Live cattle", "Живой скот", "¢/lb", "ags"),
    ("HE", "CME", "GJKMNQVZ", 7, "Lean hogs", "Свиньи", "¢/lb", "ags"),
]


def _get(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json,*/*"})
    with rutls.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def contracts(root, ex, months, n, now):
    out, y, m = [], now.year, now.month
    for k in range(30):
        mm, yy = (m - 1 + k) % 12, y + (m - 1 + k) // 12
        if CODES[mm] in months:
            out.append((f"{root}{CODES[mm]}{yy % 100:02d}.{ex}", f"{yy:04d}-{mm + 1:02d}"))
        if len(out) >= n + 1:
            break
    return out


def parse_spark(d):
    out = {}
    if isinstance(d, dict) and isinstance(d.get("spark"), dict):
        for r in d["spark"].get("result") or []:
            x = ((r or {}).get("response") or [None])[0]
            if not x:
                continue
            q = ((x.get("indicators") or {}).get("quote") or [{}])[0] or {}
            meta = x.get("meta") or {}
            out[r.get("symbol")] = {"t": x.get("timestamp") or [], "c": q.get("close") or [], "px": meta.get("regularMarketPrice"),
                                    "at": meta.get("regularMarketTime")}
    elif isinstance(d, dict):
        for sym, r in d.items():
            if isinstance(r, dict) and r.get("timestamp"):
                out[sym] = {"t": r["timestamp"], "c": r.get("close") or [], "px": r.get("regularMarketPrice"), "at": None}
    return out


def spark(symbols, fetch=_get, workers=4):
    def one(part):
        q = ",".join(urllib.parse.quote(s, safe="") for s in part)
        for url in SPARK:
            try:
                got = parse_spark(fetch(url.format(syms=q)))
                if got:
                    return got
            except Exception as e:
                print(f"  ! curves {part[0]}…: {type(e).__name__}: {e}"[:200])
        return {}
    out = {}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for got in ex.map(one, [symbols[i:i + 20] for i in range(0, len(symbols), 20)]):
            out.update(got)
    return out


def _num(v):
    return isinstance(v, (int, float)) and v == v and v > 0


def point(s, now_ts):
    pairs = [(t, c) for t, c in zip(s.get("t") or [], s.get("c") or []) if t and _num(c)]
    if len(pairs) < 5 or now_ts - pairs[-1][0] > 8 * DAY:
        return None
    px = pairs[-1][1]
    if _num(s.get("px")) and s.get("at") and s["at"] >= pairs[-1][0] and now_ts - s["at"] < 4 * DAY:
        px = s["px"]

    def ago(days):
        old = [c for t, c in pairs if t <= now_ts - days * DAY]
        return old[-1] if old else None
    return {"px": px, "w": ago(6.5), "mo": pairs[0][1] if pairs[0][0] <= now_ts - 20 * DAY else None}


def clean(rows):
    out = list(rows)
    i = 1
    while i < len(out) - 1:
        a, b, c = out[i - 1]["px"], out[i]["px"], out[i + 1]["px"]
        mid = (a + c) / 2
        if max(a, c) / min(a, c) < 1.15 and abs(b / mid - 1) > 0.25:
            del out[i]
            continue
        i += 1
    return out


def _stamp(now):
    return now.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build(now=None, path=OUT, fetch=_get, max_age_min=20):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            if datetime.fromisoformat(json.load(f)["updated"].replace("Z", "+00:00")) > now - timedelta(minutes=max_age_min):
                return 0
    except (OSError, ValueError, KeyError):
        pass
    plan = [(c, contracts(c[0], c[1], c[2], c[3], now)) for c in COMMODITIES]
    got = spark([s for _, cs in plan for s, _ in cs], fetch)
    out, now_ts = [], now.timestamp()
    for c, cs in plan:
        rows = []
        for sym, month in cs:
            p = point(got[sym], now_ts) if sym in got else None
            if p:
                rows.append(dict(m=month, s=sym, **p))
        rows = clean(rows)[:c[3]]
        if len(rows) >= 3:
            out.append({"k": c[0], "name": c[4], "name_ru": c[5], "unit": c[6], "g": c[7], "rows": rows})
    if len(out) < len(COMMODITIES) * 0.6:
        print(f"  ! curves: only {len(out)} of {len(COMMODITIES)}")
        return 0
    text = json.dumps({"updated": _stamp(now), "source": "CME, ICE via Yahoo Finance", "curves": out}, ensure_ascii=False,
                      separators=(",", ":"), allow_nan=False)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return len(out)


if __name__ == "__main__":
    t0 = time.time()
    print("curves:", build(max_age_min=0), f"{time.time() - t0:.1f}s")
