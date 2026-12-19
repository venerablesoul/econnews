from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "replay.json")
URL = "https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?period1={p1}&period2={p2}&interval=1d&includePrePost=false"
START = datetime(1985, 1, 1, tzinfo=timezone.utc)


def _get(url, timeout=60):
    import market
    return json.loads(market._get(url, timeout=timeout))


def series(payload):
    res = ((payload or {}).get("chart") or {}).get("result") or []
    if not res:
        return []
    r = res[0]
    q = ((r.get("indicators") or {}).get("quote") or [{}])[0]
    out = {}
    for i, t in enumerate(r.get("timestamp") or []):
        try:
            o, h, l, c = (q.get(k)[i] for k in ("open", "high", "low", "close"))
        except (TypeError, IndexError):
            continue
        if c is None or c <= 0:
            continue
        o = o if o and o > 0 else c
        h = max(x for x in (h, o, c) if x)
        l = min(x for x in (l, o, c) if x)
        out[datetime.fromtimestamp(t, timezone.utc).date().isoformat()] = (round(o, 2), round(h, 2), round(l, 2), round(c, 2))
    return sorted(out.items())


def build(now=None, path=OUT, fetch=_get, max_age_h=24 * 7):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    try:
        rows = series(fetch(URL.format(p1=int(START.timestamp()), p2=int(now.timestamp()))))
    except Exception as e:
        print(f"  ! S&P 500 history: {type(e).__name__}: {e}"[:200])
        return 0
    if len(rows) < 5000:
        return 0
    d0 = datetime.strptime(rows[0][0], "%Y-%m-%d")
    data = {"updated": now.isoformat(), "source": "S&P 500 daily, Yahoo Finance", "d0": rows[0][0],
            "t": [(datetime.strptime(d, "%Y-%m-%d") - d0).days for d, _ in rows],
            "o": [v[0] for _, v in rows], "h": [v[1] for _, v in rows], "l": [v[2] for _, v in rows], "c": [v[3] for _, v in rows]}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    return len(rows)
