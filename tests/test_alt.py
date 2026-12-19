import json
import os
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FX = os.path.join(HERE, "fixtures", "alt")
sys.path.insert(0, ROOT)

import attention  # noqa: E402
import close  # noqa: E402
import cot  # noqa: E402
import govc  # noqa: E402
import grid  # noqa: E402
import jets  # noqa: E402
import pred  # noqa: E402
import replay  # noqa: E402
import shortvol  # noqa: E402
import tsa  # noqa: E402

NOW = datetime(2026, 12, 18, 23, 30, tzinfo=timezone.utc)


def tmpfile(name):
    return os.path.join(tempfile.mkdtemp(), name)


def load(name):
    with open(os.path.join(FX, name), encoding="utf-8") as f:
        return json.load(f) if name.endswith(".json") else f.read()


def tx(rid, amt, who, date, **kw):
    return {"Award ID": rid, "Mod": kw.get("mod", "P00001"), "Recipient Name": who, "Action Date": date, "Transaction Amount": amt,
            "Awarding Agency": kw.get("ag", "Department of Defense"), "Awarding Sub Agency": kw.get("sub", "Department of the Navy"),
            "Award Type": "DELIVERY ORDER", "Transaction Description": kw.get("desc", "FUNDING"), "internal_id": "1",
            "generated_internal_id": kw.get("u", "CONT_AWD_" + rid + "_9700_-NONE-_-NONE-"), "NAICS": kw.get("naics"), "PSC": kw.get("psc")}


class GovcTest(unittest.TestCase):
    def test_listed_companies(self):
        cases = {"LOCKHEED MARTIN CORPORATION": "LMT", "SIKORSKY AIRCRAFT CORPORATION": "LMT", "RAYTHEON COMPANY": "RTX",
                 "ELECTRIC BOAT CORPORATION": "GD", "BATH IRON WORKS CORPORATION": "GD", "HUNTINGTON INGALLS INCORPORATED": "HII",
                 "L3HARRIS TECHNOLOGIES, INC.": "LHX", "LEIDOS, INC.": "LDOS", "LEIDOS INNOVATIONS CORPORATION": "LDOS",
                 "AMENTUM SERVICES, INC.": "AMTM", "SPACE EXPLORATION TECHNOLOGIES CORP.": "SPCX", "THE GEO GROUP INC": "GEO",
                 "BOOZ ALLEN HAMILTON INC.": "BAH", "HONEYWELL INTERNATIONAL INC.": "HON", "KBR WYLE SERVICES, LLC": "KBR",
                 "PALANTIR USG INC": "PLTR", "BOEING COMPANY, THE": "BA", "JACOBS TECHNOLOGY INC.": "J"}
        for name, tk in cases.items():
            self.assertEqual(govc.ticker_of(name), tk, name)
        for name in ("BECHTEL NATIONAL, INC.", "CSI AVIATION, INC.", "BATTELLE ENERGY ALLIANCE, LLC", "ENERGY, DEPARTMENT OF",
                     "SALUS WORLDWIDE SOLUTIONS CORP", "DELOITTE CONSULTING LLP", "SAFE BOATS INTERNATIONAL", "KBRAND LLC"):
            self.assertIsNone(govc.ticker_of(name), name)

    def test_fetch_pages_until_below_threshold(self):
        pages = {1: [tx("A1", "1070000000.00", "CSI AVIATION, INC.", "2026-12-07", ag="Department of Homeland Security"),
                     tx("A2", 250000000.0, "SPACE EXPLORATION TECHNOLOGIES CORP.", "2026-12-10", ag="National Aeronautics and Space Administration",
                        naics={"code": "336414", "description": "x"}, psc="AJ47")],
                 2: [tx("A3", 12000000.0, "LEIDOS, INC.", "2026-12-01"), tx("A4", 9000000.0, "LEIDOS, INC.", "2026-12-01"),
                     tx("A5", 8000000.0, "LEIDOS, INC.", "2026-12-01")],
                 3: [tx("A6", 7000000.0, "X", "2026-12-01")]}
        bodies = []

        def post(body):
            bodies.append(body)
            p = body["page"]
            return {"results": pages.get(p, []), "page_metadata": {"page": p, "hasNext": p < 3}}

        rows = govc.fetch(NOW, post=post)
        self.assertEqual(len(bodies), 2)
        self.assertEqual(bodies[0]["filters"]["award_type_codes"], ["A", "B", "C", "D"])
        self.assertEqual(bodies[0]["filters"]["time_period"], [{"start_date": "2026-11-03", "end_date": "2026-12-18"}])
        self.assertEqual(bodies[0]["sort"], "Transaction Amount")
        self.assertEqual([r["id"] for r in rows], ["A2", "A1", "A3"])
        sx = rows[0]
        self.assertEqual((sx["tk"], sx["naics"], sx["psc"], sx["a"]), ("SPCX", "336414", "AJ47", 250000000.0))
        self.assertTrue(sx["u"].startswith("CONT_AWD_A2"))
        self.assertNotIn("tk", rows[1])

    def test_build_and_keep_old_on_error(self):
        p = tmpfile("govc.json")
        post = lambda body: {"results": [tx("A1", 5.5e8, "LOCKHEED MARTIN CORP", "2026-12-15")], "page_metadata": {"hasNext": False}}
        self.assertEqual(govc.build(NOW, path=p, post=post), 1)
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual(d["actions"][0]["tk"], "LMT")
        self.assertEqual(govc.build(NOW + timedelta(minutes=10), path=p, post=post), 0)

        def bad(body):
            raise OSError("down")
        self.assertEqual(govc.build(NOW + timedelta(hours=3), path=p, post=bad), 0)
        with open(p, encoding="utf-8") as f:
            self.assertEqual(json.load(f)["actions"][0]["r"], "LOCKHEED MARTIN CORP")

    def test_alerts_first_run_is_quiet_then_new_big_ones(self):
        st = {}
        a = govc.clean(tx("A1", 6e8, "BECHTEL NATIONAL, INC.", "2026-12-10"))
        b = govc.clean(tx("A2", 1.5e8, "LOCKHEED MARTIN CORP", "2026-12-10"))
        c = govc.clean(tx("A3", 1.5e8, "BECHTEL NATIONAL, INC.", "2026-12-11"))
        self.assertEqual(govc.alerts(st, {"actions": [a]}), [])
        new = govc.alerts(st, {"actions": [a, b, c]})
        self.assertEqual([x["id"] for x in new], ["A2"])
        self.assertEqual(govc.alerts(st, {"actions": [a, b, c]}), [])
        for lang in ("en", "ru", "zh", "ar"):
            m = govc.messages(new, lang)[0]
            self.assertIn("<code>LMT</code>", m)
            self.assertIn("usaspending.gov/award/CONT_AWD_A2", m)
        self.assertIn("$150 млн · <b>LOCKHEED", govc.messages(new, "ru")[0])
        self.assertIn("$1.50亿", govc.messages(new, "zh")[0])


