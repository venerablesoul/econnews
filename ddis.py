from __future__ import annotations

import json
import os
import re
import urllib.request
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "ddis.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
API = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/debt/mspd/mspd_table_3_market"
LATEST = API + "?sort=-record_date&page[size]=1&fields=record_date"
ROWS = API + "?filter=record_date:eq:{d}&page[size]=10000"
CUSIP = re.compile(r"[0-9A-Z]{9}")
KIND = {"Bills Maturity Value": "bills", "Notes": "notes", "Bonds": "bonds", "Inflation-Protected Securities": "tips",
        "Floating Rate Notes": "frn"}
TOTAL = {"Total Unmatured Treasury Bills": "bills", "Total Unmatured Treasury Notes": "notes", "Total Unmatured Treasury Bonds": "bonds",
         "Total Treasury TIPS": "tips", "Total Treasury Floating Rate Notes": "frn"}
BUCKETS = [(1, "<1"), (2, "1-2"), (5, "2-5"), (10, "5-10"), (20, "10-20"), (99, "20+")]


def _get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _f(x):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if v == v else None


def summarize(rows):
    rec = date.fromisoformat(rows[0]["record_date"])
    totals, items = {}, []
    for r in rows:
        k2 = r.get("security_class2_desc") or ""
        if k2 in TOTAL:
            totals[TOTAL[k2]] = _f(r.get("outstanding_amt"))
        if r.get("security_class1_desc") == "Total Marketable":
            totals["all"] = _f(r.get("outstanding_amt"))
        kind, amt = KIND.get(r.get("security_class1_desc")), _f(r.get("outstanding_amt"))
        if not kind or not CUSIP.fullmatch(k2) or not amt or amt <= 0:
            continue
        try:
            m = date.fromisoformat(r.get("maturity_date") or "")
        except ValueError:
            continue
        if m <= rec:
            continue
        items.append((kind, m, amt, _f(r.get("interest_rate_pct"))))
    if not items:
        raise ValueError("MSPD: no securities")
    check = {}
    for k in KIND.values():
        got = sum(a for kind, _, a, _ in items if kind == k)
        if totals.get(k):
            check[k] = round(got / totals[k] - 1, 5)
    years = {}
    for kind, m, amt, _ in items:
        y = years.setdefault(m.year, {"y": m.year})
        y[kind] = y.get(kind, 0) + amt
    months = {}
    end = date(rec.year + 1, rec.month, 1)
    for kind, m, amt, _ in items:
        if m < end:
            k = f"{m.year:04d}-{m.month:02d}"
            x = months.setdefault(k, {"m": k})
            x[kind] = x.get(kind, 0) + amt
    tot = sum(a for _, _, a, _ in items)
    yrs = [((m - rec).days / 365.25, a, kind, c) for kind, m, a, c in items]
    buckets = []
    lo = 0
    for hi, label in BUCKETS:
        part = [x for x in yrs if lo <= x[0] < hi]
        buckets.append({"b": label, "v": round(sum(a for _, a, _, _ in part), 1),
                        **{k: round(sum(a for _, a, kk, _ in part if kk == k), 1) for k in KIND.values()}})
        lo = hi
    coupon = [(c, a) for _, a, kind, c in yrs if kind in ("notes", "bonds") and c is not None]
    wam = lambda xs: round(sum(t * a for t, a, _, _ in xs) / sum(a for _, a, _, _ in xs), 2) if xs else None
    rnd = lambda d: {k: round(v, 1) if isinstance(v, float) else v for k, v in d.items()}
    return {
        "date": rec.isoformat(), "unit": "USD mln", "total": round(tot, 1), "official": {k: round(v, 1) for k, v in totals.items() if v},
        "check": check, "n": len(items),
        "by": {k: round(sum(a for kind, _, a, _ in items if kind == k), 1) for k in KIND.values()},
        "wam": wam(yrs), "wam_nb": wam([x for x in yrs if x[2] != "bills"]),
        "y1": round(sum(a for t, a, _, _ in yrs if t < 1) / tot * 100, 2),
        "cpn": round(sum(c * a for c, a in coupon) / sum(a for _, a in coupon), 3) if coupon else None,
        "years": [rnd(years[y]) for y in sorted(years)], "months": [rnd(months[k]) for k in sorted(months)], "buckets": buckets,
    }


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
    d = (fetch(LATEST).get("data") or [{}])[0].get("record_date")
    if not d:
        raise ValueError("MSPD: no date")
    s = summarize(fetch(ROWS.format(d=d)).get("data") or [])
    bad = {k: v for k, v in s["check"].items() if abs(v) > 0.01}
    if bad:
        print(f"  ! MSPD sums differ from the official totals: {bad}")
        return 0
    s["updated"] = _stamp(now)
    s["source"] = "U.S. Treasury, Monthly Statement of the Public Debt"
    text = json.dumps(s, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)
    return s["n"]


if __name__ == "__main__":
    print("Treasury debt:", build(max_age_h=0))
