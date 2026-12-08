import json
import math
import os
import re
import sys
import tempfile
import unittest
import urllib.parse
from datetime import datetime, timedelta, timezone
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

import ccrv  # noqa: E402
import ddis  # noqa: E402
import emi  # noqa: E402
import hivg  # noqa: E402
import oecd  # noqa: E402
import perf  # noqa: E402
import wbi  # noqa: E402

NOW = datetime(2026, 12, 8, 7, 0, tzinfo=timezone.utc)
DAY = 86400


def tmpfile(name):
    return os.path.join(tempfile.mkdtemp(), name)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def spark_v7(series):
    res = []
    for s, (t, c, meta) in series.items():
        res.append({"symbol": s, "response": [{"meta": meta, "timestamp": t, "indicators": {"quote": [{"close": c}]}}]})
    return {"spark": {"result": res, "error": None}}


class CommodityCurves(unittest.TestCase):
    def test_contract_months_follow_the_listed_cycle(self):
        gc = ccrv.contracts("GC", "CMX", "GJMQVZ", 7, NOW)
        self.assertEqual([s for s, _ in gc], ["GCZ26.CMX", "GCG27.CMX", "GCJ27.CMX", "GCM27.CMX", "GCQ27.CMX", "GCV27.CMX", "GCZ27.CMX", "GCG28.CMX"])
        self.assertEqual(gc[1][1], "2027-02")
        cl = ccrv.contracts("CL", "NYM", ccrv.CODES, 13, NOW)
        self.assertEqual((cl[0][0], cl[-1][0], len(cl)), ("CLZ26.NYM", "CLF28.NYM", 14))

    def test_a_point_needs_recent_trades(self):
        now = NOW.timestamp()
        t = [int(now - 7200 - (20 - i) * DAY) for i in range(21)]
        good = {"t": t, "c": [80 + i * 0.1 for i in range(21)], "px": 82.5, "at": int(now - 3600)}
        p = ccrv.point(good, now)
        self.assertEqual(p["px"], 82.5)
        self.assertAlmostEqual(p["w"], 80 + 13 * 0.1)
        self.assertEqual(p["mo"], 80)
        old_meta = dict(good, at=t[-1] - 5 * DAY, px=70)
        self.assertAlmostEqual(ccrv.point(old_meta, now)["px"], 82.0, msg="an older quote never replaces the last close")
        thin = {"t": t, "c": [None] * 17 + [1, 2, 3, 4], "px": 5, "at": int(now)}
        self.assertIsNone(ccrv.point(thin, now), "fewer than five closes in a month: not traded enough")
        stale = {"t": [x - 30 * DAY for x in t], "c": good["c"], "px": 1, "at": None}
        self.assertIsNone(ccrv.point(stale, now), "expired or stale contract")

    def test_a_lone_wild_quote_is_dropped_but_seasonal_shapes_stay(self):
        rows = [{"px": v} for v in (45.0, 45.7, 72.1, 46.4, 46.6)]
        self.assertEqual([r["px"] for r in ccrv.clean(rows)], [45.0, 45.7, 46.4, 46.6])
        ng = [{"px": v} for v in (3.546, 3.106, 2.389, 2.344, 2.402, 2.579)]
        self.assertEqual(ccrv.clean(ng), ng)

    def test_build_writes_curves_and_keeps_a_fresh_file(self):
        now = NOW.timestamp()
        t = [int(now - (20 - i) * DAY) for i in range(21)]

        def fetch(url):
            q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
            out = {}
            for s in q["symbols"][0].split(","):
                if s.endswith("Z26.NYM"):
                    continue
                base = 100 + (sum(map(ord, s[:2])) % 50) + ccrv.CODES.index(s[2]) * 0.5 + int(s[3:5]) * 6
                out[s] = (t, [base - 1 + i * 0.05 for i in range(21)], {"regularMarketPrice": base, "regularMarketTime": int(now - 600)})
            return spark_v7(out)
        path = tmpfile("ccrv.json")
        n = ccrv.build(NOW, path=path, fetch=fetch)
        self.assertEqual(n, len(ccrv.COMMODITIES))
        d = load(path)
        cl = next(c for c in d["curves"] if c["k"] == "CL")
        self.assertEqual(cl["rows"][0]["m"], "2027-01", "the expired December contract is skipped")
        self.assertEqual(len(cl["rows"]), 13)
        self.assertEqual((cl["unit"], cl["name_ru"], cl["g"]), ("$/bbl", "Нефть WTI", "energy"))
        self.assertTrue(all(r["w"] is not None and r["mo"] is not None for r in cl["rows"]))
        self.assertEqual(ccrv.build(NOW + timedelta(minutes=5), path=path, fetch=fetch), 0)

    def test_too_few_curves_leave_the_old_file(self):
        path = tmpfile("ccrv.json")
        with open(path, "w") as f:
            json.dump({"updated": "2026-12-01T00:00:00Z", "curves": [1]}, f)
        self.assertEqual(ccrv.build(NOW, path=path, fetch=lambda u: {"spark": {"result": []}}), 0)
        self.assertEqual(load(path)["curves"], [1])


