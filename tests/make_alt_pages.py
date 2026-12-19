import json
import math
import os
import random
import sys
import urllib.parse
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import attention  # noqa: E402
import cot  # noqa: E402
import govc  # noqa: E402
import grid  # noqa: E402
import jets  # noqa: E402
import pred  # noqa: E402
import replay  # noqa: E402
import shortvol  # noqa: E402
import tsa  # noqa: E402

FX = os.path.join(HERE, "fixtures", "alt")
OUT = os.path.join(FX, "pages")
NOW = datetime(2026, 12, 18, 23, 30, tzinfo=timezone.utc)


def load(name):
    with open(os.path.join(FX, name), encoding="utf-8") as f:
        return json.load(f) if name.endswith(".json") else f.read()


def page(name):
    return os.path.join(OUT, name)


def fresh(name):
    p = page(name)
    if os.path.exists(p):
        os.remove(p)
    return p


RECIPIENTS = [
    ("CSI AVIATION, INC.", "Department of Homeland Security", "U.S. Immigration and Customs Enforcement"),
    ("LOCKHEED MARTIN CORPORATION", "Department of Defense", "Department of the Air Force"),
    ("SIKORSKY AIRCRAFT CORPORATION", "Department of Defense", "Department of the Army"),
    ("RAYTHEON COMPANY", "Department of Defense", "Department of the Navy"),
    ("ELECTRIC BOAT CORPORATION", "Department of Defense", "Department of the Navy"),
    ("HUNTINGTON INGALLS INCORPORATED", "Department of Defense", "Department of the Navy"),
    ("BOEING COMPANY, THE", "Department of Defense", "Department of the Air Force"),
    ("L3HARRIS TECHNOLOGIES, INC.", "Department of Defense", "Department of the Army"),
    ("LEIDOS, INC.", "Department of Veterans Affairs", "Veterans Affairs, Department of"),
    ("BOOZ ALLEN HAMILTON INC.", "Department of Defense", "Defense Information Systems Agency"),
    ("SPACE EXPLORATION TECHNOLOGIES CORP.", "National Aeronautics and Space Administration", "National Aeronautics and Space Administration"),
    ("PALANTIR USG INC", "Department of Defense", "Department of the Army"),
    ("BECHTEL NATIONAL, INC.", "Department of Energy", "Department of Energy"),
    ("BATTELLE ENERGY ALLIANCE, LLC", "Department of Energy", "Department of Energy"),
    ("MCKESSON CORPORATION", "Department of Veterans Affairs", "Veterans Affairs, Department of"),
    ("HUMANA GOVERNMENT BUSINESS INC", "Department of Defense", "Defense Health Agency"),
    ("THE GEO GROUP INC", "Department of Homeland Security", "U.S. Immigration and Customs Enforcement"),
    ("DELOITTE CONSULTING LLP", "Department of Health and Human Services", "Centers for Medicare and Medicaid Services"),
]


def make_govc():
    rnd = random.Random(11)
    rows = [{"Award ID": "70CDCR26FR0000017", "Mod": "P00002", "Recipient Name": "CSI AVIATION, INC.", "Action Date": "2026-12-07",
             "Transaction Amount": 1070000000.0, "Awarding Agency": "Department of Homeland Security",
             "Awarding Sub Agency": "U.S. Immigration and Customs Enforcement", "Award Type": "DELIVERY ORDER",
             "Transaction Description": "AIR CHARTER TRANSPORTATION SERVICES", "generated_internal_id": "CONT_AWD_70CDCR26FR0000017_7012_-NONE-_-NONE-",
             "NAICS": {"code": "481211"}, "PSC": "V221"}]
    for i in range(90):
        who, ag, sub = RECIPIENTS[1 + i % (len(RECIPIENTS) - 1)]
        d = (NOW - timedelta(days=rnd.randint(0, 44))).date().isoformat()
        amt = round(math.exp(rnd.uniform(math.log(1.05e7), math.log(9e8))), 2)
        rid = f"FA86{i:04d}26C{rnd.randint(1000, 9999)}"
        rows.append({"Award ID": rid, "Mod": f"P{rnd.randint(1, 40):05d}", "Recipient Name": who, "Action Date": d, "Transaction Amount": amt,
                     "Awarding Agency": ag, "Awarding Sub Agency": sub, "Award Type": "DEFINITIVE CONTRACT",
                     "Transaction Description": rnd.choice(["PRODUCTION LOT FUNDING", "ENGINEERING AND SUSTAINMENT", "OPTION EXERCISE",
                                                            "INCREMENTAL FUNDING", "SUPPLIES AND SERVICES", "MAINTENANCE AND REPAIR"]),
                     "generated_internal_id": f"CONT_AWD_{rid}_9700_-NONE-_-NONE-", "NAICS": {"code": "336411"}, "PSC": "1510"})
    rows.sort(key=lambda r: -r["Transaction Amount"])
    return govc.build(NOW, path=fresh("govc.json"), post=lambda body: {"results": rows if body["page"] == 1 else [], "page_metadata": {"hasNext": False}})