class CotTest(unittest.TestCase):
    def test_real_rows(self):
        fx = load("cftc.json")
        h = cot.rows_of(cot.TFF, fx["tff"])["13874A"]
        self.assertEqual([r[0] for r in h], ["2026-12-14", "2026-12-16"])
        self.assertEqual(h[-1][1:5], [2648405, 285988 - 462272, 1123758 - 232881, 172743 - 1068556])
        g = cot.rows_of(cot.DIS, fx["dis"])["088691"][0]
        self.assertEqual(g[1:5], [365321, 131231 - 24321, 13314 - 13466, 21714 - 211937])
        s = cot.summary(h)
        self.assertEqual(s["ch"], -176284 - (-158377))
        self.assertEqual(s["oich"], 2648405 - 2520349)

    def test_percentile_and_index(self):
        fx = load("cftc.json")["gold_mm"]
        h = [[d, oi, lg - sh, 0, 0, lg, sh] for d, lg, sh, oi in sorted(fx)]
        s = cot.summary(h)
        nets = [r[2] for r in h]
        self.assertEqual(s["net"], 131231 - 24321)
        self.assertEqual(s["lo"], min(nets))
        self.assertEqual(s["hi"], max(nets))
        below = sum(1 for v in nets if v < s["net"])
        self.assertAlmostEqual(s["p3"], round((below + 0.5) / len(nets) * 100, 1))
        self.assertEqual(s["pct_oi"], round(106910 / 365321 * 100, 2))

    def test_url_and_build(self):
        u = cot.url_for(cot.TFF, ["13874A", "209742"], "2023-12-01")
        q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
        self.assertTrue(u.startswith("https://publicreporting.cftc.gov/resource/gpe5-46if.json?"))
        self.assertIn("cftc_contract_market_code in ('13874A','209742')", q["$where"][0])
        self.assertIn("swap__positions_short_all", cot.FIELDS[cot.DIS])
        fx = load("cftc.json")
        rows = {cot.TFF: [], cot.DIS: []}
        for k, code, ds, *_ in cot.MARKETS:
            src = fx["tff"] if ds == cot.TFF else fx["dis"]
            for r in src:
                rows[ds].append(dict(r, cftc_contract_market_code=code))
        p = tmpfile("cot.json")
        n = cot.build(NOW, path=p, fetch=lambda url: rows[cot.TFF if "gpe5-46if" in url else cot.DIS])
        self.assertEqual(n, len(cot.MARKETS))
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        es = next(m for m in d["markets"] if m["k"] == "ES")
        self.assertEqual((es["g"], es["ds"], es["d"], len(es["n"])), ("eq", "tff", "2026-12-16", 4))
        self.assertEqual(d["asof"], "2026-12-16")


