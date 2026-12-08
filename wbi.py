from __future__ import annotations

import csv
import io
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

import rutls

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "wbi.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
UST = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/"
       "{y}/all?type={kind}&field_tdr_date_value={y}&page&_format=csv")
BOE = ("https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom={frm}"
       "&Dateto=now&SeriesCodes={codes}&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N")
OFZ = ("https://iss.moex.com/iss/engines/stock/markets/bonds/boards/TQOB/securities.json?iss.meta=off&iss.only=securities,marketdata"
       "&securities.columns=SECID,SHORTNAME,MATDATE,COUPONPERCENT,FACEVALUE,PREVPRICE&marketdata.columns=SECID,LAST,YIELD,DURATION,SYSTIME")
US_TENORS = [("5Y", "5 YR"), ("7Y", "7 YR"), ("10Y", "10 YR"), ("20Y", "20 YR"), ("30Y", "30 YR")]
UK_REAL = [("5Y", "IUDSRZC"), ("10Y", "IUDMRZC"), ("20Y", "IUDLRZC")]
UK_INFL = [("5Y", "IUDSIZC"), ("10Y", "IUDMIZC"), ("20Y", "IUDLIZC")]
HIST_DAYS = 400


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with rutls.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8-sig", "replace")


def _f(x):
    try:
        v = float(str(x).strip())
    except (TypeError, ValueError):
        return None
    return v if v == v else None


def parse_ust(text, cols):
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        r = {str(k).strip().upper(): v for k, v in r.items()}
        try:
            d = datetime.strptime((r.get("DATE") or "").strip(), "%m/%d/%Y").date()
        except ValueError:
            continue
        out[d] = {lbl: _f(r.get(col.upper())) for lbl, col in cols}
    return out


def parse_boe(text, cols):
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        try:
            d = datetime.strptime((r.get("DATE") or "").strip(), "%d %b %Y").date()
        except ValueError:
            continue
        out[d] = {lbl: _f(r.get(code)) for lbl, code in cols}
    return out


def _series(rows, labels, since):
    days = sorted(d for d in rows if d >= since and any(rows[d].get(l) is not None for l in labels))
    if not days:
        return None
    d0 = days[0]
    return {"d0": d0.isoformat(), "t": [(d - d0).days for d in days], **{l: [rows[d].get(l) for d in days] for l in labels}}


def us_block(today, fetch):
    real, nom = {}, {}
    for y in (today.year - 1, today.year):
        real.update(parse_ust(fetch(UST.format(y=y, kind="daily_treasury_real_yield_curve")), US_TENORS))
        nom.update(parse_ust(fetch(UST.format(y=y, kind="daily_treasury_yield_curve")), US_TENORS))
    days = sorted(d for d in real if d in nom)
    if not days:
        raise ValueError("Treasury: no real yields")
    rows = {}
    for d in days:
        r, n = real[d], nom[d]
        rows[d] = {}
        for l, _ in US_TENORS:
            rows[d]["r" + l] = r.get(l)
            rows[d]["n" + l] = n.get(l)
            rows[d]["b" + l] = round(n[l] - r[l], 3) if n.get(l) is not None and r.get(l) is not None else None
    last = days[-1]
    since = last - timedelta(days=HIST_DAYS)
    return {"date": last.isoformat(), "tenors": [l for l, _ in US_TENORS], "now": rows[last],
            "w": _ago(rows, last, 7), "m": _ago(rows, last, 30), "y": _ago(rows, last, 365),
            "hist": _series(rows, ["r10Y", "b10Y", "r5Y", "b5Y"], since)}


def _ago(rows, last, days):
    old = [d for d in rows if d <= last - timedelta(days=days)]
    return rows[max(old)] if old else None


def uk_block(today, fetch):
    frm = (today - timedelta(days=HIST_DAYS + 10)).strftime("%d/%b/%Y")
    real = parse_boe(fetch(BOE.format(frm=frm, codes=",".join(c for _, c in UK_REAL))), UK_REAL)
    infl = parse_boe(fetch(BOE.format(frm=frm, codes=",".join(c for _, c in UK_INFL))), UK_INFL)
    days = sorted(d for d in real if d in infl and any(v is not None for v in real[d].values()))
    if not days:
        raise ValueError("BoE: no real yields")
    rows = {d: {**{"r" + l: real[d].get(l) for l, _ in UK_REAL}, **{"b" + l: infl[d].get(l) for l, _ in UK_INFL}} for d in days}
    last = days[-1]
    return {"date": last.isoformat(), "tenors": [l for l, _ in UK_REAL], "now": rows[last],
            "w": _ago(rows, last, 7), "m": _ago(rows, last, 30), "y": _ago(rows, last, 365),
            "hist": _series(rows, ["r10Y", "b10Y", "r5Y", "b5Y"], last - timedelta(days=HIST_DAYS))}


def ru_block(fetch):
    d = json.loads(fetch(OFZ))
    s, m = d["securities"], d["marketdata"]
    si = {c: i for i, c in enumerate(s["columns"])}
    mi = {c: i for i, c in enumerate(m["columns"])}
    md = {r[mi["SECID"]]: r for r in m["data"]}
    out = []
    for r in s["data"]:
        sec = r[si["SECID"]]
        if not str(sec).startswith("SU52"):
            continue
        x = md.get(sec)
        y = _f(x[mi["YIELD"]]) if x else None
        if not y or y <= 0:
            continue
        last = _f(x[mi["LAST"]]) or _f(r[si["PREVPRICE"]])
        out.append({"s": sec, "n": r[si["SHORTNAME"]], "mat": r[si["MATDATE"]], "cpn": _f(r[si["COUPONPERCENT"]]),
                    "face": _f(r[si["FACEVALUE"]]), "px": last, "y": y, "dur": _f(x[mi["DURATION"]]), "at": x[mi["SYSTIME"]]})
    if not out:
        raise ValueError("MOEX: no OFZ-IN yields")
    return sorted(out, key=lambda o: o["mat"])


def _stamp(now):
    return now.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build(now=None, path=OUT, fetch=_get, max_age_min=60):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
        if datetime.fromisoformat(old["updated"].replace("Z", "+00:00")) > now - timedelta(minutes=max_age_min):
            return 0
    except (OSError, ValueError, KeyError):
        old = {}
    out, n = {"updated": _stamp(now), "source": "U.S. Treasury, Bank of England, MOEX"}, 0
    for k, job in (("us", lambda: us_block(now.date(), fetch)), ("uk", lambda: uk_block(now.date(), fetch)), ("ru", lambda: ru_block(fetch))):
        try:
            out[k] = job()
            n += 1
        except Exception as e:
            print(f"  ! inflation-linked {k}: {type(e).__name__}: {e}"[:200])
            if old.get(k):
                out[k] = old[k]
    if not n:
        return 0
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return n


if __name__ == "__main__":
    print("inflation-linked:", build(max_age_min=0))