class VolatilityIndices(unittest.TestCase):
    def test_realized_volatility_matches_the_textbook_formula(self):
        closes = [100 * math.exp(0.01 * ((i * 7) % 5 - 2)) for i in range(40)]
        pairs = [(int(NOW.timestamp()) - (39 - i) * DAY, c) for i, c in enumerate(closes)]
        rv = hivg.realized(pairs, 252)
        lr = [math.log(closes[i] / closes[i - 1]) for i in range(1, 40)][-21:]
        m = sum(lr) / 21
        want = math.sqrt(sum((x - m) ** 2 for x in lr) / 20) * math.sqrt(252) * 100
        self.assertAlmostEqual(rv[max(rv)], want, places=9)

    def test_build_from_yahoo_and_deribit(self):
        now = int(NOW.timestamp())
        t = [now - (300 - i) * DAY for i in range(301)]

        def fetch(url):
            if "deribit" in url:
                b = int(re.search(r"end_timestamp=(\d+)", url).group(1))
                return {"result": {"data": [[b - (365 - i) * DAY * 1000, 50, 52, 49, 50 + (i % 30)] for i in range(366)]}}
            q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
            out = {}
            for s in q["symbols"][0].split(","):
                if s == "^VXFXI":
                    continue
                out[s] = (t, [20 + (i % 17) * 0.5 if s.startswith("^") else 100 * (1 + 0.002 * ((i * 3) % 7 - 3)) for i in range(301)], {})
            return spark_v7(out)
        path = tmpfile("hivg.json")
        n = hivg.build(NOW, path=path, fetch=fetch)
        d = load(path)
        self.assertEqual(n, len(hivg.INDICES) - 1, "a missing index is skipped")
        by = {r["k"]: r for r in d["rows"]}
        v = by["VIX"]
        self.assertEqual(len(v["t"]), len(v["v"]))
        self.assertEqual(v["last"], v["v"][-1])
        self.assertTrue(0 <= v["pct"] <= 100)
        self.assertIsNotNone(v["rv_last"])
        self.assertNotIn("rv", by["MOVE"], "no realized series for MOVE")
        self.assertEqual(by["DVOL"]["g"], "crypto")
        self.assertEqual(hivg.build(NOW + timedelta(minutes=1), path=path, fetch=fetch), 0)


CSV_HEAD = ("STRUCTURE,STRUCTURE_ID,STRUCTURE_NAME,ACTION,REF_AREA,Reference area,FREQ,Frequency of observation,MEASURE,Measure,"
            "UNIT_MEASURE,Unit of measure,ACTIVITY,Economic activity,ADJUSTMENT,Adjustment,TRANSFORMATION,Transformation,TIME_HORIZ,"
            "Time horizon,METHODOLOGY,Calculation methodology,TIME_PERIOD,Time period,OBS_VALUE,Observation value,OBS_STATUS,"
            "Observation status,UNIT_MULT,Unit multiplier\n")


def oecd_row(area, name, measure, per, v):
    return (f"DATAFLOW,OECD.SDD.STES:DSD_STES@DF_CLI(4.1),Composite leading indicators,I,{area},\"{name}\",M,Monthly,{measure},x,IX,Index,"
            f"_Z,Not applicable,AA,Amplitude adjusted,IX,Index,_Z,Not applicable,H,OECD harmonised,{per},,{v},,A,Normal value,0,\n")