def make_cot():
    fx = load("cftc.json")
    rnd = random.Random(5)
    dates = [(datetime(2026, 12, 15) - timedelta(weeks=w)).date().isoformat() for w in range(160)][::-1]
    rows = {cot.TFF: [], cot.DIS: []}
    for k, code, ds, *_ in cot.MARKETS:
        base = dict(fx["tff"][-1] if ds == cot.TFF else fx["dis"][0])
        f = cot.FIELDS[ds]
        oi0 = int(base["open_interest_all"])
        scale = oi0 / 4
        net, walk = rnd.uniform(-0.15, 0.15) * oi0, 0.0
        for d in dates:
            walk = walk * 0.92 + rnd.gauss(0, scale * 0.06)
            n = net + walk
            oi = int(oi0 * (1 + rnd.uniform(-0.05, 0.05)))
            lg = int(scale + max(n, 0))
            sh = int(scale + max(-n, 0))
            r = {f[0]: code, f[1]: d + "T00:00:00.000", f[2]: str(oi), f[3]: str(lg), f[4]: str(sh),
                 f[5]: str(int(scale * 1.4)), f[6]: str(int(scale * 1.4 + n * 0.6)), f[7]: str(int(scale * 0.5)), f[8]: str(int(scale * 0.5 + n * 0.4))}
            rows[ds].append(r)
    return cot.build(NOW, path=fresh("cot.json"), fetch=lambda url: rows[cot.TFF if cot.TFF in url else cot.DIS])


def make_jets():
    fx = load("adsb_kteb.json")
    rnd = random.Random(3)
    p = fresh("jets.json")
    n = 0
    for h in range(14 * 24, -1, -6):
        t = NOW - timedelta(hours=h)
        hour = (t.hour - 5) % 24

        def fetch(url, hour=hour):
            ac = list(fx["ac"])
            size = 0.45 + (sum(map(ord, url)) % 11) / 20
            day = 0.35 + 0.65 * math.sin(math.pi * max(0, hour - 5) / 17) if 5 <= hour <= 22 else 0.25
            keep = max(0, min(len(ac), int(len(ac) * size * day) + rnd.randint(-1, 2)))
            return {"ac": ac[:keep]}
        n = jets.build(t, path=p, fetch=fetch, max_age_h=0)
    return n


