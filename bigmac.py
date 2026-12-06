from __future__ import annotations

import csv
import io
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "bigmac.json")
URL = "https://raw.githubusercontent.com/TheEconomist/big-mac-data/master/output-data/big-mac-full-index.csv"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def _f(x, d=None):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    if v != v:
        return None
    return round(v, d) if d is not None else v


def parse(text):
    rows = list(csv.DictReader(io.StringIO(text)))
    dates = sorted({r.get("date", "") for r in rows if r.get("date")})
    if not dates:
        return None
    last, prev = dates[-1], dates[-2] if len(dates) > 1 else None
    before = {r.get("iso_a3"): r for r in rows if prev and r.get("date") == prev}
    out = []
    for r in rows:
        if r.get("date") != last:
            continue
        raw = _f(r.get("USD_raw"))
        usd = _f(r.get("dollar_price"), 2)
        if usd is None:
            continue
        p = before.get(r.get("iso_a3")) or {}
        praw = _f(p.get("USD_raw"))
        adj = _f(r.get("USD_adjusted"))
        out.append({"c": r.get("iso_a3"), "n": r.get("name"), "cur": r.get("currency_code"), "lp": _f(r.get("local_price"), 2),
                    "ex": _f(r.get("dollar_ex"), 4), "usd": usd, "raw": round(raw * 100, 1) if raw is not None else None,
                    "adj": round(adj * 100, 1) if adj is not None else None,
                    "praw": round(praw * 100, 1) if praw is not None else None})
    out.sort(key=lambda x: (x["raw"] is None, -(x["raw"] or 0)))
    return {"date": last, "prev": prev, "rows": out}


def build(now=None, path=OUT, fetch=_get, max_age_h=20):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    d = parse(fetch(URL))
    if not d or len(d["rows"]) < 20:
        return 0
    data = {"updated": now.isoformat(), "source": "The Economist, Big Mac index", **d}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(d["rows"])