def months(n, end="2026-11"):
    y, m = int(end[:4]), int(end[5:])
    out = []
    for _ in range(n):
        out.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    return out[::-1]


class OecdIndicators(unittest.TestCase):
    def fetch(self, url):
        text = CSV_HEAD
        if ".M.LI." in url:
            for area, name, slope in (("USA", "United States", 0.05), ("CHN", "China (People’s Republic of)", -0.04), ("G20", "G20", 0.01)):
                for i, p in enumerate(months(60)):
                    text += oecd_row(area, name, "LI", p, round(99.5 + slope * i, 3))
            for area in ("A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"):
                text += oecd_row(area, area, "LI", "2026-11", 100)
        else:
            for p in months(30):
                text += oecd_row("USA", "United States", "BCICP", p, 100.2)
                text += oecd_row("DEU", "Germany", "CCICP", p, 98.9)
            for p in months(5, "2023-05"):
                text += oecd_row("RUS", "Russia", "CCICP", p, 99.3)
        return text

    def test_parse_and_phases(self):
        self.assertEqual(oecd.phase([99.0, 99.2]), "rec")
        self.assertEqual(oecd.phase([100.4, 100.3]), "down")
        self.assertEqual(oecd.phase([100.1, 100.2]), "exp")
        self.assertEqual(oecd.phase([99.9, 99.8]), "slow")
        a = oecd.parse(self.fetch("x.M.LI.x"))
        self.assertEqual(len(a["USA"]["cli"]), 60)
        self.assertEqual(a["CHN"]["n"], "China (People’s Republic of)")

    def test_build_merges_confidence_and_drops_stale_series(self):
        path = tmpfile("oecd.json")
        n = oecd.build(NOW, path=path, fetch=self.fetch)
        d = load(path)
        by = {r["c"]: r for r in d["rows"]}
        self.assertEqual(n, len(d["rows"]))
        us = by["USA"]
        self.assertEqual((us["cli"]["d0"], len(us["cli"]["v"]), us["ph"]), (months(60)[0], 60, "exp"))
        self.assertEqual(len(us["bci"]["v"]), 30)
        self.assertEqual(by["CHN"]["ph"], "slow")
        self.assertTrue(by["G20"]["grp"] and not us["grp"])
        self.assertIn("DEU", by, "confidence-only countries are kept")
        self.assertNotIn("RUS", by, "a series that stopped long ago is dropped")
        self.assertNotIn("A1", by, "a single month is not a series")
        self.assertEqual(oecd.build(NOW + timedelta(hours=2), path=path, fetch=self.fetch), 0)


def mspd_rows():
    rows = []

    def add(c1, c2, mat, amt, cpn=None):
        rows.append({"record_date": "2026-11-30", "security_class1_desc": c1, "security_class2_desc": c2, "maturity_date": mat,
                     "outstanding_amt": str(amt) if amt is not None else "null", "interest_rate_pct": str(cpn) if cpn is not None else "null"})
    add("Bills Maturity Value", "912797WN3", "2027-01-05", 200.0)
    add("Bills Maturity Value", "912797WN3", "2027-01-05", None)
    add("Bills Maturity Value", "912797XX1", "2026-11-30", 50.0)
    add("Notes", "912828ZQ6", "2030-05-15", 100.0, 0.625)
    add("Notes", "91282CAA1", "2027-06-30", 300.0, 4.0)
    add("Bonds", "912810EZ7", "2047-02-15", 100.0, 5.0)
    add("Inflation-Protected Securities", "912810PS1", "2027-01-15", 27.5, 2.375)
    add("Floating Rate Notes", "91282CMJ7", "2027-01-31", 90.0)
    add("Bills Maturity Value", "Total Unmatured Treasury Bills", "null", 200.0)
    add("Notes", "Total Unmatured Treasury Notes", "null", 400.0)
    add("Bonds", "Total Unmatured Treasury Bonds", "null", 100.0)
    add("Inflation-Protected Securities", "Total Treasury TIPS", "null", 27.5)
    add("Floating Rate Notes", "Total Treasury Floating Rate Notes", "null", 90.0)
    add("Total Marketable", "null", "null", 820.0)
    return rows