def make_shortvol():
    text = load("finra_cnms_20261218.txt")
    rnd = random.Random(9)
    days = []
    d = NOW.date()
    while len(days) < 30:
        if d.weekday() < 5:
            days.append(d.strftime("%Y%m%d"))
        d -= timedelta(days=1)
    base = shortvol.parse(text)
    syms = list(base) + [s for s in ("SPY", "QQQ", "NVDA", "TSLA", "MSFT", "AMZN", "META", "GOOGL", "AMD", "PLTR", "IWM", "GLD", "TLT", "XLF", "COIN", "MSTR", "SMCI", "INTC", "BAC", "F") if s not in base]
    files = {}
    for day in days:
        lines = ["Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market"]
        for s in syms:
            sv0, tv0 = base.get(s, (0, 0))
            tv = (tv0 or rnd.uniform(4e6, 6e7)) * rnd.uniform(0.7, 1.3)
            r = (sv0 / tv0 if tv0 else rnd.uniform(0.38, 0.62)) + rnd.uniform(-0.06, 0.06)
            lines.append(f"{day}|{s}|{tv * r:.6f}|{tv * 0.004:.6f}|{tv:.6f}|B,Q,N")
        lines += [f"{day}|Z{i:04d}|10|0|20|Q" for i in range(1000)]
        files[day] = "\n".join(lines) + "\n"
    p, h = fresh("shortvol.json"), os.path.join(HERE, "fixtures", "alt", "_shortvol_hist.json")
    if os.path.exists(h):
        os.remove(h)
    shortvol.build(NOW, path=p, hist_path=h, fetch=lambda url: files[url[-12:-4]], per_run=40)
    os.remove(h)
    with open(p, encoding="utf-8") as f:
        d = json.load(f)
    d["rows"] = [r for r in d["rows"] if not r["s"].startswith("Z0")]
    with open(p, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    return len(d["rows"])


def make_attention():
    fx = load("wiki_recession.json")
    rnd = random.Random(21)
    item = fx["items"][0]

    def fetch(url):
        art = urllib.parse.unquote(url.split("/user/")[1].split("/daily/")[0])
        level = 200 + (hash(art) % 3000 if False else sum(map(ord, art)) % 3000)
        spike = art in ("Recession", "Layoff", "Tariff", "Bank_run")
        out = []
        for i in range(attention.DAYS):
            day = NOW - timedelta(days=attention.DAYS - i)
            v = level * (1 + 0.15 * math.sin(i / 3.5)) * rnd.uniform(0.85, 1.15)
            if spike and i > attention.DAYS - 6:
                v *= 2.2 + (i - attention.DAYS + 6) * 0.4
            out.append(dict(item, article=art, timestamp=day.strftime("%Y%m%d00"), views=int(v)))
        return {"items": out}
    return attention.build(NOW, path=fresh("attention.json"), fetch=fetch)


def make_tsa():
    rnd = random.Random(2)
    lines = ["date,weekday,screened"]
    d = NOW.date() - timedelta(days=1)
    for i in range(3 * 365):
        day = d - timedelta(days=i)
        season = 1 + 0.12 * math.sin((day.timetuple().tm_yday - 100) / 365 * 2 * math.pi)
        wk = {0: 1.02, 1: 0.86, 2: 0.9, 3: 1.05, 4: 1.08, 5: 0.88, 6: 1.07}[day.weekday()]
        growth = 1 + 0.02 * (day.year - 2024)
        lines.append(f"{day.isoformat()},{day.strftime('%a')},{int(2.35e6 * season * wk * growth * rnd.uniform(0.97, 1.03))}")
    csv = "\n".join(lines) + "\n"

    def fetch(url):
        if "tsa.gov" in url:
            raise OSError("403")
        return csv
    return tsa.build(NOW, path=fresh("tsa.json"), fetch=fetch)


def make_grid():
    rnd = random.Random(4)
    t0 = NOW.replace(minute=0) - timedelta(hours=1)
    reg, fuel = [], []
    for h in range(24 * grid.DAYS + 24 * 7 + 1):
        t = t0 - timedelta(hours=h)
        hour = (t.hour - 6) % 24
        shape = 0.82 + 0.18 * math.sin(math.pi * max(0, hour - 4) / 18) if 4 <= hour <= 22 else 0.8
        for code, _ in grid.REGIONS:
            size = 450000 if code == "US48" else 12000 + (sum(map(ord, code)) % 9) * 9000
            v = size * shape * rnd.uniform(0.98, 1.02)
            for ty, name, x in (("D", "Demand", v), ("DF", "Day-ahead demand forecast", v * rnd.uniform(0.97, 1.03))):
                reg.append({"period": t.strftime("%Y-%m-%dT%H"), "respondent": code, "respondent-name": code, "type": ty, "type-name": name,
                            "value": str(round(x)), "value-units": "megawatthours"})
        if h < 72:
            sun = max(0.0, math.sin(math.pi * (hour - 6) / 12)) if 6 <= hour <= 18 else 0.0
            for code, name, v in (("NG", "Natural Gas", 190000 * shape), ("NUC", "Nuclear", 92000), ("COL", "Coal", 70000 * shape),
                                  ("WND", "Wind", 50000 * rnd.uniform(0.7, 1.3)), ("SUN", "Solar", 60000 * sun), ("WAT", "Hydro", 28000 * shape),
                                  ("BAT", "Battery storage", 6000 * (shape - 0.9) * 10), ("OIL", "Petroleum", 1200), ("OTH", "Other", 4000)):
                fuel.append({"period": t.strftime("%Y-%m-%dT%H"), "respondent": "US48", "fueltype": code, "type-name": name,
                             "value": str(round(v)), "value-units": "megawatthours"})

    def fetch(url):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        if "fuel-type-data" in url:
            return {"response": {"total": str(len(fuel)), "data": fuel}}
        if q.get("end"):
            t0, t1 = datetime.strptime(q["start"][0], "%Y-%m-%dT%H"), datetime.strptime(q["end"][0], "%Y-%m-%dT%H")
            rows = []
            for r in reg:
                if r["respondent"] != "US48" or r["type"] != "D":
                    continue
                t = datetime.strptime(r["period"], "%Y-%m-%dT%H") - timedelta(days=364)
                if t0 <= t <= t1:
                    rows.append(dict(r, period=t.strftime("%Y-%m-%dT%H"), value=str(round(int(r["value"]) * 0.97))))
            return {"response": {"total": str(len(rows)), "data": rows}}
        cut = q["start"][0]
        rows = [r for r in reg if r["period"] >= cut]
        off, n = int(q["offset"][0]), int(q["length"][0])
        return {"response": {"total": str(len(rows)), "data": rows[off:off + n]}}
    os.environ["EIA_API_KEY"] = "fixture"
    try:
        return grid.build(NOW, path=fresh("grid.json"), fetch=fetch)
    finally:
        del os.environ["EIA_API_KEY"]


def make_pred():
    poly = {
        "fed-rates": [{"id": "16084", "slug": "fed-decision-in-january", "title": "Fed decision in January?", "endDate": "2027-01-27T12:00:00Z",
                       "volume": 1.2e8, "volume24hr": 3.4e6, "liquidity": 2e6, "markets": [
                           {"groupItemTitle": "No change", "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.745\", \"0.255\"]", "bestBid": 0.74, "bestAsk": 0.75,
                            "oneDayPriceChange": 0.03, "volume24hr": 2e6, "active": True, "closed": False},
                           {"groupItemTitle": "25 bps decrease", "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.235\", \"0.765\"]", "bestBid": 0.23, "bestAsk": 0.24,
                            "oneDayPriceChange": -0.02, "volume24hr": 1e6, "active": True, "closed": False},
                           {"groupItemTitle": "50+ bps decrease", "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.015\", \"0.985\"]", "bestBid": 0.01, "bestAsk": 0.02,
                            "oneDayPriceChange": 0.0, "volume24hr": 2e5, "active": True, "closed": False}]}],
        "recession": [{"id": "9", "slug": "us-recession-in-2027", "title": "US recession in 2027?", "endDate": "2027-12-31T12:00:00Z",
                       "volume": 5e6, "volume24hr": 1e5, "markets": [{"outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.31\", \"0.69\"]",
                                                                    "oneDayPriceChange": 0.01, "active": True, "closed": False}]}],
        "inflation": [{"id": "77", "slug": "us-inflation-2026", "title": "How high will US inflation get in 2026?", "endDate": "2027-01-13T12:00:00Z",
                       "volume": 2.1e6, "volume24hr": 4.2e4, "markets": [
                           {"groupItemTitle": "3.0%+", "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.41\", \"0.59\"]", "oneDayPriceChange": -0.04, "volume24hr": 2e4, "active": True, "closed": False},
                           {"groupItemTitle": "3.5%+", "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.12\", \"0.88\"]", "oneDayPriceChange": 0.01, "volume24hr": 1e4, "active": True, "closed": False}]}],
    }

    def km(name, bid, ask, last, prev, v, end="2027-01-27T18:55:00Z"):
        return {"ticker": "X-" + name, "yes_sub_title": name, "status": "active", "yes_bid_dollars": f"{bid:.4f}", "yes_ask_dollars": f"{ask:.4f}",
                "last_price_dollars": f"{last:.4f}", "previous_price_dollars": f"{prev:.4f}", "volume_24h_fp": f"{v:.2f}", "open_interest_fp": f"{v * 8:.2f}", "close_time": end}
    kal = {
        "KXFEDDECISION": [{"event_ticker": "KXFEDDECISION-27JAN", "title": "Fed decision in Jan 2027?", "sub_title": "",
                           "markets": [km("Hold", 0.74, 0.75, 0.75, 0.71, 120345), km("Cut 25bps", 0.23, 0.25, 0.24, 0.27, 80000), km("Hike 25bps", 0.01, 0.02, 0.01, 0.01, 900)]}],
        "KXCPIYOY": [{"event_ticker": "KXCPIYOY-26DEC", "title": "CPI year-over-year in December 2026?", "sub_title": "",
                      "markets": [km("Above 2.9%", 0.55, 0.58, 0.56, 0.5, 15000, "2027-01-13T13:25:00Z"), km("Above 3.1%", 0.22, 0.25, 0.24, 0.26, 9000, "2027-01-13T13:25:00Z")]}],
        "KXU3": [{"event_ticker": "KXU3-26DEC", "title": "Unemployment rate in December 2026?", "sub_title": "",
                  "markets": [km("Above 4.4%", 0.47, 0.5, 0.48, 0.45, 7000, "2027-01-08T13:25:00Z"), km("Above 4.6%", 0.15, 0.18, 0.16, 0.16, 3000, "2027-01-08T13:25:00Z")]}],
        "KXGDP": [{"event_ticker": "KXGDP-26Q4", "title": "US GDP growth in Q4 2026?", "sub_title": "",
                   "markets": [km("Above 2.0%", 0.52, 0.55, 0.53, 0.55, 5000, "2027-01-29T13:25:00Z"), km("Above 3.0%", 0.18, 0.21, 0.2, 0.19, 2000, "2027-01-29T13:25:00Z")]}],
    }

    def fetch(url):
        if "polymarket" in url:
            q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
            return poly.get(q["tag_slug"][0], [])
        q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        return {"events": kal.get((q.get("series_ticker") or [""])[0], [])}
    return pred.build(NOW, path=fresh("pred.json"), fetch=fetch)


CRASHES = [("1987-10-14", 6, -0.09), ("1990-07-20", 60, -0.004), ("1998-07-20", 30, -0.006), ("2000-09-01", 500, -0.0012), ("2007-10-10", 360, -0.0024),
           ("2011-07-25", 15, -0.012), ("2015-08-18", 8, -0.012), ("2018-10-03", 60, -0.003), ("2020-02-20", 23, -0.016), ("2022-01-04", 190, -0.0013)]


def make_replay():
    rnd = random.Random(1985)
    shocks = {}
    for d0, n, r in CRASHES:
        d = datetime.fromisoformat(d0).date()
        k = 0
        while k < n:
            if d.weekday() < 5:
                shocks[d] = r
                k += 1
            d += timedelta(days=1)
    t, o, h, lo, c = [], [], [], [], []
    px = 167.2
    d = datetime(1985, 1, 2).date()
    while d <= NOW.date():
        if d.weekday() < 5:
            r = shocks.get(d, 0.0) + rnd.gauss(0.0004, 0.010 if d in shocks else 0.0085)
            op = px * (1 + rnd.gauss(0, 0.002))
            px = max(1.0, px * (1 + r))
            t.append(int(datetime(d.year, d.month, d.day, 14, 30, tzinfo=timezone.utc).timestamp()))
            o.append(round(op, 2))
            c.append(round(px, 2))
            h.append(round(max(op, px) * (1 + abs(rnd.gauss(0, 0.004))), 2))
            lo.append(round(min(op, px) * (1 - abs(rnd.gauss(0, 0.004))), 2))
        d += timedelta(days=1)
    payload = {"chart": {"result": [{"timestamp": t, "indicators": {"quote": [{"open": o, "high": h, "low": lo, "close": c}]}}]}}
    return replay.build(NOW, path=fresh("replay.json"), fetch=lambda url: payload)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, fn in (("govc", make_govc), ("cot", make_cot), ("jets", make_jets), ("shortvol", make_shortvol), ("attention", make_attention),
                     ("tsa", make_tsa), ("grid", make_grid), ("pred", make_pred), ("replay", make_replay)):
        print(name, fn())