class JetsTest(unittest.TestCase):
    def test_real_teterboro_sample(self):
        n, mk, ty = jets.count(load("adsb_kteb.json"))
        self.assertEqual(n, 8)
        self.assertEqual(mk, {"cess": 4, "bomb": 4})
        self.assertEqual(ty, {"C68A": 3, "GLEX": 2, "GL5T": 2, "C560": 1})

    def test_build_history_and_no_registrations(self):
        p = tmpfile("jets.json")
        fx = load("adsb_kteb.json")
        urls = []

        def fetch(url):
            urls.append(url)
            return fx
        self.assertEqual(jets.build(NOW, path=p, fetch=fetch), len(jets.AIRFIELDS))
        self.assertIn("https://api.adsb.lol/v2/point/40.8501/-74.0608/10", urls)
        jets.build(NOW + timedelta(hours=1), path=p, fetch=lambda url: {"ac": []})
        with open(p, encoding="utf-8") as f:
            raw = f.read()
        d = json.loads(raw)
        teb = next(a for a in d["fields"] if a["id"] == "KTEB")
        self.assertEqual([x[1] for x in teb["h"]], [8, 0])
        self.assertEqual((teb["now"], teb["d1"], teb["mx"]), (0, 4.0, 8))
        self.assertEqual(d["total"][-1][1], 0)
        self.assertEqual(d["total"][0][1], 8 * len(jets.AIRFIELDS))
        self.assertNotIn("N930QS", raw)
        self.assertNotIn("EJA", raw)

    def test_partial_failure_keeps_old_and_total_skips_gaps(self):
        p = tmpfile("jets.json")
        fx = load("adsb_kteb.json")
        jets.build(NOW, path=p, fetch=lambda url: fx)

        def half(url):
            if "40.8501" in url:
                raise OSError("timeout")
            return fx
        jets.build(NOW + timedelta(hours=1), path=p, fetch=half)
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        teb = next(a for a in d["fields"] if a["id"] == "KTEB")
        self.assertEqual(len(teb["h"]), 1)
        self.assertEqual(teb["now"], 8)
        self.assertEqual([x[1] for x in d["total"]], [8 * len(jets.AIRFIELDS)] * 2, "an hour's gap takes the nearest reading")
        for h in (2, 3):
            jets.build(NOW + timedelta(hours=h), path=p, fetch=half)
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual(len(d["total"]), 3, "after more than two hours without a reading that hour is left out")

    def test_gives_up_quickly_when_adsb_is_down(self):
        p = tmpfile("jets.json")
        calls = []

        def down(url):
            calls.append(url)
            raise TimeoutError("timed out")
        self.assertEqual(jets.build(NOW, path=p, fetch=down), 0)
        self.assertEqual(len(calls), 3, "three misses in a row stop the round")

    def test_live_file_total(self):
        d = {"fields": [{"id": "A", "h": [[0, 1], [3600, 2], [7200, 3]]}, {"id": "B", "h": [[0, 5], [7200, 6]]}, {"id": "C", "h": [[0, 9]]}]}
        self.assertEqual(jets.total(d["fields"], 7200 + 86399), {0: 6, 3600: 7, 7200: 9}, "a field silent for a day is not live")