class TreasuryDebt(unittest.TestCase):
    def test_summary(self):
        s = ddis.summarize(mspd_rows())
        self.assertEqual(s["total"], 817.5)
        self.assertEqual(s["check"], {"bills": 0.0, "notes": 0.0, "bonds": 0.0, "tips": 0.0, "frn": 0.0})
        self.assertEqual(s["by"]["bills"], 200.0, "a bill maturing on the record date is already paid")
        self.assertEqual(s["n"], 6)
        under1 = 200 + 300 + 27.5 + 90
        self.assertEqual(s["buckets"][0]["v"], under1)
        self.assertAlmostEqual(s["y1"], round(under1 / 817.5 * 100, 2))
        self.assertAlmostEqual(s["cpn"], round((0.625 * 100 + 4.0 * 300 + 5.0 * 100) / 500, 3))
        self.assertEqual([y["y"] for y in s["years"]], [2027, 2030, 2047])
        self.assertEqual(s["months"][0]["m"], "2027-01")
        from datetime import date
        rec = date(2026, 11, 30)
        lots = [("2027-01-05", 200), ("2030-05-15", 100), ("2027-06-30", 300), ("2047-02-15", 100), ("2027-01-15", 27.5), ("2027-01-31", 90)]
        yrs = [((date.fromisoformat(m) - rec).days / 365.25, a) for m, a in lots]
        self.assertEqual(s["wam"], round(sum(t * a for t, a in yrs) / 817.5, 2))
        self.assertEqual(s["wam_nb"], round(sum(t * a for t, a in yrs[1:]) / 617.5, 2))

    def test_build_refuses_sums_that_do_not_match(self):
        def fetch(url):
            if "fields=record_date" in url:
                return {"data": [{"record_date": "2026-11-30"}]}
            return {"data": mspd_rows()}
        path = tmpfile("ddis.json")
        self.assertEqual(ddis.build(NOW, path=path, fetch=fetch), 6)
        self.assertEqual(load(path)["date"], "2026-11-30")

        def broken(url):
            d = fetch(url)
            for r in d["data"]:
                if r.get("security_class2_desc") == "Total Unmatured Treasury Notes":
                    r["outstanding_amt"] = "900"
            return d
        path2 = tmpfile("ddis.json")
        self.assertEqual(ddis.build(NOW, path=path2, fetch=broken), 0)
        self.assertFalse(os.path.exists(path2))


UST_REAL = 'Date,"5 YR","7 YR","10 YR","20 YR","30 YR"\n12/07/2026,2.73,2.80,2.89,3.12,3.24\n11/30/2026,2.59,2.68,2.78,3.03,3.18\n'
UST_NOM = ('Date,"1 Mo","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"\n'
           '12/07/2026,4.28,4.36,4.37,4.40,4.54,4.68,4.79,4.78,4.84,4.91,5.01,5.41,5.37\n'
           '11/30/2026,4.28,4.31,4.32,4.40,4.50,4.64,4.74,4.74,4.76,4.83,4.93,5.35,5.31\n')
BOE_REAL = "DATE,IUDSRZC,IUDMRZC,IUDLRZC\n26 Nov 2026,1.5828,2.0962,2.5153\n03 Dec 2026,1.5841,2.1246,2.5568\n"
BOE_INFL = "DATE,IUDSIZC,IUDMIZC,IUDLIZC\n26 Nov 2026,3.2179,3.0473,3.1372\n03 Dec 2026,3.3195,3.1104,3.1738\n"
OFZ = {"securities": {"columns": ["SECID", "SHORTNAME", "MATDATE", "COUPONPERCENT", "FACEVALUE", "PREVPRICE"],
                      "data": [["SU52003RMFS9", "ОФЗ 52003", "2030-07-17", 2.5, 1620.38, 85.441], ["SU52002RMFS1", "ОФЗ 52002", "2028-02-02", 2.5, 1782.23, 92.904],
                               ["SU52006RMFS2", "ОФЗ 52006", "2037-06-10", 2.5, 1000.5, None], ["SU26238RMFS4", "ОФЗ 26238", "2041-05-15", 7.1, 1000, 60.1]]},
       "marketdata": {"columns": ["SECID", "LAST", "YIELD", "DURATION", "SYSTIME"],
                      "data": [["SU52002RMFS1", 92.762, 9.49, 413, "2026-12-08 10:11:51"], ["SU52003RMFS9", None, 7.49, 1248, "2026-12-08 10:11:49"],
                               ["SU52006RMFS2", None, 0, 0, "2026-12-08 09:15:16"], ["SU26238RMFS4", 60.2, 15.1, 3000, "2026-12-08 10:00:00"]]}}


