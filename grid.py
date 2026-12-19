from __future__ import annotations

import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "grid.json")
CONFIG = os.path.join(HERE, "docs", "config.json")
RELAY_H = 6
_relay_since = 0.0
EIA = "https://api.eia.gov/v2/electricity/rto/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
DAYS = 8

REGIONS = [
    ("US48", ["Lower 48 states", "48 штатов", "美国本土48州", "الولايات الـ48 المتجاورة"]),
    ("CAL", ["California", "Калифорния", "加利福尼亚", "كاليفورنيا"]),
    ("CAR", ["Carolinas", "Каролины", "卡罗来纳", "كارولينا"]),
    ("CENT", ["Central", "Центр", "中部", "الوسط"]),
    ("FLA", ["Florida", "Флорида", "佛罗里达", "فلوريدا"]),
    ("MIDA", ["Mid-Atlantic", "Средняя Атлантика", "中大西洋", "وسط الأطلسي"]),
    ("MIDW", ["Midwest", "Средний Запад", "中西部", "الغرب الأوسط"]),
    ("NE", ["New England", "Новая Англия", "新英格兰", "نيو إنجلاند"]),
    ("NY", ["New York", "Нью-Йорк", "纽约", "نيويورك"]),
    ("NW", ["Northwest", "Северо-Запад", "西北部", "الشمال الغربي"]),
    ("SE", ["Southeast", "Юго-Восток", "东南部", "الجنوب الشرقي"]),
    ("SW", ["Southwest", "Юго-Запад", "西南部", "الجنوب الغربي"]),
    ("TEN", ["Tennessee", "Теннесси", "田纳西", "تينيسي"]),
    ("TEX", ["Texas", "Техас", "得克萨斯", "تكساس"]),
]
FUELS = [
    ("NG", ["natural gas"], ["Gas", "Газ", "天然气", "الغاز"]),
    ("NUC", ["nuclear"], ["Nuclear", "Атом", "核能", "النووية"]),
    ("COL", ["coal"], ["Coal", "Уголь", "煤炭", "الفحم"]),
    ("WND", ["wind"], ["Wind", "Ветер", "风能", "الرياح"]),
    ("SUN", ["solar"], ["Solar", "Солнце", "太阳能", "الشمسية"]),
    ("WAT", ["hydro"], ["Hydro", "ГЭС", "水电", "الكهرومائية"]),
    ("BAT", ["battery", "storage", "pumped"], ["Storage", "Накопители", "储能", "التخزين"]),
    ("OIL", ["petroleum", "oil"], ["Oil", "Нефть", "石油", "النفط"]),
    ("OTH", [], ["Other", "Прочее", "其他", "أخرى"]),
]


def _q(key, route, facets, start, end=None, offset=0, length=5000):
    q = [("api_key", key), ("frequency", "hourly"), ("data[0]", "value"), ("start", start)] + ([("end", end)] if end else []) + [
        ("sort[0][column]", "period"), ("sort[0][direction]", "desc"), ("offset", str(offset)), ("length", str(length))]
    for k, vals in facets:
        q += [(f"facets[{k}][]", v) for v in vals]
    return EIA + route + "/data/?" + urllib.parse.urlencode(q)


def _get(url, timeout=60, tries=2):
    for i in range(tries):
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            body = e.read()[:200].decode("utf-8", "replace") if hasattr(e, "read") else ""
            if i + 1 >= tries or e.code < 500:
                raise RuntimeError(f"HTTP {e.code}: {body}") from None
        except (TimeoutError, OSError):
            if i + 1 >= tries:
                raise
        time.sleep(5)


def _worker():
    url = os.environ.get("WORKER_URL", "").strip()
    if not url:
        try:
            with open(CONFIG, encoding="utf-8") as f:
                url = (json.load(f).get("api") or "").strip()
        except (FileNotFoundError, ValueError, AttributeError):
            url = ""
    tok = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    if not url or not tok:
        return None
    return url.rstrip("/"), hashlib.sha256(("econnews-sync:" + tok).encode()).hexdigest()