class ShortVolTest(unittest.TestCase):
    def test_parse_real_file(self):
        d = shortvol.parse(load("finra_cnms_20261218.txt"))
        self.assertEqual(len(d), 14)
        sv, tv = d["AAPL"]
        self.assertAlmostEqual(sv / tv * 100, 58.40, places=2)
        self.assertNotIn("Date", d)

    def test_candidates_skip_weekends_and_wait_for_the_file(self):
        self.assertEqual(shortvol.candidates(datetime(2026, 12, 18, 22, 0, tzinfo=timezone.utc), 3), ["20261217", "20261216", "20261215"])
        self.assertEqual(shortvol.candidates(datetime(2026, 12, 18, 23, 30, tzinfo=timezone.utc), 3), ["20261218", "20261217", "20261216"])
        self.assertEqual(shortvol.candidates(datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc), 2), ["20261218", "20261217"])

    def test_build_backfills_and_skips_holidays(self):
        text = load("finra_cnms_20261218.txt")
        p, h = tmpfile("shortvol.json"), tmpfile("shortvol_hist.json")
        many = text + "".join(f"20261218|Z{i:04d}|10|0|20|Q\n" for i in range(1200))

        def fetch(url):
            day = url[-12:-4]
            if day == "20261211":
                raise urllib.error.HTTPError(url, 404, "nf", None, None)
            return many.replace("20261218|", day + "|")
        n = shortvol.build(NOW, path=p, hist_path=h, fetch=fetch, per_run=4)
        self.assertGreater(n, 0)
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual(d["date"], "20261218")
        self.assertEqual(len(d["dates"]), 4)
        aapl = next(r for r in d["rows"] if r["s"] == "AAPL")
        self.assertEqual((aapl["w"], len(aapl["h"]), aapl["r"]), (1, 4, 58.4))
        self.assertEqual(aapl["dz"], 0.0)
        with open(h, encoding="utf-8") as f:
            hist = json.load(f)
        self.assertLessEqual(len(hist["days"]["20261218"]), shortvol.TOP + 140)
        shortvol.build(NOW + timedelta(hours=3), path=p, hist_path=h, fetch=fetch, per_run=10)
        with open(h, encoding="utf-8") as f:
            hist = json.load(f)
        self.assertIn("20261211", hist["missing"])
        self.assertNotIn("20261211", hist["days"])


class AttentionTest(unittest.TestCase):
    def test_real_series(self):
        pts = attention.series(load("wiki_recession.json"))
        self.assertEqual(pts[0], ["2026-12-10", 326])
        self.assertEqual(pts[-1], ["2026-12-17", 310])
        s = attention.stats(pts)
        self.assertEqual((s["v"], s["pk"], s["pkd"], s["med"]), (310, 515, "2026-12-15", 248))
        self.assertEqual(s["x"], round(310 / 248, 2))
        d = attention.dense([["2026-12-10", 1], ["2026-12-12", 3]])
        self.assertEqual(d, {"h0": "2026-12-10", "h": [1, None, 3]})

    def test_build_urls_and_failures(self):
        fx = load("wiki_recession.json")
        long = {"items": [dict(fx["items"][0], timestamp=(datetime(2026, 11, 1) + timedelta(days=i)).strftime("%Y%m%d00"), views=100 + i) for i in range(47)]}
        urls = []

        def fetch(url):
            urls.append(url)
            if "Bitcoin" in url:
                raise OSError("x")
            return long
        p = tmpfile("attention.json")
        self.assertEqual(attention.build(NOW, path=p, fetch=fetch), len(attention.TOPICS) - 1)
        self.assertTrue(any("/per-article/en.wikipedia.org/all-access/user/Government_shutdowns_in_the_United_States/daily/" in u for u in urls))
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual(len(d["topics"]), len(attention.TOPICS) - 1)
        self.assertTrue(all(len(t["n"]) == 4 for t in d["topics"]))


class TsaTest(unittest.TestCase):
    PAGE = """<table><thead><tr><th>Date</th><th>Numbers</th></tr></thead><tbody>
      <tr><td>12/17/2026</td><td>2,412,345</td></tr><tr><td>12/16/2026</td><td>2,198,765</td></tr>
      <tr><td>12/15/2026</td><td>2,301,004</td></tr><tr><td>12/14/2026</td><td>2,602,118</td></tr>
      <tr><td>12/13/2026</td><td>2,455,901</td></tr><tr><td>12/12/2026</td><td>2,010,555</td></tr>
      <tr><td>12/11/2026</td><td>2,610,200</td></tr><tr><td>Total</td><td>x</td></tr></tbody></table>"""

    def test_parse_html(self):
        d = tsa.parse_html(self.PAGE)
        self.assertEqual(len(d), 7)
        self.assertEqual(d["2026-12-17"], 2412345)

    def test_mirror_when_site_refuses(self):
        csv = "date,weekday,screened\n" + "".join(f"2026-11-{i:02d},Mon,{2000000 + i}\n" for i in range(1, 29))

        def fetch(url):
            if "tsa.gov" in url:
                raise urllib.error.HTTPError(url, 403, "denied", None, None)
            return csv
        p = tmpfile("tsa.json")
        self.assertEqual(tsa.build(NOW, path=p, fetch=fetch), 28)
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual(d["via"], "datahub.io (TSA)")
        self.assertEqual(d["days"][-1], ["2026-11-28", 2000028])

    def test_site_first(self):
        seen = []

        def fetch(url):
            seen.append(url)
            return self.PAGE
        p = tmpfile("tsa.json")
        tsa.build(NOW, path=p, fetch=fetch)
        self.assertEqual(seen[0], tsa.PAGE)
        self.assertIn("https://www.tsa.gov/travel/passenger-volumes/2025", seen)