def wbi_fetch(url):
    if "real_yield" in url:
        return UST_REAL
    if "daily_treasury_yield_curve" in url:
        return UST_NOM
    if "IUDSRZC" in url:
        return BOE_REAL
    if "IUDSIZC" in url:
        return BOE_INFL
    if "moex" in url:
        return json.dumps(OFZ)
    raise AssertionError(url)


class InflationLinked(unittest.TestCase):
    def test_build_all_three_markets(self):
        path = tmpfile("wbi.json")
        self.assertEqual(wbi.build(NOW, path=path, fetch=wbi_fetch), 3)
        d = load(path)
        us = d["us"]
        self.assertEqual((us["date"], us["now"]["r10Y"], us["now"]["n10Y"], us["now"]["b10Y"]), ("2026-12-07", 2.89, 5.01, 2.12))
        self.assertEqual(us["w"]["b10Y"], 2.15)
        self.assertEqual(d["uk"]["now"]["b10Y"], 3.1104)
        self.assertEqual(d["uk"]["w"]["r5Y"], 1.5828)
        self.assertEqual([r["s"] for r in d["ru"]], ["SU52002RMFS1", "SU52003RMFS9"], "only priced OFZ-IN, nearest first")
        self.assertEqual(d["ru"][1]["px"], 85.441, "no trade today: yesterday's price")

    def test_one_failed_market_keeps_its_old_block(self):
        path = tmpfile("wbi.json")
        wbi.build(NOW, path=path, fetch=wbi_fetch)

        def no_boe(url):
            if "bankofengland" in url:
                raise OSError("down")
            return wbi_fetch(url)
        self.assertEqual(wbi.build(NOW + timedelta(hours=2), path=path, fetch=no_boe), 2)
        self.assertEqual(load(path)["uk"]["now"]["r10Y"], 2.1246)


