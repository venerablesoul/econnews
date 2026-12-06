from __future__ import annotations

import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "reserves.json")
WB = "https://api.worldbank.org/v2"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
IND = {"tot": "FI.RES.TOTL.CD", "xg": "FI.RES.XGLD.CD", "mo": "FI.RES.TOTL.MO"}


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def countries(payload):
    out = {}
    for c in (payload[1] if isinstance(payload, list) and len(payload) > 1 and payload[1] else []):
        reg = (c.get("region") or {}).get("id")
        iso3 = c.get("id")
        if not iso3 or reg in (None, "", "NA"):
            continue
        out[iso3] = {"n": c.get("name"), "reg": (c.get("region") or {}).get("value", "").strip(), "iso2": c.get("iso2Code")}
    return out


def values(payload):
    out = {}
    for r in (payload[1] if isinstance(payload, list) and len(payload) > 1 and payload[1] else []):
        v, iso3 = r.get("value"), r.get("countryiso3code")
        if iso3 and isinstance(v, (int, float)):
            out[iso3] = (r.get("date"), v)
    return out


def parse(clist, by):
    rows = []
    for iso3, c in clist.items():
        t = by["tot"].get(iso3)
        if not t:
            continue
        xg, mo = by["xg"].get(iso3), by["mo"].get(iso3)
        gold = t[1] - xg[1] if xg and xg[0] == t[0] and t[1] >= xg[1] else None
        rows.append({"c": iso3, "c2": c["iso2"], "n": c["n"], "reg": c["reg"], "y": t[0], "tot": round(t[1] / 1e9, 2),
                     "gold": round(gold / 1e9, 2) if gold is not None else None,
                     "mo": round(mo[1], 1) if mo else None})
    rows.sort(key=lambda r: -r["tot"])
    return rows


def build(now=None, path=OUT, fetch=_get, max_age_h=72):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    clist = countries(fetch(f"{WB}/country?format=json&per_page=400"))
    if len(clist) < 100:
        return 0
    by = {k: values(fetch(f"{WB}/country/all/indicator/{v}?format=json&mrnev=1&per_page=400")) for k, v in IND.items()}
    rows = parse(clist, by)
    if len(rows) < 50:
        return 0
    data = {"updated": now.isoformat(), "source": "World Bank (IMF International Financial Statistics)", "rows": rows,
            "world": round(sum(r["tot"] for r in rows), 1)}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(rows)