class GridTest(unittest.TestCase):
    @staticmethod
    def payload(rows):
        return {"response": {"total": str(len(rows)), "data": rows}}

    def test_build(self):
        t0 = datetime(2026, 12, 18, 22, tzinfo=timezone.utc)
        reg = []
        for h in range(24 * 8):
            t = (t0 - timedelta(hours=h)).strftime("%Y-%m-%dT%H")
            for code, _ in grid.REGIONS:
                base = 400000 if code == "US48" else 30000
                reg.append({"period": t, "respondent": code, "respondent-name": code, "type": "D", "type-name": "Demand", "value": str(base + h), "value-units": "megawatthours"})
                reg.append({"period": t, "respondent": code, "respondent-name": code, "type": "DF", "type-name": "Day-ahead demand forecast", "value": str(base + h + 5), "value-units": "megawatthours"})
        fuel = []
        for h in range(48):
            t = (t0 - timedelta(hours=h)).strftime("%Y-%m-%dT%H")
            for code, name, v in (("NG", "Natural Gas", 180000), ("NUC", "Nuclear", 90000), ("SUN", "Solar", 0), ("WND", "Wind", 60000),
                                  ("COL", "Coal", 70000), ("BAT", "Battery storage", -500), ("PS", "Pumped storage", 200), ("OTH", "Other", 1000)):
                fuel.append({"period": t, "respondent": "US48", "fueltype": code, "type-name": name, "value": str(v), "value-units": "megawatthours"})
        urls = []

        def fetch(url):
            urls.append(url)
            q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
            if "fuel-type-data" in url:
                return self.payload(fuel)
            if q.get("end"):
                return self.payload([r for r in reg if r["respondent"] == "US48" and r["type"] == "D"][:200])
            who, types, start = set(q["facets[respondent][]"]), set(q["facets[type][]"]), q["start"][0]
            rows = [r for r in reg if r["respondent"] in who and r["type"] in types and r["period"] >= start]
            self.assertLessEqual(len(rows), 5000, "one page per request")
            off, n = int(q["offset"][0]), int(q["length"][0])
            return self.payload(rows[off:off + n])
        os.environ["EIA_API_KEY"] = "k"
        try:
            p = tmpfile("grid.json")
            self.assertEqual(grid.build(NOW, path=p, fetch=fetch), 24 * 8)
        finally:
            del os.environ["EIA_API_KEY"]
        self.assertTrue(all("api_key=k" in u for u in urls))
        self.assertEqual(sum(1 for u in urls if "region-data" in u and "end=" not in u), 3)
        self.assertEqual(len(urls), 5)
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual(d["us48"]["h"][-1][1:], [400000, 400005])
        self.assertEqual(len(d["regions"]), len(grid.REGIONS) - 1)
        tx = next(r for r in d["regions"] if r["id"] == "TEX")
        self.assertEqual((tx["d"], tx["df"], tx["wk"]), (30000, 30005, 30000 + 168))
        mix = {f["id"]: f for f in d["mix"]["fuels"]}
        self.assertEqual(mix["NG"]["v"], 180000)
        self.assertEqual(mix["BAT"]["v"], -300)
        self.assertNotIn("SUN", mix)
        self.assertEqual(grid.fuel_of("Solar with integrated battery storage"), "SUN")

    def test_refused_requests_go_through_the_bot_server(self):
        from unittest import mock
        sent = []

        class Resp:
            def __init__(self, body): self.body = body
            def read(self): return self.body
            def __enter__(self): return self
            def __exit__(self, *a): return False

        def urlopen(req, timeout=None):
            sent.append((req.full_url, req.headers.get("Authorization")))
            return Resp(json.dumps(self.payload([{"period": "2026-12-18T22", "value": "1"}])).encode())

        def refused(url, timeout=60, tries=2):
            raise RuntimeError("HTTP 403: <HTML><HEAD><TITLE>Access Denied</TITLE>")

        url = grid.EIA + "region-data/data/?api_key=k&start=2026-12-10T00"
        env = {"WORKER_URL": "https://w.example/", "TELEGRAM_BOT_TOKEN": "1:T"}
        with mock.patch.dict(os.environ, env), mock.patch.object(grid, "_get", refused), mock.patch.object(grid.urllib.request, "urlopen", urlopen), \
                mock.patch.object(grid, "_relay_since", 0.0):
            self.assertEqual(grid.fetch(url)["response"]["data"][0]["value"], "1")
            grid.fetch(url)
        self.assertEqual(len(sent), 2, "after a refusal the next request goes straight to the bot server")
        self.assertEqual(sent[0][0], "https://w.example/eia/region-data/data/?api_key=k&start=2026-12-10T00")
        import hashlib
        self.assertEqual(sent[0][1], "Bearer " + hashlib.sha256(b"econnews-sync:1:T").hexdigest())
        with mock.patch.dict(os.environ, {"WORKER_URL": "", "TELEGRAM_BOT_TOKEN": ""}), mock.patch.object(grid, "_get", refused), \
                mock.patch.object(grid, "CONFIG", tmpfile("none.json")), mock.patch.object(grid, "_relay_since", 0.0):
            with self.assertRaises(RuntimeError):
                grid.fetch(url)

    def test_needs_key(self):
        os.environ.pop("EIA_API_KEY", None)
        self.assertEqual(grid.build(NOW, path=tmpfile("g.json"), fetch=lambda u: {}), 0)


