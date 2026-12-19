from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "pred.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
POLY = "https://gamma-api.polymarket.com/events?"
POLY_TAGS = [("fed-rates", "fed"), ("fed", "fed"), ("inflation", "prices"), ("recession", "growth"), ("economy", "economy")]
KALSHI = ("https://external-api.kalshi.com/trade-api/v2", "https://api.elections.kalshi.com/trade-api/v2")
KALSHI_SERIES = [("KXFEDDECISION", "fed"), ("KXFED", "fed"), ("KXRATECUTCOUNT", "fed"), ("KXCPI", "prices"), ("KXCPIYOY", "prices"),
                 ("KXCPICORE", "prices"), ("KXGDP", "growth"), ("KXRECSSNBER", "growth"), ("KXU3", "jobs"), ("KXPAYROLLS", "jobs"),
                 ("KXJOBLESSCLAIMS", "jobs"), ("KXAAAGASM", "prices")]
MAX_OUTCOMES = 10
MAX_EVENTS = 60


def _get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _f(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x else None


def _list(v):
    if isinstance(v, list):
        return v
    try:
        x = json.loads(v or "[]")
        return x if isinstance(x, list) else []
    except (TypeError, ValueError):
        return [s.strip().strip('"') for s in str(v or "").strip("[]").split(",") if s.strip()]


def _iso(v):
    s = str(v or "")
    return s[:19] + "Z" if re.match(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", s) else (s[:10] if re.match(r"^\d{4}-\d\d-\d\d", s) else None)


def _p(bid, ask, last):
    if bid is not None and ask is not None and 0 < ask and bid <= ask and ask - bid <= 0.2:
        return (bid + ask) / 2
    return last if last is not None else bid if bid is not None else ask


def poly_event(e, cat):
    ms = [m for m in e.get("markets") or [] if not m.get("closed") and m.get("active") is not False]
    outs = []
    if len(ms) == 1:
        m = ms[0]
        names, prices = _list(m.get("outcomes")), [_f(x) for x in _list(m.get("outcomePrices"))]
        if names and len(names) == len(prices):
            for i, n in enumerate(names):
                if prices[i] is None:
                    continue
                ch = _f(m.get("oneDayPriceChange"))
                outs.append({"n": str(n)[:80], "p": round(prices[i], 4), "ch": round(ch if i == 0 else -ch, 4) if ch is not None and len(names) == 2 else None,
                             "v24": _f(m.get("volume24hr"))})
    else:
        for m in ms:
            prices = [_f(x) for x in _list(m.get("outcomePrices"))]
            p = _p(_f(m.get("bestBid")), _f(m.get("bestAsk")), prices[0] if prices else _f(m.get("lastTradePrice")))
            if p is None:
                continue
            outs.append({"n": str(m.get("groupItemTitle") or m.get("question") or "")[:80], "p": round(p, 4),
                         "ch": round(_f(m.get("oneDayPriceChange")), 4) if _f(m.get("oneDayPriceChange")) is not None else None,
                         "v24": _f(m.get("volume24hr"))})
    outs = [o for o in outs if o["n"]]
    if not outs:
        return None
    outs.sort(key=lambda o: -o["p"])
    slug = str(e.get("slug") or "")
    return {"src": "Polymarket", "id": "pm:" + str(e.get("id") or slug), "cat": cat, "t": str(e.get("title") or "")[:160],
            "end": _iso(e.get("endDate")), "vol": _f(e.get("volume")), "v24": _f(e.get("volume24hr")), "liq": _f(e.get("liquidity")),
            "u": "https://polymarket.com/event/" + urllib.parse.quote(slug) if slug else None, "o": outs[:MAX_OUTCOMES], "more": max(0, len(outs) - MAX_OUTCOMES)}


LADDER = re.compile(r"^\s*(above|below|over|under|more than|less than|at least)\s+[$]?(-?[\d.,]+)", re.I)


def ladder(outs):
    keys = [LADDER.match(o["n"]) for o in outs]
    if len(outs) < 4 or not all(keys):
        return None
    try:
        vals = [float(k.group(2).replace(",", "")) for k in keys]
    except ValueError:
        return None
    rows = sorted(zip(vals, outs), key=lambda x: x[0])
    live = [i for i, (_, o) in enumerate(rows) if 0.02 <= o["p"] <= 0.98]
    if not live:
        mid = min(range(len(rows)), key=lambda i: abs(rows[i][1]["p"] - 0.5))
        live = [mid]
    lo, hi = max(0, live[0] - 1), min(len(rows), live[-1] + 2)
    return [o for _, o in rows[lo:hi]]


def kalshi_event(e, series, cat):
    outs = []
    for m in e.get("markets") or []:
        st = str(m.get("status") or "")
        if st and st not in ("active", "open", "initialized"):
            continue
        bid, ask, last, prev = (_f(m.get(k)) for k in ("yes_bid_dollars", "yes_ask_dollars", "last_price_dollars", "previous_price_dollars"))
        p = _p(bid, ask, last)
        if p is None:
            continue
        name = str(m.get("yes_sub_title") or m.get("subtitle") or m.get("title") or m.get("ticker") or "")[:80]
        outs.append({"n": name, "p": round(p, 4), "ch": round(last - prev, 4) if last is not None and prev is not None else None,
                     "v24": _f(m.get("volume_24h_fp")), "oi": _f(m.get("open_interest_fp")), "end": _iso(m.get("close_time"))})
    if not outs:
        return None
    v24 = sum(o["v24"] or 0 for o in outs)
    outs.sort(key=lambda o: -o["p"])
    lad = ladder(outs)
    outs = lad or outs
    end = min((o["end"] for o in outs if o.get("end")), default=None)
    title = str(e.get("title") or "")
    sub = str(e.get("sub_title") or "")
    return {"src": "Kalshi", "id": "k:" + str(e.get("event_ticker") or ""), "cat": cat, "t": (title + (" · " + sub if sub and sub not in title else ""))[:160],
            "end": end, "vol": None, "v24": v24 or None, "liq": None, "u": "https://kalshi.com/markets/" + series.lower(),
            "o": outs[:MAX_OUTCOMES], "more": max(0, len(outs) - MAX_OUTCOMES), **({"lad": 1} if lad else {})}


def fetch_poly(fetch):
    out, errs = [], []
    for tag, cat in POLY_TAGS:
        q = {"tag_slug": tag, "closed": "false", "active": "true", "order": "volume24hr", "ascending": "false", "limit": "25"}
        try:
            for e in fetch(POLY + urllib.parse.urlencode(q)) or []:
                x = poly_event(e, cat)
                if x:
                    out.append(x)
        except Exception as e:
            errs.append(f"{tag}: {type(e).__name__}: {e}")
    return out, errs


def fetch_kalshi(fetch):
    def one(s):
        series, cat = s
        last = None
        for base in KALSHI:
            try:
                d = fetch(base + "/events?" + urllib.parse.urlencode({"series_ticker": series, "status": "open", "with_nested_markets": "true", "limit": "10"}))
                return [x for x in (kalshi_event(e, series, cat) for e in (d or {}).get("events") or []) if x], None
            except Exception as e:
                last = e
        return [], f"{series}: {type(last).__name__}: {last}"
    out, errs = [], []
    with ThreadPoolExecutor(max_workers=4) as ex:
        for rows, err in ex.map(one, KALSHI_SERIES):
            out += rows
            if err:
                errs.append(err)
    return out, errs


def build(now=None, path=OUT, fetch=_get, max_age_h=0.5):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    poly, e1 = fetch_poly(fetch)
    kal, e2 = fetch_kalshi(fetch)
    if not poly and not kal:
        for e in (e1 + e2)[:2]:
            print("  ! prediction markets", e[:200])
        return 0
    prev = old.get("events") or []
    if not poly:
        poly = [e for e in prev if e.get("src") == "Polymarket"]
    if not kal:
        kal = [e for e in prev if e.get("src") == "Kalshi"]
    seen, events, today = set(), [], now.date().isoformat()
    for group in (kal, poly):
        n = 0
        for e in sorted(group, key=lambda x: -(x.get("v24") or 0)):
            if n >= MAX_EVENTS // 2 or e["id"] in seen or (e.get("end") and e["end"][:10] < today):
                continue
            seen.add(e["id"])
            events.append(e)
            n += 1
    data = {"updated": now.isoformat(), "source": "Kalshi · Polymarket", "events": events,
            "ok": {"kalshi": not e2 or bool(kal), "polymarket": not e1 or bool(poly)}}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(events)
