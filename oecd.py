from __future__ import annotations

import csv
import io
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "oecd.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
BASE = ("https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI/.M.{m}...AA...H"
        "?startPeriod={s}&dimensionAtObservation=AllDimensions&format=csvfilewithlabels")
KEYS = {"LI": "cli", "BCICP": "bci", "CCICP": "cci"}
GROUPS = {"G20", "G7", "A5M", "G4E", "NAFTA", "EA19", "EA20", "EU", "EU27_2020", "OECD", "OECDE"}


def _get(url, timeout=90):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/vnd.sdmx.data+csv, text/csv, */*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8-sig", "replace")


def parse(text):
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        k, area, per, v = KEYS.get(r.get("MEASURE")), r.get("REF_AREA"), r.get("TIME_PERIOD") or "", r.get("OBS_VALUE")
        if not k or not area or len(per) != 7:
            continue
        try:
            v = float(v)
        except (TypeError, ValueError):
            continue
        a = out.setdefault(area, {"c": area, "n": (r.get("Reference area") or area).strip()})
        a.setdefault(k, {})[per] = v
    return out


def _months(a, b):
    y, m = int(a[:4]), int(a[5:])
    out = []
    while f"{y:04d}-{m:02d}" <= b:
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return out


def series(by, newest):
    if not by or len(by) < 12 or max(by) < newest:
        return None
    keys = sorted(by)
    vals = [round(by[k], 3) if k in by else None for k in _months(keys[0], keys[-1])]
    return {"d0": keys[0], "v": vals}


def phase(v):
    pts = [x for x in (v or []) if x is not None]
    if len(pts) < 2:
        return None
    up = pts[-1] >= pts[-2]
    if pts[-1] >= 100:
        return "exp" if up else "down"
    return "rec" if up else "slow"


def _stamp(now):
    return now.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build(now=None, path=OUT, fetch=_get, max_age_h=12):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            if datetime.fromisoformat(json.load(f)["updated"].replace("Z", "+00:00")) > now - timedelta(hours=max_age_h):
                return 0
    except (OSError, ValueError, KeyError):
        pass
    areas = parse(fetch(BASE.format(m="LI", s=f"{now.year - 5}-01")))
    if len(areas) < 10:
        print(f"  ! OECD: only {len(areas)} areas")
        return 0
    try:
        for c, a in parse(fetch(BASE.format(m="BCICP+CCICP", s=f"{now.year - 3}-01"))).items():
            if c in areas:
                areas[c].update({k: v for k, v in a.items() if k in ("bci", "cci")})
            elif c not in GROUPS:
                areas[c] = a
    except Exception as e:
        print(f"  ! OECD confidence: {type(e).__name__}: {e}"[:200])
    rows = []
    newest = (now - timedelta(days=550)).strftime("%Y-%m")
    for c, a in sorted(areas.items()):
        row = {"c": c, "n": a["n"], "grp": c in GROUPS or len(c) != 3}
        for k in ("cli", "bci", "cci"):
            s = series(a.get(k), newest)
            if s:
                row[k] = s
        if "cli" in row:
            row["ph"] = phase(row["cli"]["v"])
        if any(k in row for k in ("cli", "bci", "cci")):
            rows.append(row)
    text = json.dumps({"updated": _stamp(now), "source": "OECD", "rows": rows}, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return len(rows)


if __name__ == "__main__":
    print("OECD:", build(max_age_h=0))