class PredTest(unittest.TestCase):
    def test_threshold_ladder_keeps_the_informative_rows(self):
        e = {"event_ticker": "KXFED-27JAN", "title": "Fed funds rate after Jan 2027 meeting?",
             "markets": [{"yes_sub_title": f"Above {x:.2f}%", "status": "active", "yes_bid_dollars": f"{p - 0.005:.3f}", "yes_ask_dollars": f"{p + 0.005:.3f}"}
                         for x, p in [(0, 0.995), (0.25, 0.995), (3.25, 0.99), (3.5, 0.95), (3.75, 0.6), (4.0, 0.2), (4.25, 0.03), (4.5, 0.01), (4.75, 0.005)]]}
        r = pred.kalshi_event(e, "KXFED", "fed")
        self.assertEqual(r["lad"], 1)
        self.assertEqual([o["n"] for o in r["o"]], ["Above 3.25%", "Above 3.50%", "Above 3.75%", "Above 4.00%", "Above 4.25%", "Above 4.50%"])
        plain = pred.kalshi_event({"event_ticker": "X", "title": "Fed decision?", "markets": [
            {"yes_sub_title": n, "status": "active", "yes_bid_dollars": b, "yes_ask_dollars": a} for n, b, a in
            (("Hold", "0.15", "0.17"), ("Hike 25bps", "0.81", "0.82"), ("Cut 25bps", "0.00", "0.01"), ("Hike >25bps", "0.01", "0.02"))]}, "X", "fed")
        self.assertNotIn("lad", plain)
        self.assertEqual(plain["o"][0]["n"], "Hike 25bps")

    POLY = [{"id": "16084", "slug": "fed-decision-in-january", "title": "Fed decision in January?", "endDate": "2027-01-27T12:00:00Z",
             "volume": 1.2e8, "volume24hr": 3.4e6, "liquidity": 2e6, "markets": [
                 {"question": "Fed decreases interest rates by 25 bps after January 2027 meeting?", "groupItemTitle": "25 bps decrease",
                  "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.235\", \"0.765\"]", "bestBid": 0.23, "bestAsk": 0.24,
                  "oneDayPriceChange": -0.02, "volume24hr": 1e6, "active": True, "closed": False},
                 {"question": "No change in Fed interest rates after January 2027 meeting?", "groupItemTitle": "No change",
                  "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0.74\", \"0.26\"]", "bestBid": 0.74, "bestAsk": 0.75,
                  "oneDayPriceChange": 0.03, "volume24hr": 2e6, "active": True, "closed": False},
                 {"question": "Old", "groupItemTitle": "50+ bps decrease", "outcomes": "[\"Yes\", \"No\"]", "outcomePrices": "[\"0\", \"1\"]",
                  "active": True, "closed": True}]},
            {"id": "9", "slug": "us-recession-in-2027", "title": "US recession in 2027?", "endDate": "2027-12-31T12:00:00Z",
             "volume": 5e6, "volume24hr": 1e5, "markets": [{"question": "US recession in 2027?", "outcomes": "[\"Yes\", \"No\"]",
                                                              "outcomePrices": "[\"0.31\", \"0.69\"]", "oneDayPriceChange": 0.01, "active": True, "closed": False}]}]
    KALSHI = {"events": [{"event_ticker": "KXFEDDECISION-27JAN", "series_ticker": "KXFEDDECISION", "title": "Fed decision in Jan 2027?", "sub_title": "",
                          "markets": [{"ticker": "KXFEDDECISION-27JAN-H0", "yes_sub_title": "Hold", "status": "active", "yes_bid_dollars": "0.7400",
                                       "yes_ask_dollars": "0.7500", "last_price_dollars": "0.7500", "previous_price_dollars": "0.7100",
                                       "volume_24h_fp": "120345.00", "open_interest_fp": "990000.00", "close_time": "2027-01-27T18:55:00Z"},
                                      {"ticker": "KXFEDDECISION-27JAN-C25", "yes_sub_title": "Cut 25bps", "status": "active", "yes_bid_dollars": "0.2300",
                                       "yes_ask_dollars": "0.2500", "last_price_dollars": "0.2400", "previous_price_dollars": "0.2700",
                                       "volume_24h_fp": "80000.00", "open_interest_fp": "500000.00", "close_time": "2027-01-27T18:55:00Z"},
                                      {"ticker": "KXFEDDECISION-27JAN-X", "yes_sub_title": "Settled", "status": "finalized", "last_price_dollars": "1.0000"}]}]}

    def fetch(self, url):
        if "polymarket" in url:
            return self.POLY if "tag_slug=fed-rates" in url else []
        if "series_ticker=KXFEDDECISION" in url:
            return self.KALSHI
        return {"events": []}

    def test_polymarket_grouped_and_binary(self):
        e = pred.poly_event(self.POLY[0], "fed")
        self.assertEqual([o["n"] for o in e["o"]], ["No change", "25 bps decrease"])
        self.assertEqual(e["o"][0]["p"], 0.745)
        self.assertEqual(e["u"], "https://polymarket.com/event/fed-decision-in-january")
        b = pred.poly_event(self.POLY[1], "growth")
        self.assertEqual([(o["n"], o["p"], o["ch"]) for o in b["o"]], [("No", 0.69, -0.01), ("Yes", 0.31, 0.01)])

    def test_kalshi(self):
        e = pred.kalshi_event(self.KALSHI["events"][0], "KXFEDDECISION", "fed")
        self.assertEqual([o["n"] for o in e["o"]], ["Hold", "Cut 25bps"])
        self.assertEqual((e["o"][0]["p"], e["o"][0]["ch"]), (0.745, 0.04))
        self.assertEqual(e["v24"], 200345.0)
        self.assertEqual(e["u"], "https://kalshi.com/markets/kxfeddecision")

    def test_build_and_fallback_host(self):
        hosts = []

        def fetch(url):
            hosts.append(urllib.parse.urlparse(url).netloc)
            if "external-api.kalshi.com" in url:
                raise OSError("dns")
            return self.fetch(url)
        p = tmpfile("pred.json")
        self.assertEqual(pred.build(NOW, path=p, fetch=fetch), 3)
        self.assertIn("api.elections.kalshi.com", hosts)
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual([e["src"] for e in d["events"]], ["Kalshi", "Polymarket", "Polymarket"])


