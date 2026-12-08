from __future__ import annotations

import json
import math
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import rutls

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "perf.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
SPARK = ("https://query1.finance.yahoo.com/v7/finance/spark?symbols={syms}&range={r}&interval={i}",
         "https://query2.finance.yahoo.com/v8/finance/spark?symbols={syms}&range={r}&interval={i}")
CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range={r}&interval={i}&includePrePost=false"
ISS = "https://iss.moex.com/iss/engines/stock/markets/index/securities/{s}/candles.json?iss.meta=off&interval={i}&from={f}&start={n}"
DAY = 86400
YEAR = 365.25 * DAY

MKT = {
    "S&P": ("^GSPC", "S&P 500", "S&P 500"), "Nasdaq": ("^IXIC", "Nasdaq", "Nasdaq"), "DJI": ("^DJI", "Dow Jones", "Dow Jones"),
    "RTY": ("^RUT", "Russell 2000", "Russell 2000"), "VIX": ("^VIX", "VIX", "VIX"), "SX5E": ("^STOXX50E", "Euro Stoxx 50", "Euro Stoxx 50"),
    "DAX": ("^GDAXI", "DAX", "DAX"), "UKX": ("^FTSE", "FTSE 100", "FTSE 100"), "CAC": ("^FCHI", "CAC 40", "CAC 40"),
    "NKY": ("^N225", "Nikkei 225", "Nikkei 225"), "HSI": ("^HSI", "Hang Seng", "Hang Seng"),
    "SHCOMP": ("000001.SS", "Shanghai Composite", "Шанхай"), "SENSEX": ("^BSESN", "Sensex", "Sensex"),
    "IMOEX": (None, "MOEX Russia index", "Индекс Мосбиржи"), "DXY": ("DX-Y.NYB", "US Dollar Index", "Индекс доллара"),
    "EUR/USD": ("EURUSD=X", "EUR/USD", "EUR/USD"), "USDJPY": ("JPY=X", "USD/JPY", "USD/JPY"), "GBPUSD": ("GBPUSD=X", "GBP/USD", "GBP/USD"),
    "USDCNY": ("CNY=X", "USD/CNY", "USD/CNY"), "USDCHF": ("CHF=X", "USD/CHF", "USD/CHF"), "USD/RUB": ("RUB=X", "USD/RUB", "USD/RUB"),
    "CNY/RUB": ("CNYRUB=X", "CNY/RUB", "CNY/RUB"), "Brent": ("BZ=F", "Brent crude", "Нефть Brent"), "WTI": ("CL=F", "WTI crude", "Нефть WTI"),
    "Газ": ("NG=F", "Natural gas", "Газ"), "Золото": ("GC=F", "Gold", "Золото"), "Серебро": ("SI=F", "Silver", "Серебро"),
    "Платина": ("PL=F", "Platinum", "Платина"), "Медь": ("HG=F", "Copper", "Медь"), "Пшеница": ("ZW=F", "Wheat", "Пшеница"),
}
FUTURES = ("ES=F NQ=F YM=F RTY=F NKD=F ZT=F ZF=F ZN=F ZB=F 6E=F 6J=F 6B=F 6C=F 6A=F 6S=F CL=F BZ=F NG=F RB=F HO=F "
           "GC=F SI=F HG=F PL=F PA=F ZC=F ZW=F ZS=F KC=F SB=F CC=F CT=F LE=F HE=F BTC=F").split()
WORLD = ["S&P", "Nasdaq", "DJI", "RTY", "VIX", "SX5E", "DAX", "UKX", "CAC", "NKY", "HSI", "SHCOMP", "SENSEX", "IMOEX",
         "DXY", "EUR/USD", "USDJPY", "GBPUSD", "USDCNY", "USDCHF", "USD/RUB", "CNY/RUB",
         "Brent", "WTI", "Газ", "Золото", "Серебро", "Платина", "Медь", "Пшеница"]
FX = ("EURUSD=X GBPUSD=X AUDUSD=X NZDUSD=X JPY=X CHF=X CAD=X CNY=X HKD=X SGD=X KRW=X INR=X IDR=X TWD=X SEK=X NOK=X "
      "PLN=X HUF=X TRY=X RUB=X KZT=X ZAR=X BRL=X MXN=X AED=X ILS=X").split()