def _via_worker(url, w, timeout=60):
    req = urllib.request.Request(w[0] + "/eia/" + url[len(EIA):], headers={"Authorization": "Bearer " + w[1], "User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"via the bot server: HTTP {e.code}: {e.read()[:120].decode('utf-8', 'replace')}") from None


def fetch(url):
    global _relay_since
    w = _worker() if url.startswith(EIA) else None
    if w and time.time() - _relay_since < RELAY_H * 3600:
        return _via_worker(url, w)
    try:
        return _get(url)
    except RuntimeError as e:
        if not w or not str(e).startswith("HTTP 403"):
            raise
        print("  EIA refused the grid request from this server — asking through the bot server")
        _relay_since = time.time()
        return _via_worker(url, w)


def _rows(payload):
    return ((payload or {}).get("response") or {}).get("data") or []


def fetch_all(fetch, key, route, facets, start, end=None, pages=6, length=5000):
    out = []
    for p in range(pages):
        rows = _rows(fetch(_q(key, route, facets, start, end, p * length, length)))
        out += rows
        if len(rows) < length:
            break
    return out


def _v(r):
    try:
        return float(r.get("value"))
    except (TypeError, ValueError):
        return None


def _ts(p):
    try:
        return int(datetime.strptime(str(p)[:13], "%Y-%m-%dT%H").replace(tzinfo=timezone.utc).timestamp())
    except ValueError:
        return None


def fuel_of(name):
    n = str(name or "").lower()
    for k, words, _ in FUELS:
        if any(w in n for w in words):
            return k
    return "OTH"


def demand(rows):
    by = {}
    for r in rows:
        t, v = _ts(r.get("period")), _v(r)
        reg, typ = str(r.get("respondent") or ""), str(r.get("type") or "")
        if t is None or v is None or typ not in ("D", "DF"):
            continue
        by.setdefault(reg, {}).setdefault(t, {})[typ] = v
    return by


def mix(rows):
    by = {}
    for r in rows:
        t, v = _ts(r.get("period")), _v(r)
        if t is None or v is None:
            continue
        f = fuel_of(r.get("type-name") or r.get("fueltype"))
        slot = by.setdefault(t, {})
        slot[f] = slot.get(f, 0.0) + v
    return by


def build(now=None, path=OUT, fetch=fetch, max_age_h=0.9):
    key = os.environ.get("EIA_API_KEY", "").strip()
    if not key:
        return 0
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    start = (now - timedelta(days=DAYS)).strftime("%Y-%m-%dT%H")
    ly = now - timedelta(days=364)
    regions = [r[0] for r in REGIONS[1:]]
    try:
        dem = demand(fetch_all(fetch, key, "region-data", [("respondent", ["US48"]), ("type", ["D", "DF"])], start))
        reg = demand(fetch_all(fetch, key, "region-data", [("respondent", regions), ("type", ["D"])], start))
    except Exception as e:
        print(f"  ! EIA grid: {type(e).__name__}: {e}"[:300])
        return 0
    try:
        for code, by in demand(fetch_all(fetch, key, "region-data", [("respondent", regions), ("type", ["DF"])],
                                         (now - timedelta(days=2)).strftime("%Y-%m-%dT%H"))).items():
            for t, v in by.items():
                reg.setdefault(code, {}).setdefault(t, {}).update(v)
    except Exception as e:
        print(f"  ! EIA grid, regional forecasts: {type(e).__name__}: {e}"[:300])
    dem.update({k: v for k, v in reg.items() if k != "US48"})
    try:
        mx = mix(fetch_all(fetch, key, "fuel-type-data", [("respondent", ["US48"])], (now - timedelta(days=3)).strftime("%Y-%m-%dT%H")))
    except Exception as e:
        print(f"  ! EIA grid, generation mix: {type(e).__name__}: {e}"[:300])
        mx = {}
    try:
        last_year = demand(fetch_all(fetch, key, "region-data", [("respondent", ["US48"]), ("type", ["D"])],
                                     (ly - timedelta(days=DAYS)).strftime("%Y-%m-%dT%H"), ly.strftime("%Y-%m-%dT%H"), pages=1)).get("US48") or {}
    except Exception as e:
        print(f"  ! EIA grid, a year ago: {type(e).__name__}: {e}"[:200])
        last_year = {}
    us = dem.get("US48") or {}
    pts = sorted(t for t in us if us[t].get("D") is not None)
    if len(pts) < 24:
        return 0
    series = [[t, round(us[t]["D"]), round(us[t]["DF"]) if us[t].get("DF") is not None else None] for t in sorted(us)]
    regs = []
    for code, names in REGIONS[1:]:
        s = dem.get(code) or {}
        ts = sorted(t for t in s if s[t].get("D") is not None)
        if not ts:
            continue
        t1 = ts[-1]
        wk = (s.get(t1 - 7 * 86400) or {}).get("D")
        day = [s[t]["D"] for t in ts if t > t1 - 86400]
        regs.append({"id": code, "n": names, "t": t1, "d": round(s[t1]["D"]), "df": round(s[t1]["DF"]) if s[t1].get("DF") is not None else None,
                     "wk": round(wk) if wk is not None else None, "pk": round(max(day)) if day else None,
                     "h": [[t, round(s[t]["D"])] for t in ts if t > t1 - 3 * 86400]})
    mts = sorted(t for t in mx if sum(mx[t].values()) > 0)
    fuels = []
    if mts:
        t1 = mts[-1]
        tot = sum(mx[t1].values())
        for k, _, names in FUELS:
            v = mx[t1].get(k)
            if v:
                fuels.append({"id": k, "n": names, "v": round(v), "sh": round(v / tot * 100, 2)})
    data = {"updated": now.isoformat(), "source": "EIA Hourly Electric Grid Monitor (Form EIA-930)",
            "us48": {"n": REGIONS[0][1], "h": series, "ly": [[t + 364 * 86400, round(v["D"])] for t, v in sorted(last_year.items())
                                                            if v.get("D") is not None and series[0][0] <= t + 364 * 86400 <= series[-1][0]]},
            "regions": regs, "mix": {"t": mts[-1] if mts else None, "fuels": fuels,
                                     "h": [[t] + [round(mx[t].get(k, 0)) for k, _, _ in FUELS] for t in mts],
                                     "keys": [k for k, _, _ in FUELS], "names": [n for _, _, n in FUELS]}}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(series)