class CloseTest(unittest.TestCase):
    @staticmethod
    def q(short, prices, digits=2, prefix=""):
        base = datetime(2026, 12, 17, 21, 0, tzinfo=timezone.utc)
        series = [(base, prices[0]), (base + timedelta(hours=19), prices[1])]
        return {"short": short, "series": series, "digits": digits, "prefix": prefix, "price": prices[1]}

    def test_note(self):
        quotes = [self.q("S&P", [6800.0, 6834.0], 0), self.q("Nasdaq", [23000.0, 23230.0], 0), self.q("VIX", [16.0, 15.2]),
                  self.q("UST10", [4.10, 4.13]), self.q("BTC", [95000.0, 96900.0], 0, "$")]
        p = tmpfile("stocks.json")
        with open(p, "w", encoding="utf-8") as f:
            json.dump({"stocks": [{"s": "NVDA", "ch": 3.2, "pt": NOW.isoformat()}, {"s": "TSLA", "ch": -2.5, "pt": NOW.isoformat()},
                                  {"s": "OLD", "ch": 9.9, "pt": "2026-12-01T00:00:00+00:00"}],
                       "sectors": [{"sec": "Technology", "ch": 1.1}, {"sec": "Energy", "ch": -0.8}]}, f)
        recent = [{"title": "Fed signals pause", "title_ru": "ФРС намекнула на паузу", "link": "https://x.test/a", "score": 8, "ts": "2026-12-18T15:00:00+00:00"},
                  {"title": "Yesterday", "link": "https://x.test/b", "score": 9, "ts": "2026-12-17T15:00:00+00:00"}]
        seen = []
        make = close.build(NOW, quotes, recent, ai_note=lambda facts: seen.append(facts) or {"en": "Chips led.", "ru": "Рост в чипах."}, stocks_path=p)
        en, ru, zh = make("en"), make("ru"), make("zh")
        self.assertIn("S&P 500 6,834 (+0.50%)", en)
        self.assertIn("UST 10Y 4.13% (+3 bp)", en)
        self.assertIn("UST 10 лет 4,13% (+3 б.п.)", ru)
        self.assertIn("<code>NVDA</code> +3.2%", en)
        self.assertIn("<code>TSLA</code> −2.5%", en)
        self.assertNotIn("OLD", en)
        self.assertIn("Технологии +1,1%", ru)
        self.assertIn("ФРС намекнула на паузу", ru)
        self.assertNotIn("Yesterday", en)
        self.assertIn("Chips led.", en)
        self.assertIn("12月18日", zh)
        self.assertIn("US 10-year yield 4.13% (+3 bp)", seen[0])

    def test_holiday_or_no_session(self):
        quotes = [{"short": "S&P", "series": [(datetime(2026, 12, 17, 20, 0, tzinfo=timezone.utc), 6800.0)], "digits": 0}]
        self.assertIsNone(close.build(NOW, quotes, []))
        self.assertIsNone(close.build(NOW, [], []))


