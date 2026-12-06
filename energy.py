from __future__ import annotations

import json
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "energy.json")
EIA = "https://api.eia.gov/v2/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

SERIES = [
    ("crude", "stocks", "petroleum/stoc/wstk", "weekly", ["WCESTUS1"], "kb"),
    ("spr", "stocks", "petroleum/stoc/wstk", "weekly", ["WCSSTUS1"], "kb"),
    ("gasoline", "stocks", "petroleum/stoc/wstk", "weekly", ["WGTSTUS1"], "kb"),
    ("distillate", "stocks", "petroleum/stoc/wstk", "weekly", ["WDISTUS1"], "kb"),
    ("output", "supply", "petroleum/sum/sndw", "weekly", ["WCRFPUS2"], "kbd"),
    ("refinery", "supply", "petroleum/sum/sndw", "weekly", ["WPULEUS3"], "pct"),
    ("ngstor", "gas", "natural-gas/stor/wkly", "weekly", ["NW2_EPG0_SWO_R48_BCF", "NW2_EPG0_SWO_R48_BCFW"], "bcf"),
    ("wti", "prices", "petroleum/pri/spt", "daily", ["RWTC"], "usd_bbl"),
    ("brent", "prices", "petroleum/pri/spt", "daily", ["RBRTE"], "usd_bbl"),
    ("henryhub", "prices", "natural-gas/pri/fut", "daily", ["RNGWHHD"], "usd_mmbtu"),
]


def url_for(key, route, freq, ids, n):
    q = [("api_key", key), ("frequency", freq), ("data[0]", "value"), ("sort[0][column]", "period"),
         ("sort[0][direction]", "desc"), ("offset", "0"), ("length", str(n))]
    q += [("facets[series][]", s) for s in ids]
    return EIA + route + "/data/?" + urllib.parse.urlencode(q)


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def points(payload, ids):
    rows = ((payload or {}).get("response") or {}).get("data") or []
    by = {}
    for r in rows:
        if r.get("series") not in ids:
            continue
        try:
            v = float(r.get("value"))
        except (TypeError, ValueError):
            continue
        p = str(r.get("period") or "")[:10]
        if p:
            by[p] = v
    return sorted(by.items(), key=lambda x: x[0], reverse=True)


def build(now=None, path=OUT, fetch=_get, max_age_h=6):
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
    out, errors = {}, []
    for k, grp, route, freq, ids, unit in SERIES:
        try:
            pts = points(fetch(url_for(key, route, freq, ids, 120 if freq == "weekly" else 90)), ids)
        except Exception as e:
            errors.append(f"{k}: {type(e).__name__}: {e}"[:120])
            pts = []
        if pts:
            out[k] = {"g": grp, "u": unit, "f": freq[0], "p": [[d, round(v, 3)] for d, v in pts]}
        elif (old.get("series") or {}).get(k):
            out[k] = old["series"][k]
    if len(out) < len(SERIES) // 2:
        for e in errors[:3]:
            print("  ! EIA", e)
        return 0
    data = {"updated": now.isoformat(), "source": "U.S. Energy Information Administration (EIA)", "series": out}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(out)
