from __future__ import annotations

import json
import math
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import rutls

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "hivg.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
SPARK = ("https://query1.finance.yahoo.com/v7/finance/spark?symbols={syms}&range=1y&interval=1d",
         "https://query2.finance.yahoo.com/v8/finance/spark?symbols={syms}&range=1y&interval=1d")
DVOL = "https://www.deribit.com/api/v2/public/get_volatility_index_data?currency={c}&resolution=1D&start_timestamp={a}&end_timestamp={b}"
DAY = 86400
WINDOW = 21

INDICES = [
    ("VIX", "^VIX", "^GSPC", "S&P 500, 30 days", "S&P 500, 30 дней", "eq"),
    ("VIX9D", "^VIX9D", "^GSPC", "S&P 500, 9 days", "S&P 500, 9 дней", "eq"),
    ("VIX3M", "^VIX3M", "^GSPC", "S&P 500, 3 months", "S&P 500, 3 месяца", "eq"),
    ("VXN", "^VXN", "^NDX", "Nasdaq-100", "Nasdaq-100", "eq"),
    ("VXD", "^VXD", "^DJI", "Dow Jones", "Dow Jones", "eq"),
    ("VXAPL", "^VXAPL", "AAPL", "Apple", "Apple", "eq"),
    ("VXFXI", "^VXFXI", "FXI", "China large caps (FXI)", "Крупные компании Китая (FXI)", "eq"),
    ("VVIX", "^VVIX", None, "Volatility of VIX", "Волатильность VIX", "eq"),
    ("SKEW", "^SKEW", None, "S&P 500 tail risk (SKEW)", "Риск хвостов S&P 500 (SKEW)", "eq"),
    ("MOVE", "^MOVE", None, "US Treasuries, bp", "Трежерис США, б. п.", "rates"),
    ("VXTLT", "^VXTLT", "TLT", "Treasuries 20Y+ (TLT)", "Трежерис 20+ лет (TLT)", "rates"),
    ("OVX", "^OVX", "USO", "Crude oil (USO)", "Нефть (USO)", "cmd"),
    ("GVZ", "^GVZ", "GLD", "Gold (GLD)", "Золото (GLD)", "cmd"),
    ("VXSLV", "^VXSLV", "SLV", "Silver (SLV)", "Серебро (SLV)", "cmd"),
    ("VXGDX", "^VXGDX", "GDX", "Gold miners (GDX)", "Золотодобытчики (GDX)", "cmd"),
    ("DVOL", "BTC", "BTC-USD", "Bitcoin, 30 days (Deribit DVOL)", "Биткоин, 30 дней (Deribit DVOL)", "crypto"),
    ("ETHDVOL", "ETH", "ETH-USD", "Ether, 30 days (Deribit DVOL)", "Эфир, 30 дней (Deribit DVOL)", "crypto"),
]