class ReplayTest(unittest.TestCase):
    def test_series_and_build(self):
        t0 = int(datetime(1985, 1, 2, tzinfo=timezone.utc).timestamp())
        n = 5200
        ts = [t0 + i * 86400 for i in range(n)]
        c = [100 + i * 0.01 for i in range(n)]
        o = [None if i == 3 else x - 0.5 for i, x in enumerate(c)]
        payload = {"chart": {"result": [{"timestamp": ts, "indicators": {"quote": [{"open": o, "high": [x + 1 for x in c], "low": [x - 1 for x in c], "close": c[:10] + [None] + c[11:]}]}}]}}
        rows = replay.series(payload)
        self.assertEqual(len(rows), n - 1)
        self.assertEqual(rows[3][1][0], rows[3][1][3])
        p = tmpfile("replay.json")
        urls = []
        self.assertEqual(replay.build(NOW, path=p, fetch=lambda u: urls.append(u) or payload), n - 1)
        self.assertIn("period1=473385600", urls[0])
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual((d["d0"], d["t"][1], len(d["c"])), ("1985-01-02", 1, n - 1))
        self.assertEqual(replay.build(NOW, path=p, fetch=lambda u: {}), 0)


class WiringTest(unittest.TestCase):
    def test_built_published_and_ignored_on_main(self):
        import news_bot
        with open(os.path.join(ROOT, "news_bot.py"), encoding="utf-8") as f:
            src = f.read()
        with open(os.path.join(ROOT, ".gitignore"), encoding="utf-8") as f:
            ignored = f.read().split()
        with open(os.path.join(ROOT, "docs", "terminal", "sw.js"), encoding="utf-8") as f:
            sw = f.read()
        for mod in ("govc", "cot", "pred", "grid", "jets", "shortvol", "attention", "tsa", "replay"):
            self.assertIn(f'("{mod}", ', src, mod)
            self.assertIn(f"docs/{mod}.json", news_bot.DATA_PATHS, mod)
            self.assertIn(f"/docs/{mod}.json", ignored, mod)
        self.assertIn("docs/shortvol_hist.json", news_bot.DATA_PATHS)
        self.assertIn("/docs/shortvol_hist.json", ignored)
        self.assertIn("'./alt.js'", sw)
        self.assertIn("'./replay.js'", sw)


if __name__ == "__main__":
    unittest.main()