class MarketIndicators(unittest.TestCase):
    def setUp(self):
        self.docs = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.docs, "universe"))
        rows = [[f"S{i}", f"Co {i}", 10.0, (i % 5) - 2.0, 1e9, 1000 * (i + 1), "Tech", "Software", ["NYSE", "NASDAQ", "AMEX"][i % 3], "US"] for i in range(30)]
        with open(os.path.join(self.docs, "universe", "us.json"), "w") as f:
            json.dump({"updated": "2026-12-08T07:00:00+00:00", "cols": ["s", "n", "px", "ch", "mc", "v", "sec", "ind", "x", "co"], "rows": rows}, f)
        with open(os.path.join(self.docs, "moex.json"), "w") as f:
            json.dump({"updated": "2026-12-08T07:00:00+00:00", "rows": [{"s": f"M{i}", "ch": 1.0 if i < 6 else -0.5, "val": 1e6, "cap": 1e9} for i in range(10)]}, f)

    def test_breadth(self):
        b = emi.breadth([(1.0, 100, 5), (-2.0, 300, 5), (0.0, 100, None), (6.0, None, 1), (-7.0, 0, 1)])
        self.assertEqual((b["cnt"], b["up"], b["dn"], b["flat"], b["big_up"], b["big_dn"], b["med"]), (5, 2, 2, 1, 1, 1, 0.0))
        self.assertEqual((b["val"], b["upv"], b["cap"]), (500, 20.0, 12))
        self.assertIsNone(emi.breadth([(1, 1, 1)] * 4))

    def test_build(self):
        html = ("<script>var maxDate = '2026-12-07';\nvar avg_data = {\"Notional Value\":{\"normal\":{\"y\":{\"data\":["
                "{\"avg_value\":501973760828.3,\"mktname\":\"trfsdqdndb\",\"mktdesc\":\"TRFs (DQ,DN,DB)\",\"avg_mktshare\":0.4799},"
                "{\"avg_value\":206719020076.6,\"mktname\":\"nysepnacm\",\"mktdesc\":\"NYSE (P,N,A,C,M)\",\"avg_mktshare\":0.1976}]}}},"
                "\"Volume\":{\"normal\":{\"y\":{\"data\":[{\"avg_value\":10206105691.7,\"mktname\":\"trfsdqdndb\",\"mktdesc\":\"TRFs (DQ,DN,DB)\",\"avg_mktshare\":0.5063}]}}}};\n"
                "var avg_totals = {};</script>")
        turn = {"turnovers": {"columns": ["NAME", "ID", "VALTODAY", "VALTODAY_USD", "NUMTRADES", "UPDATETIME", "TITLE"],
                              "data": [["stock", 1, 370761.9, 4453.6, 436837, "2026-12-08 10:11:52", "Securities Market"],
                                       ["currency", 3, None, None, None, "2026-12-08 10:11:51", "FX Market"],
                                       ["TOTALS", None, 463021.6, 5561.8, 737318, "2026-12-08 10:11:52", "Total on Moscow Exchange"]]},
                "turnoversprevdate": {"columns": ["NAME", "ID", "VALTODAY", "VALTODAY_USD", "NUMTRADES", "UPDATETIME", "TITLE"],
                                      "data": [["stock", 1, 9168481.7, 109962.6, 4777590, "2026-12-07 23:49:58", "Securities Market"]]}}
        calls = []

        def fetch(url):
            calls.append(url)
            return html if "cboe" in url else json.dumps(turn)
        path = os.path.join(self.docs, "emi.json")
        with mock.patch.object(emi, "DOCS", self.docs):
            self.assertEqual(emi.build(NOW, path=path, fetch=fetch), 4)
            d = load(path)
            by = {m["k"]: m for m in d["markets"]}
            self.assertEqual(by["US-NYSE"]["n"], "NYSE")
            self.assertEqual(by["US-NYSE"]["cnt"], 10)
            self.assertEqual((by["MOEX"]["up"], by["MOEX"]["dn"]), (6, 4))
            self.assertEqual(d["moex"]["today"][0], {"k": "stock", "t": "Securities Market", "rub": 370761900000, "usd": 4453600000,
                                                      "deals": 436837, "at": "2026-12-08 10:11:52"})
            self.assertEqual(len(d["moex"]["today"]), 2, "markets without turnover are skipped")
            self.assertEqual(d["venues"]["date"], "2026-12-07")
            self.assertEqual(d["venues"]["val"][0], {"n": "TRFs (DQ,DN,DB)", "k": "trfsdqdndb", "v": 501973760828, "sh": 47.99})
            calls.clear()
            self.assertEqual(emi.build(NOW + timedelta(minutes=30), path=path, fetch=fetch), 4)
            self.assertFalse(any("cboe" in u for u in calls), "venue shares are daily: kept for hours")
            self.assertEqual(load(path)["venues"]["val"][0]["sh"], 47.99)


class Wiring(unittest.TestCase):
    def test_the_bot_builds_and_publishes_every_file(self):
        import news_bot
        with open(os.path.join(ROOT, "news_bot.py"), encoding="utf-8") as f:
            src = f.read()
        with open(os.path.join(ROOT, ".gitignore"), encoding="utf-8") as f:
            ignore = f.read().split()
        for mod in ("ccrv", "hivg", "oecd", "ddis", "wbi", "emi"):
            self.assertIn(f"docs/{mod}.json", news_bot.DATA_PATHS)
            self.assertIn(f'("{mod}", ', src)
            self.assertIn(f"/docs/{mod}.json", ignore)
        self.assertLess(src.index('("universe", '), src.index('("emi", '), "breadth is counted from the fresh market lists")

    def test_inflation_linked_funds_are_in_the_returns_file_and_the_terminal(self):
        have = {x["s"]: x for x in perf.items()}
        for s in perf.LINKERS:
            self.assertEqual(have[s]["y"], s)
        with open(os.path.join(ROOT, "docs", "terminal", "world.js"), encoding="utf-8") as f:
            src = f.read()
        part = src[src.index("var WBI_ETF = ["):src.index("];", src.index("var WBI_ETF = ["))]
        self.assertEqual(re.findall(r"\['([A-Z.]+)'", part), perf.LINKERS)


if __name__ == "__main__":
    unittest.main()