def _get(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json,*/*"})
    with rutls.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _pairs(t, c):
    return [(int(a), float(b)) for a, b in zip(t or [], c or []) if a and isinstance(b, (int, float)) and b == b and b > 0]


def spark(symbols, fetch=_get):
    out = {}
    for i in range(0, len(symbols), 20):
        part = symbols[i:i + 20]
        q = ",".join(urllib.parse.quote(s, safe="") for s in part)
        for url in SPARK:
            try:
                d = fetch(url.format(syms=q))
            except Exception as e:
                print(f"  ! hivg {part[0]}…: {type(e).__name__}: {e}"[:200])
                continue
            got = {}
            if isinstance(d, dict) and isinstance(d.get("spark"), dict):
                for r in d["spark"].get("result") or []:
                    x = ((r or {}).get("response") or [None])[0]
                    if x and x.get("timestamp"):
                        got[r["symbol"]] = _pairs(x["timestamp"], (((x.get("indicators") or {}).get("quote") or [{}])[0] or {}).get("close"))
            elif isinstance(d, dict):
                for sym, r in d.items():
                    if isinstance(r, dict) and r.get("timestamp"):
                        got[sym] = _pairs(r["timestamp"], r.get("close"))
            got = {k: v for k, v in got.items() if v}
            if got:
                out.update(got)
                break
    return out


def dvol(coin, now, fetch=_get):
    b = int(now.timestamp() * 1000)
    d = fetch(DVOL.format(c=coin, a=b - 400 * DAY * 1000, b=b))
    rows = ((d or {}).get("result") or {}).get("data") or []
    return [(int(r[0] // 1000), float(r[4])) for r in rows if isinstance(r, list) and len(r) >= 5 and isinstance(r[4], (int, float))]


def realized(pairs, ann, n=WINDOW):
    out = {}
    lr = []
    for i in range(1, len(pairs)):
        lr.append((pairs[i][0], math.log(pairs[i][1] / pairs[i - 1][1])))
    for j in range(n - 1, len(lr)):
        w = [x for _, x in lr[j - n + 1:j + 1]]
        m = sum(w) / n
        out[_day(lr[j][0])] = math.sqrt(sum((x - m) ** 2 for x in w) / (n - 1)) * math.sqrt(ann) * 100
    return out


def _day(ts):
    return datetime.fromtimestamp(ts, timezone.utc).date().toordinal()


def series(k, pairs, under, ann, name, name_ru, g, since):
    by = {}
    for t, v in pairs:
        if t >= since:
            by[_day(t)] = v
    days = sorted(by)
    if len(days) < 60:
        return None
    rv = realized(under, ann) if under else {}
    d0 = days[0]
    vals = [by[d] for d in days]
    last, hist = vals[-1], sorted(vals)
    below = sum(1 for v in hist if v < last)
    prev = vals[-2]
    m1 = next((by[d] for d in reversed(days) if d <= days[-1] - 30), None)
    out = {"k": k, "name": name, "name_ru": name_ru, "g": g, "d0": datetime.fromordinal(d0).date().isoformat(),
           "t": [d - d0 for d in days], "v": [round(v, 2) for v in vals],
           "last": round(last, 2), "date": datetime.fromordinal(days[-1]).date().isoformat(), "chg": round(last - prev, 2),
           "chg_m": round(last - m1, 2) if m1 is not None else None, "hi": round(hist[-1], 2), "lo": round(hist[0], 2),
           "pct": round(below / (len(hist) - 1) * 100) if len(hist) > 1 else None}
    if rv:
        out["rv"] = [round(rv[d], 1) if d in rv else None for d in days]
        rl = next((rv[d] for d in reversed(days) if d in rv), None)
        out["rv_last"] = round(rl, 1) if rl is not None else None
    return out


def _stamp(now):
    return now.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build(now=None, path=OUT, fetch=_get, max_age_min=25):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            if datetime.fromisoformat(json.load(f)["updated"].replace("Z", "+00:00")) > now - timedelta(minutes=max_age_min):
                return 0
    except (OSError, ValueError, KeyError):
        pass
    syms = []
    for x in INDICES:
        for s in (x[1] if x[0] not in ("DVOL", "ETHDVOL") else None, x[2]):
            if s and s not in syms:
                syms.append(s)
    got = spark(syms, fetch)
    since = (now - timedelta(days=366)).timestamp()
    rows = []
    for k, sym, under, name, name_ru, g in INDICES:
        try:
            if k in ("DVOL", "ETHDVOL"):
                p, ann = dvol(sym, now, fetch), 365
            else:
                p, ann = got.get(sym) or [], 252
            s = series(k, p, got.get(under) if under else None, ann, name, name_ru, g, since)
            if s:
                if k in ("VIX9D", "VIX3M"):
                    s.pop("rv", None)
                rows.append(s)
        except Exception as e:
            print(f"  ! hivg {k}: {type(e).__name__}: {e}"[:200])
    if len(rows) < len(INDICES) * 0.6:
        print(f"  ! hivg: only {len(rows)} of {len(INDICES)}")
        return 0
    text = json.dumps({"updated": _stamp(now), "source": "Cboe, ICE (Yahoo Finance), Deribit", "window": WINDOW, "rows": rows},
                      ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return len(rows)


if __name__ == "__main__":
    print("volatility indices:", build(max_age_min=0))
