from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "jets.json")
API = "https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}"
UA = "EconNews/1.0 (+https://github.com/venerablesoul/econnews)"
RADIUS_NM = 10
CEILING_FT = 10000
KEEP_DAYS = 14

AIRFIELDS = [
    ("KTEB", "Teterboro", "New York", 40.8501, -74.0608, "US"),
    ("KHPN", "White Plains", "New York", 41.0670, -73.7076, "US"),
    ("KMMU", "Morristown", "New York", 40.7994, -74.4149, "US"),
    ("KIAD", "Washington Dulles", "Washington", 38.9445, -77.4558, "US"),
    ("KBED", "Bedford", "Boston", 42.4700, -71.2890, "US"),
    ("KPBI", "Palm Beach", "Florida", 26.6832, -80.0956, "US"),
    ("KOPF", "Miami-Opa Locka", "Florida", 25.9070, -80.2784, "US"),
    ("KDAL", "Dallas Love Field", "Texas", 32.8471, -96.8518, "US"),
    ("KVNY", "Van Nuys", "Los Angeles", 34.2098, -118.4899, "US"),
    ("KSJC", "San Jose", "Silicon Valley", 37.3626, -121.9291, "US"),
    ("KASE", "Aspen", "Colorado", 39.2232, -106.8688, "US"),
    ("EGLF", "Farnborough", "London", 51.2758, -0.7763, "GB"),
    ("LFPB", "Paris Le Bourget", "Paris", 48.9694, 2.4414, "FR"),
    ("LSZH", "Zurich", "Zurich", 47.4647, 8.5492, "CH"),
    ("LSGG", "Geneva", "Geneva", 46.2381, 6.1090, "CH"),
    ("OMDW", "Dubai Al Maktoum", "Dubai", 24.8961, 55.1614, "AE"),
]

MAKERS = {
    "gulf": ("GLF2", "GLF3", "GLF4", "GLF5", "GLF6", "GA5C", "GA6C", "GA7C", "GA8C", "G150", "G280", "GALX", "ASTR"),
    "bomb": ("GLEX", "GL5T", "GL7T", "GL8T", "CL30", "CL35", "CL60", "CL64", "LJ31", "LJ35", "LJ40", "LJ45", "LJ55", "LJ60", "LJ70", "LJ75"),
    "dass": ("F2TH", "F900", "FA7X", "FA8X", "FA6X", "FA50", "FA10", "FA20"),
    "emb": ("E50P", "E55P", "E545", "E550", "E35L"),
    "cess": ("C500", "C501", "C510", "C525", "C25A", "C25B", "C25C", "C25M", "C550", "C551", "C560", "C56X", "C650", "C680", "C68A", "C700", "C750"),
    "oth": ("H25A", "H25B", "H25C", "HA4T", "BE40", "PRM1", "PC24", "HDJT", "SF50", "EA50", "WW24"),
}
MAKER_OF = {t: m for m, ts in MAKERS.items() for t in ts}


def _get(url, timeout=20, tries=2):
    for i in range(tries):
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if i + 1 >= tries or e.code not in (429, 500, 502, 503, 504):
                raise
            time.sleep(float(e.headers.get("Retry-After") or 0) or 3 * (i + 1))
        except (TimeoutError, OSError):
            if i + 1 >= tries:
                raise
            time.sleep(3 * (i + 1))


def low(a):
    alt = a.get("alt_baro")
    if alt == "ground":
        return True
    try:
        return float(alt) < CEILING_FT
    except (TypeError, ValueError):
        return False


def count(payload):
    makers, types, seen = {}, {}, set()
    for a in (payload or {}).get("ac") or []:
        t = str(a.get("t") or "").upper()
        m = MAKER_OF.get(t)
        h = str(a.get("hex") or "")
        if not m or not h or h in seen or not low(a):
            continue
        seen.add(h)
        makers[m] = makers.get(m, 0) + 1
        types[t] = types.get(t, 0) + 1
    return len(seen), makers, types


def total(fields, ts, near=2 * 3600):
    live = [a for a in fields if a.get("h") and a["h"][-1][0] > ts - 86400]
    stamps = sorted({t for a in live for t, _ in a["h"]})
    out = {}
    for t in stamps:
        s, n = 0, 0
        for a in live:
            best = min(a["h"], key=lambda x: abs(x[0] - t))
            if abs(best[0] - t) <= near:
                s += best[1]
                n += 1
        if live and n == len(live):
            out[t] = s
    return out


def build(now=None, path=OUT, fetch=_get, max_age_h=0.95, pause=1.0):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    prev = {a["id"]: a for a in old.get("fields") or []}
    ts = int(now.timestamp())
    cut = ts - KEEP_DAYS * 86400

    def one(f):
        try:
            return f[0], count(fetch(API.format(lat=f[3], lon=f[4], nm=RADIUS_NM)))
        except Exception as e:
            return f[0], e

    got = {}
    for i, f in enumerate(AIRFIELDS):
        if i >= 3 and all(isinstance(v, Exception) for v in got.values()):
            got[f[0]] = RuntimeError("skipped: adsb.lol is not answering")
            continue
        if i and pause and fetch is _get:
            time.sleep(pause)
        k, v = one(f)
        got[k] = v
    ok = sum(1 for v in got.values() if not isinstance(v, Exception))
    if not ok:
        e = next(iter(got.values()))
        print(f"  ! adsb.lol: {type(e).__name__}: {e}"[:200])
        return 0
    out = []
    for icao, name, city, lat, lon, cc in AIRFIELDS:
        p = prev.get(icao) or {}
        h = [x for x in p.get("h") or [] if x[0] >= cut]
        r = got.get(icao)
        row = {"id": icao, "name": name, "city": city, "lat": lat, "lon": lon, "cc": cc}
        if isinstance(r, Exception) or r is None:
            row.update({k: p[k] for k in ("now", "mk", "ty", "t") if k in p})
        else:
            n, mk, ty = r
            h.append([ts, n])
            row.update({"now": n, "mk": mk, "ty": ty, "t": ts})
        day = [x[1] for x in h if x[0] > ts - 86400]
        wk = [x[1] for x in h if x[0] > ts - 7 * 86400]
        row.update({"h": h, "d1": round(sum(day) / len(day), 1) if day else None, "d7": round(sum(wk) / len(wk), 1) if wk else None,
                    "mx": max((x[1] for x in h), default=None)})
        out.append(row)
    tot = total(out, ts)
    data = {"updated": now.isoformat(), "source": "adsb.lol (ODbL)", "radius_nm": RADIUS_NM, "ceiling_ft": CEILING_FT,
            "fields": out, "total": [[t, tot[t]] for t in sorted(tot)][-KEEP_DAYS * 24:], "ok": ok}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return ok
