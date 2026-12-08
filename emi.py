from __future__ import annotations

import json
import os
import re
import statistics
import urllib.request
from datetime import datetime, timedelta, timezone

import rutls

HERE = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(HERE, "docs")
OUT = os.path.join(DOCS, "emi.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
MOEX_TURN = "https://iss.moex.com/iss/turnovers.json?iss.meta=off&lang=en"
CBOE = "https://www.cboe.com/us/equities/market_share/market/"
US_X = [("NYSE", "NYSE"), ("NASDAQ", "Nasdaq"), ("AMEX", "NYSE American")]
WORLD_IX = ["DAX", "CAC 40", "FTSE 100", "Nikkei 225", "Hang Seng"]


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with rutls.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def _load(name):
    try:
        with open(os.path.join(DOCS, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _num(v):
    return isinstance(v, (int, float)) and v == v


def breadth(items):
    ch = [c for c, _, _ in items if _num(c)]
    if len(ch) < 5:
        return None
    up = sum(1 for c in ch if c > 0)
    dn = sum(1 for c in ch if c < 0)
    vol = [(c, v) for c, v, _ in items if _num(c) and _num(v) and v > 0]
    tv = sum(v for _, v in vol)
    out = {"cnt": len(ch), "up": up, "dn": dn, "flat": len(ch) - up - dn, "med": round(statistics.median(ch), 2),
           "big_up": sum(1 for c in ch if c >= 5), "big_dn": sum(1 for c in ch if c <= -5)}
    if tv > 0:
        out["val"] = round(tv)
        out["upv"] = round(sum(v for c, v in vol if c > 0) / tv * 100, 1)
    caps = [m for _, _, m in items if _num(m) and m > 0]
    if caps:
        out["cap"] = round(sum(caps))
    return out


def markets():
    rows = []
    us = _load("universe/us.json")
    if us:
        ix = {c: i for i, c in enumerate(us.get("cols") or [])}
        if all(k in ix for k in ("ch", "px", "v", "x", "mc")):
            for code, name in US_X:
                b = breadth([(r[ix["ch"]], (r[ix["px"]] or 0) * (r[ix["v"]] or 0), r[ix["mc"]]) for r in us["rows"] if r[ix["x"]] == code])
                if b:
                    rows.append({"k": "US-" + code, "n": name, "cc": "US", "cur": "USD", "at": us.get("updated"), **b})
    mo = _load("moex.json")
    if mo and mo.get("rows"):
        b = breadth([(r.get("ch"), r.get("val"), r.get("cap")) for r in mo["rows"]])
        if b:
            rows.append({"k": "MOEX", "n": "MOEX", "cc": "RU", "cur": "RUB", "at": mo.get("updated"), **b})
    w = _load("universe/world.json")
    if w:
        ix = {c: i for i, c in enumerate(w.get("cols") or [])}
        if "ch" in ix and "ix" in ix:
            for name in WORLD_IX:
                part = [r for r in w["rows"] if r[ix["ix"]] == name]
                b = breadth([(r[ix["ch"]], None, None) for r in part])
                if b:
                    cc = part[0][ix["cc"]] if "cc" in ix else None
                    rows.append({"k": name, "n": name, "cc": cc, "at": w.get("updated"), **b})
    cr = _load("universe/crypto.json")
    if cr:
        ix = {c: i for i, c in enumerate(cr.get("cols") or [])}
        if "c24h" in ix:
            b = breadth([(r[ix["c24h"]], r[ix["v"]] if "v" in ix else None, r[ix["mc"]] if "mc" in ix else None) for r in cr["rows"]])
            if b:
                b.pop("upv", None)
                rows.append({"k": "CRYPTO", "n": "Crypto (top 250)", "cur": "USD", "at": cr.get("updated"), "h24": True, **b})
    return rows


def moex_turnover(fetch):
    d = json.loads(fetch(MOEX_TURN))
    out = {}
    for key, name in (("turnovers", "today"), ("turnoversprevdate", "prev")):
        t = d.get(key) or {}
        ix = {c: i for i, c in enumerate(t.get("columns") or [])}
        part = []
        for r in t.get("data") or []:
            v = r[ix["VALTODAY"]]
            if not _num(v) or v <= 0:
                continue
            part.append({"k": r[ix["NAME"]], "t": r[ix["TITLE"]], "rub": round(v * 1e6), "usd": round((r[ix["VALTODAY_USD"]] or 0) * 1e6),
                         "deals": r[ix["NUMTRADES"]], "at": r[ix["UPDATETIME"]]})
        if part:
            out[name] = part
    if not out:
        raise ValueError("MOEX: no turnovers")
    return out


def _var(html, name):
    m = re.search(r"var\s+" + name + r"\s*=\s*", html)
    if not m:
        return None
    i, depth, s = m.end(), 0, None
    for j in range(i, len(html)):
        ch = html[j]
        if ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
            if depth == 0:
                s = html[i:j + 1]
                break
    return json.loads(s) if s else None


def cboe_share(fetch):
    html = fetch(CBOE)
    avg = _var(html, "avg_data")
    if not avg:
        raise ValueError("Cboe: no data")
    m = re.search(r"var\s+maxDate\s*=\s*'(\d{4}-\d{2}-\d{2})'", html)
    out = {"date": m.group(1) if m else None}
    for key, name in (("Notional Value", "val"), ("Volume", "vol")):
        rows = (((avg.get(key) or {}).get("normal") or {}).get("y") or {}).get("data") or []
        part = [{"n": r.get("mktdesc"), "k": r.get("mktname"), "v": round(r.get("avg_value") or 0), "sh": round((r.get("avg_mktshare") or 0) * 100, 2)}
                for r in rows if r.get("mktdesc")]
        if part:
            out[name] = sorted(part, key=lambda r: -r["v"])
    if not out.get("val"):
        raise ValueError("Cboe: no market share rows")
    return out


def _stamp(now):
    return now.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build(now=None, path=OUT, fetch=_get, max_age_min=10):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
        if datetime.fromisoformat(old["updated"].replace("Z", "+00:00")) > now - timedelta(minutes=max_age_min):
            return 0
    except (OSError, ValueError, KeyError):
        old = {}
    out = {"updated": _stamp(now), "source": "Nasdaq, MOEX, Cboe, CoinGecko", "markets": markets()}
    for k, job in (("moex", lambda: moex_turnover(fetch)), ("venues", lambda: cboe_share(fetch))):
        if k == "venues" and old.get(k) and str(old[k].get("got", "")) > _stamp(now - timedelta(hours=6)):
            out[k] = old[k]
            continue
        try:
            out[k] = job()
            if k == "venues":
                out[k]["got"] = out["updated"]
        except Exception as e:
            print(f"  ! market indicators {k}: {type(e).__name__}: {e}"[:200])
            if old.get(k):
                out[k] = old[k]
    if not out["markets"] and not out.get("moex") and not out.get("venues"):
        return 0
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return len(out["markets"])


if __name__ == "__main__":
    print("market indicators:", build(max_age_min=0))
