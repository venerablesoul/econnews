from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "shortvol.json")
HIST = os.path.join(HERE, "docs", "shortvol_hist.json")
URL = "https://cdn.finra.org/equity/regsho/daily/CNMSshvol{d}.txt"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
KEEP = 30
TOP = 400
ETFS = ("SPY", "QQQ", "IWM", "DIA", "TLT", "HYG", "LQD", "GLD", "SLV", "USO", "XLF", "XLK", "XLE", "XLV", "XLY", "XLP",
        "XLI", "XLU", "SMH", "ARKK", "TQQQ", "SQQQ", "SOXL", "EEM", "FXI", "KWEB", "IBIT")


def watch():
    try:
        import stocks
        return set(ETFS) | {t for t, *_ in stocks.UNIVERSE}
    except Exception:
        return set(ETFS)


def _get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def parse(text):
    out = {}
    for line in (text or "").splitlines():
        p = line.strip().split("|")
        if len(p) < 5 or not p[0].isdigit():
            continue
        try:
            sv, tv = float(p[2]), float(p[4])
        except ValueError:
            continue
        s = p[1].strip()
        if s and tv > 0:
            out[s] = (sv, tv)
    return out


def _et(now):
    try:
        from zoneinfo import ZoneInfo
        return now.astimezone(ZoneInfo("America/New_York"))
    except Exception:
        return now - timedelta(hours=5)


def candidates(now, n=8):
    et = _et(now)
    d = et.date() if et.hour * 60 + et.minute >= 18 * 60 + 15 else et.date() - timedelta(days=1)
    out = []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.strftime("%Y%m%d"))
        d -= timedelta(days=1)
    return out


def keep_of(day, want):
    top = sorted(day.items(), key=lambda kv: -kv[1][1])[:TOP]
    pick = {s: v for s, v in top}
    for s in want:
        if s in day:
            pick[s] = day[s]
    return {s: [round(v[0]), round(v[1])] for s, v in pick.items()}


def build(now=None, path=OUT, hist_path=HIST, fetch=_get, max_age_h=2.0, per_run=6):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    try:
        with open(hist_path, encoding="utf-8") as f:
            hist = json.load(f)
    except (FileNotFoundError, ValueError):
        hist = {}
    days = hist.get("days") if isinstance(hist.get("days"), dict) else {}
    tried = hist.get("missing") if isinstance(hist.get("missing"), dict) else {}
    want = watch()
    got = 0
    for d in candidates(now, KEEP if len(days) < KEEP // 2 else 8):
        if d in days or got >= per_run:
            continue
        if tried.get(d, "") > (now - timedelta(hours=12)).isoformat():
            continue
        try:
            day = parse(fetch(URL.format(d=d)))
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                tried[d] = now.isoformat()
                continue
            print(f"  ! FINRA short volume {d}: HTTP {e.code}"[:200])
            break
        except Exception as e:
            print(f"  ! FINRA short volume {d}: {type(e).__name__}: {e}"[:200])
            break
        if len(day) < 1000:
            tried[d] = now.isoformat()
            continue
        days[d] = keep_of(day, want)
        got += 1
    if not days:
        return 0
    order = sorted(days)[-KEEP:]
    days = {d: days[d] for d in order}
    tried = {d: v for d, v in tried.items() if v > (now - timedelta(days=10)).isoformat()}
    os.makedirs(os.path.dirname(hist_path), exist_ok=True)
    with open(hist_path, "w", encoding="utf-8") as f:
        json.dump({"days": days, "missing": tried}, f, separators=(",", ":"))
    last = days[order[-1]]
    rows = []
    for s, (sv, tv) in last.items():
        h = [round(days[d][s][0] / days[d][s][1] * 100, 2) if s in days[d] and days[d][s][1] else None for d in order]
        prior = [x for x in h[:-1][-20:] if x is not None]
        r = h[-1]
        r20 = round(sum(prior) / len(prior), 2) if prior else None
        rows.append({"s": s, "sv": sv, "tv": tv, "r": r, "r20": r20, "dz": round(r - r20, 2) if r20 is not None else None,
                     "w": 1 if s in want else 0, "h": h})
    rows.sort(key=lambda x: -x["tv"])
    data = {"updated": now.isoformat(), "source": "FINRA Reg SHO daily short sale volume (off-exchange: TRF, ADF, ORF)",
            "date": order[-1], "dates": order, "rows": rows}
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(rows) if got else 0