FUNDS = ("SPY QQQ DIA IWM VTI EFA VGK EWJ EEM FXI INDA EWZ XLK XLF XLE XLV XLY XLP XLI XLU XLB XLRE XLC SMH "
         "TLT IEF SHY LQD HYG TIP EMB GLD SLV USO UNG DBA VNQ IBIT").split()
LINKERS = "TIP SCHP STIP VTIP LTPZ WIP INXG.L IBCI.AS XGIU.DE SGIL.L".split()
_WEEKLY: dict = {}


def _get(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json,*/*"})
    with rutls.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def items():
    out, seen = [], set()
    for s in WORLD:
        y, en, ru = MKT[s]
        out.append({"s": s, "key": s, "y": y, "name": en, "name_ru": ru})
    for s in FUTURES + FX:
        out.append({"s": s, "key": s, "y": s, "name": None, "name_ru": None})
    for s in FUNDS:
        out.append({"s": s, "key": s, "y": s.replace(".", "-"), "name": None, "name_ru": None})
    for s in LINKERS:
        out.append({"s": s, "key": s, "y": s, "name": None, "name_ru": None})
    return [x for x in out if not (x["s"] in seen or seen.add(x["s"]))]


def _pairs(t, c):
    o = {"t": [], "c": []}
    for a, b in zip(t or [], c or []):
        if b is not None and a is not None:
            o["t"].append(a)
            o["c"].append(b)
    return o


def spark_series(d):
    out = {}
    if isinstance(d, dict) and isinstance(d.get("spark"), dict) and isinstance(d["spark"].get("result"), list):
        for r in d["spark"]["result"]:
            x = ((r or {}).get("response") or [None])[0]
            q = (((x or {}).get("indicators") or {}).get("quote") or [None])[0] if x else None
            c = (q or {}).get("close")
            if x and x.get("timestamp") and c and r.get("symbol"):
                out[r["symbol"]] = _pairs(x["timestamp"], c)
    elif isinstance(d, dict):
        for sym, r in d.items():
            if isinstance(r, dict) and r.get("timestamp") and r.get("close"):
                out[sym] = _pairs(r["timestamp"], r["close"])
    return out


def spark(symbols, rng, interval, fetch=_get, workers=4):
    def one(part):
        q = ",".join(urllib.parse.quote(s, safe="") for s in part)
        err = "empty answer"
        for url in SPARK:
            try:
                got = spark_series(fetch(url.format(syms=q, r=rng, i=interval)))
                if got:
                    return got
            except Exception as e:
                err = f"{type(e).__name__}: {e}"
        print(f"  ! Yahoo {rng} ({part[0]}…): {err}"[:200])
        return {}
    out = {}
    parts = [symbols[i:i + 20] for i in range(0, len(symbols), 20)]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for got in ex.map(one, parts):
            out.update(got)
    return out


def chart(sym, rng, fetch=_get):
    d = fetch(CHART.format(sym=urllib.parse.quote(sym, safe=""), r=rng, i="1wk" if rng == "5y" else "1d"))
    r = (((d or {}).get("chart") or {}).get("result") or [None])[0]
    if not r or not r.get("timestamp"):
        raise ValueError("Yahoo: no data")
    q = ((r.get("indicators") or {}).get("quote") or [{}])[0] or {}
    out = _pairs(r["timestamp"], q.get("close"))
    meta = r.get("meta") or {}
    out["name"] = meta.get("longName") or meta.get("shortName") or sym
    return out


def moex_index(s, rng, now, fetch=_get):
    days = 1827 if rng == "5y" else 366
    since = (now - timedelta(days=days)).date().isoformat()
    rows = []
    for start in range(0, 3000, 500):
        d = fetch(ISS.format(s=s, i=7 if days > 900 else 24, f=since, n=start))
        cols = d["candles"]["columns"]
        part = d["candles"]["data"]
        for r in part:
            t = datetime.fromisoformat(r[cols.index("begin")].replace(" ", "T") + "+03:00").timestamp()
            rows.append((int(math.floor(t)), r[cols.index("close")]))
        if len(part) < 500:
            break
    seen, t, c = set(), [], []
    for a, b in sorted((x for x in rows if x[0] > 0), key=lambda x: x[0]):
        if a in seen:
            continue
        seen.add(a)
        t.append(a)
        c.append(b)
    out = _pairs(t, c)
    out["name"] = s
    return out


def _at(series, ts):
    t, c = series["t"], series["c"]
    if not t:
        return None
    i = 0
    while i < len(t) - 1 and t[i + 1] <= ts:
        i += 1
    return c[i] if t[i] <= ts else None


def _ratio(last, v):
    return (last / v - 1) * 100 if v else None


def _round(x):
    if x is None or not math.isfinite(x):
        return None
    return math.floor(x * 100 + 0.5) / 100


def returns_from(daily, weekly=None):
    out = {}
    n = len(daily["t"])
    if n < 2:
        return out
    last, tl = daily["c"][-1], daily["t"][-1]
    now = datetime.fromtimestamp(tl, timezone.utc)
    out["1d"] = _ratio(last, daily["c"][-2])
    for k, days in (("1w", 7), ("1m", 30.4), ("3m", 91.3), ("6m", 182.6), ("1y", 365.25)):
        out[k] = _ratio(last, _at(daily, tl - days * DAY))
    y, m = now.year, now.month - 1
    for k, start in (("mtd", datetime(y, m + 1, 1, tzinfo=timezone.utc)), ("qtd", datetime(y, m // 3 * 3 + 1, 1, tzinfo=timezone.utc)),
                     ("ytd", datetime(y, 1, 1, tzinfo=timezone.utc))):
        out[k] = _ratio(last, _at(daily, start.timestamp() - 1))
    wt = (weekly or {}).get("t") or []
    if out["1y"] is None and wt:
        out["1y"] = _ratio(last, _at(weekly, tl - YEAR))
    if wt:
        for k, yrs in (("2y", 2), ("3y", 3), ("5y", 5)):
            ts = tl - yrs * YEAR
            if wt[0] > ts + 14 * DAY:
                out[k] = None
                continue
            v = _at(weekly, ts)
            out[k] = (math.pow(last / v, 1 / yrs) - 1) * 100 if v and last / v >= 0 else None
    return {k: _round(v) for k, v in out.items()}


def _fallback(x, now, fetch):
    if x["y"] is None and x["s"] == "IMOEX":
        d = moex_index("IMOEX", "1y", now, fetch)
        try:
            w = moex_index("IMOEX", "5y", now, fetch)
        except Exception:
            w = None
        return d, w
    d = chart(x["y"], "1y", fetch)
    try:
        w = chart(x["y"], "5y", fetch)
    except Exception:
        w = None
    return d, w


def _stamp(now):
    return now.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build(now=None, path=OUT, fetch=_get, max_age_min=4, weekly_h=6):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    try:
        if datetime.fromisoformat(str(old.get("updated", "")).replace("Z", "+00:00")) > now - timedelta(minutes=max_age_min):
            return 0
    except ValueError:
        pass
    lst = items()
    ys = list(dict.fromkeys(x["y"] for x in lst if x["y"]))
    daily = spark(ys, "1y", "1d", fetch)
    if not daily:
        return 0
    if _WEEKLY.get("at", 0) < time.time() - weekly_h * 3600 or not _WEEKLY.get("d"):
        got = spark(ys, "5y", "1wk", fetch)
        if got:
            _WEEKLY.update(at=time.time(), d=got)
    weekly = _WEEKLY.get("d") or {}

    def one(x):
        d, w = daily.get(x["y"]) if x["y"] else None, weekly.get(x["y"]) if x["y"] else None
        name = x["name"]
        if not d or len(d["c"]) < 2:
            d, w = _fallback(x, now, fetch)
            name = name or d.get("name")
        px = d["c"][-1] if d["c"] else None
        if not isinstance(px, (int, float)) or not math.isfinite(px):
            raise ValueError("no history")
        return {"s": x["s"], "key": x["key"], "name": name, "name_ru": x["name_ru"], "px": px, "r": returns_from(d, w)}
    rows, errors = [], []
    with ThreadPoolExecutor(max_workers=4) as ex:
        jobs = [(x, ex.submit(one, x)) for x in lst]
    for x, job in jobs:
        try:
            rows.append(job.result())
        except Exception as e:
            errors.append(f"{x['s']}: {type(e).__name__}: {e}"[:120])
    if len(rows) < len(lst) * 0.6:
        for e in errors[:3]:
            print("  ! returns", e)
        return 0
    for e in errors[:3]:
        print("  ! returns", e)
    text = json.dumps({"updated": _stamp(now), "source": "Yahoo Finance, MOEX", "rows": rows}, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return len(rows)


if __name__ == "__main__":
    print("returns:", build(max_age_min=0))
