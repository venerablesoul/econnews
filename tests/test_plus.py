import json
import os
import sys
import tempfile
import unittest
import urllib.parse
from datetime import datetime, timedelta, timezone
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import bigmac  # noqa: E402
import energy  # noqa: E402
import reserves  # noqa: E402

NOW = datetime(2026, 12, 6, 12, tzinfo=timezone.utc)

BIGMAC_CSV = "date,iso_a3,currency_code,name,local_price,dollar_ex,dollar_price,USD_raw,EUR_raw,GBP_raw,JPY_raw,CNY_raw,GDP_bigmac,adj_price,USD_adjusted,EUR_adjusted,GBP_adjusted,JPY_adjusted,CNY_adjusted\n"
for d, k in (("2026-01-01", 0.9), ("2026-07-01", 1.0)):
    BIGMAC_CSV += f"{d},USA,USD,United States,6.0,1,6.0,0,0.1,0.1,0.5,0.6,80000,6.0,0,0,0,0,0\n"
    BIGMAC_CSV += f"{d},CHE,CHF,Switzerland,6.8,0.8,{8.5 * k},{0.41 * k},0.5,0.5,1,1,90000,8,0.2,0,0,0,0\n"
    BIGMAC_CSV += f"{d},JPN,JPY,Japan,480,150,3.2,{-0.47 * k},-0.4,-0.4,0,0.1,40000,4.5,-0.3,0,0,0,0\n"
    for i in range(20):
        BIGMAC_CSV += f"{d},X{i:02d},XX{i},Country {i},{10 + i},{2 + i / 10},{4 + i / 10},{-0.2 + i / 100},,,,,,,{'' if i % 2 else -0.1},,,,\n"


class BigMac(unittest.TestCase):
    def test_parse_latest_edition_sorted_by_valuation(self):
        d = bigmac.parse(BIGMAC_CSV)
        self.assertEqual(d["date"], "2026-07-01")
        self.assertEqual(d["prev"], "2026-01-01")
        self.assertEqual(d["rows"][0]["c"], "CHE")
        ch = d["rows"][0]
        self.assertEqual(ch["raw"], 41.0)
        self.assertEqual(ch["praw"], 36.9)
        self.assertEqual(ch["adj"], 20.0)
        jp = next(r for r in d["rows"] if r["c"] == "JPN")
        self.assertEqual(jp["raw"], -47.0)
        self.assertEqual(len(d["rows"]), 23)
        self.assertIsNone(next(r for r in d["rows"] if r["c"] == "X01")["adj"])

    def test_build_writes_and_waits(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "bigmac.json")
            self.assertEqual(bigmac.build(NOW, path=path, fetch=lambda u: BIGMAC_CSV), 23)
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            self.assertEqual(d["date"], "2026-07-01")
            self.assertEqual(bigmac.build(NOW + timedelta(hours=2), path=path, fetch=lambda u: BIGMAC_CSV), 0)
            self.assertEqual(bigmac.build(NOW + timedelta(days=2), path=path, fetch=lambda u: "date\n"), 0)


def wb_countries():
    rows = [{"id": "USA", "iso2Code": "US", "name": "United States", "region": {"id": "NAC", "value": "North America"}},
            {"id": "CHN", "iso2Code": "CN", "name": "China", "region": {"id": "EAS", "value": "East Asia & Pacific "}},
            {"id": "WLD", "iso2Code": "1W", "name": "World", "region": {"id": "NA", "value": "Aggregates"}}]
    rows += [{"id": f"C{i:02d}", "iso2Code": f"Z{i % 10}", "name": f"Country {i}", "region": {"id": "ECS", "value": "Europe & Central Asia"}} for i in range(120)]
    return [{"page": 1, "pages": 1, "per_page": 400, "total": len(rows)}, rows]


def wb_values(ind):
    rows = [{"indicator": {"id": ind}, "countryiso3code": "WLD", "date": "2025", "value": 1e13},
            {"indicator": {"id": ind}, "countryiso3code": "CHN", "date": "2025", "value": {"FI.RES.TOTL.CD": 3.5e12, "FI.RES.XGLD.CD": 3.3e12, "FI.RES.TOTL.MO": 13.4}[ind]},
            {"indicator": {"id": ind}, "countryiso3code": "USA", "date": "2024", "value": {"FI.RES.TOTL.CD": 9e11, "FI.RES.XGLD.CD": 2.4e11, "FI.RES.TOTL.MO": 2.6}[ind]}]
    rows += [{"indicator": {"id": ind}, "countryiso3code": f"C{i:02d}", "date": "2025", "value": (i + 1) * 1e9 if ind != "FI.RES.TOTL.MO" else 3.0} for i in range(120)]
    rows.append({"indicator": {"id": ind}, "countryiso3code": "C05", "date": "2025", "value": None})
    return [{"page": 1}, rows]


def wb_fetch(url):
    if "/country?" in url:
        return wb_countries()
    for ind in reserves.IND.values():
        if "/indicator/" + ind in url:
            return wb_values(ind)
    raise AssertionError(url)


class Reserves(unittest.TestCase):
    def test_build_countries_only_with_gold_share(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "reserves.json")
            n = reserves.build(NOW, path=path, fetch=wb_fetch)
            self.assertEqual(n, 122)
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            self.assertEqual(d["rows"][0]["c"], "CHN")
            self.assertEqual(d["rows"][0]["tot"], 3500.0)
            self.assertEqual(d["rows"][0]["gold"], 200.0)
            self.assertEqual(d["rows"][0]["reg"], "East Asia & Pacific")
            us = next(r for r in d["rows"] if r["c"] == "USA")
            self.assertEqual((us["y"], us["gold"], us["mo"]), ("2024", 660.0, 2.6))
            self.assertFalse(any(r["c"] == "WLD" for r in d["rows"]))
            self.assertEqual(reserves.build(NOW + timedelta(hours=5), path=path, fetch=wb_fetch), 0)


def eia_fetch(calls):
    def fetch(url):
        calls.append(url)
        ids = [v for k, v in __import__("urllib.parse").parse.parse_qsl(url.split("?", 1)[1]) if k == "facets[series][]"]
        if "RNGWHHD" in ids:
            raise OSError("down")
        sid = "NW2_EPG0_SWO_R48_BCF" if "NW2_EPG0_SWO_R48_BCF" in ids else ids[0]
        data = [{"period": f"2026-11-{27 - 7 * i:02d}" if 27 - 7 * i > 0 else "2026-10-30", "series": sid, "value": str(400000 - i * 1000)} for i in range(4)]
        data.append({"period": "2026-11-27", "series": "OTHER", "value": "1"})
        data.append({"period": "2026-11-20", "series": sid, "value": "NA"})
        return {"response": {"total": len(data), "data": data}}
    return fetch


class Energy(unittest.TestCase):
    def test_without_key_nothing_happens(self):
        with mock.patch.dict(os.environ, {"EIA_API_KEY": ""}):
            self.assertEqual(energy.build(NOW, path="/nonexistent/x.json", fetch=lambda u: 1 / 0), 0)

    def test_series_newest_first_and_old_kept_when_a_source_fails(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"EIA_API_KEY": "K"}):
            path = os.path.join(tmp, "energy.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"updated": "2026-01-01T00:00:00+00:00", "series": {"henryhub": {"g": "prices", "u": "usd_mmbtu", "f": "d", "p": [["2026-01-01", 3.1]]}}}, f)
            calls = []
            n = energy.build(NOW, path=path, fetch=eia_fetch(calls))
            self.assertEqual(n, len(energy.SERIES))
            self.assertTrue(all("api_key=K" in c and "sort%5B0%5D%5Bdirection%5D=desc" in c for c in calls))
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            crude = d["series"]["crude"]
            self.assertEqual(crude["p"][0], ["2026-11-27", 400000.0])
            self.assertEqual([p[0] for p in crude["p"]], sorted([p[0] for p in crude["p"]], reverse=True))
            self.assertEqual(d["series"]["henryhub"]["p"], [["2026-01-01", 3.1]])
            self.assertEqual(d["series"]["ngstor"]["u"], "bcf")
            self.assertEqual(energy.build(NOW + timedelta(hours=1), path=path, fetch=eia_fetch([])), 0)


class Wiring(unittest.TestCase):
    def test_bot_runs_the_new_builders_and_publishes_their_files(self):
        import news_bot
        for f in ("docs/bigmac.json", "docs/reserves.json", "docs/energy.json"):
            self.assertIn(f, news_bot.DATA_PATHS)
        with open(os.path.join(os.path.dirname(HERE), "news_bot.py"), encoding="utf-8") as f:
            src = f.read()
        for mod in ("bigmac", "reserves", "energy"):
            self.assertIn(f'("{mod}", ', src)


def tick(x, i):
    return {"nasdaq": "Q", "nyse": "Y", "amex": "A"}[x] + "".join("ABCDEFGHIJKLMNOPQRSTUVWXYZ"[(i // 26 ** k) % 26] for k in (2, 1, 0))


def nasdaq_payload(x, n, table=False):
    rows = [{"symbol": tick(x, i) if i else ("BRK/B" if x == "nyse" else "ABR^D"), "name": f"Company {x} {i} Common Stock",
             "lastsale": f"${10 + i}.25", "netchange": "0.5", "pctchange": f"{(i % 7) - 3}.5%", "volume": str(1000 * i),
             "marketCap": f"{(n - i) * 1000000:,}" if i % 50 else "", "country": "United States", "ipoyear": "", "industry": "Software",
             "sector": "Technology" if i % 2 else "", "url": "/x"} for i in range(n)]
    rows.append({"symbol": "NOPX", "name": "No price", "lastsale": "NA"})
    return {"data": {"table": {"rows": rows}} if table else {"rows": rows}, "status": {"rCode": 200}}


def spark_payload(url):
    syms = urllib.parse.unquote(url.split("symbols=")[1].split("&")[0]).split(",")
    res = []
    for s in syms:
        if s.startswith("BAD"):
            continue
        res.append({"symbol": s, "response": [{"meta": {"symbol": s, "regularMarketPrice": 105.0, "chartPreviousClose": 99.0, "currency": "EUR",
                                                         "longName": "Name of " + s},
                                                "timestamp": [1, 2, 3, 4, 5], "indicators": {"quote": [{"close": [100.0, 101.0, None, 102.0, 105.0]}]}}]})
    return {"spark": {"result": res, "error": None}}


class Markets(unittest.TestCase):
    def test_all_us_stocks_from_nasdaq(self):
        import universe
        calls = []

        def fetch(url, headers=None, **k):
            calls.append((url, headers))
            x = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["exchange"][0]
            return nasdaq_payload(x, 600, table=(x == "amex"))
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "us.json")
            n = universe.build_us(NOW, path, fetch)
            self.assertEqual(n, 3 * 599 + 1)
            d = json.load(open(path, encoding="utf-8"))
            by = {r[0]: r for r in d["rows"]}
            self.assertIn("BRK.B", by)
            self.assertNotIn("ABR^D", by)
            self.assertNotIn("NOPX", by)
            r = by[tick("nasdaq", 10)]
            self.assertEqual((r[1], r[2], r[3], r[6], r[8]), ("Company nasdaq 10", 20.25, 0.5, None, "NASDAQ"))
            self.assertEqual(d["rows"][0][4], max(x[4] or 0 for x in d["rows"]))
            self.assertTrue(all(h and h.get("Referer") for _, h in calls))
            self.assertEqual(universe.build_us(NOW + timedelta(minutes=5), path, fetch), 0)
            self.assertEqual(universe.build_us(NOW + timedelta(hours=1), path, lambda u, **k: {"data": {"rows": []}}), 0)
            self.assertEqual(len(json.load(open(path, encoding="utf-8"))["rows"]), 3 * 599 + 1)

    def test_all_us_stocks_repriced_from_yahoo_when_nasdaq_hangs(self):
        import universe
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "us.json")
            universe.build_us(NOW, path, lambda url, headers=None, **k: nasdaq_payload(
                urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["exchange"][0], 600))
            before = {r[0]: r for r in json.load(open(path, encoding="utf-8"))["rows"]}
            calls = []

            def fetch(url, headers=None, **k):
                calls.append(url)
                if "nasdaq.com" in url:
                    raise TimeoutError("The read operation timed out")
                return spark_payload(url)
            fri = datetime(2026, 12, 18, 16, tzinfo=timezone.utc)
            n = universe.build_us(fri, path, fetch)
            d = json.load(open(path, encoding="utf-8"))
            self.assertEqual(n, len(before))
            self.assertEqual((d["source"], d["updated"], d["tried"]), ("Nasdaq · Yahoo Finance", fri.isoformat(), fri.isoformat()))
            s = tick("nasdaq", 10)
            r = {x[0]: x for x in d["rows"]}[s]
            self.assertEqual(r[2:4], [105.0, 2.94])
            self.assertEqual(r[4], round(before[s][4] * 105.0 / before[s][2]))
            self.assertIsNone(r[5], "no volume from this source")
            self.assertEqual(r[6:], before[s][6:])
            self.assertEqual(sum(1 for u in calls if "nasdaq.com" in u), 3)
            calls.clear()
            self.assertEqual(universe.build_us(fri + timedelta(minutes=40), path, fetch), 0)
            self.assertEqual(calls, [], "Nasdaq is tried again only after an hour")
            sat = datetime(2026, 12, 19, 12, tzinfo=timezone.utc)
            self.assertEqual(universe.build_us(sat, path, fetch), len(before), "one more pass after Friday's close")
            calls.clear()
            self.assertEqual(universe.build_us(sat + timedelta(hours=2), path, fetch), 0)
            self.assertFalse([u for u in calls if "yahoo" in u], "nothing to reprice on a weekend")
            self.assertEqual(json.load(open(path, encoding="utf-8"))["updated"], sat.isoformat())
            ok = universe.build_us(sat + timedelta(hours=4), path, lambda url, headers=None, **k: nasdaq_payload(
                urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["exchange"][0], 600))
            d = json.load(open(path, encoding="utf-8"))
            self.assertEqual((ok, d["source"], "tried" in d), (len(before), "Nasdaq", False))

    def test_nyse_list_from_sec_priced_by_yahoo(self):
        import universe
        sec = {"fields": ["cik", "name", "ticker", "exchange"], "data": [
            [19617, "JPMORGAN CHASE & CO", "JPM", "NYSE"], [1067983, "BERKSHIRE HATHAWAY INC", "BRK-B", "NYSE"],
            [19617, "JPMORGAN CHASE & CO", "JPM-PC", "NYSE"], [320193, "Apple Inc.", "AAPL", "Nasdaq"], [1, "Spac", "SPCU", "NYSE"],
            [2, "Odd", "XYZ", "OTC"]]}
        names = universe.sec_listed(sec)
        self.assertEqual(names, {"JPM": "JPMORGAN CHASE & CO", "BRK.B": "BERKSHIRE HATHAWAY INC", "SPCU": "Spac"})
        asked = []

        def get(part):
            asked.append(part)
            return {"quoteResponse": {"result": [
                {"symbol": "JPM", "quoteType": "EQUITY", "regularMarketPrice": 301.5, "regularMarketChangePercent": 1.234, "marketCap": 8.3e11,
                 "regularMarketVolume": 9.1e6, "longName": "JPMorgan Chase & Co."},
                {"symbol": "BRK-B", "quoteType": "EQUITY", "regularMarketPrice": 512.0, "regularMarketChangePercent": -0.5, "marketCap": 1.1e12,
                 "regularMarketVolume": 3e6, "longName": "Berkshire Hathaway Inc."},
                {"symbol": "SPCU", "quoteType": "EQUITY", "regularMarketPrice": 10.0, "longName": "Some Acquisition Corp Units"}]}}
        q = universe.yahoo_quotes(sorted(names), get, size=2)
        self.assertEqual(asked, ["BRK-B,JPM", "SPCU"])
        rows = universe.quote_rows(q, names)
        self.assertEqual([r[0] for r in rows], ["BRK.B", "JPM"], "units are not shares")
        self.assertEqual(rows[1], ["JPM", "JPMorgan Chase & Co.", 301.5, 1.23, 830000000000, 9100000.0, None, None, "NYSE", None])

    def test_missing_nyse_is_filled_and_a_partial_nasdaq_answer_keeps_the_rest(self):
        import universe
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "us.json")
            universe.build_us(NOW, path, lambda url, headers=None, **k: nasdaq_payload(
                urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["exchange"][0], 600))
            d = json.load(open(path, encoding="utf-8"))
            d["rows"] = [r for r in d["rows"] if r[8] == "NASDAQ"]
            with open(path, "w", encoding="utf-8") as f:
                json.dump(d, f)
            nasdaq_only = len(d["rows"])

            def down(url, headers=None, **k):
                if "nasdaq.com" in url:
                    raise TimeoutError("The read operation timed out")
                return spark_payload(url)
            nyse = [["JPM", "JPMorgan Chase & Co.", 301.5, 1.23, 9e14, 9.1e6, None, None, "NYSE", None]]
            fri = datetime(2026, 12, 18, 16, tzinfo=timezone.utc)
            n = universe.build_us(fri, path, down, nyse=lambda now: nyse)
            d = json.load(open(path, encoding="utf-8"))
            self.assertEqual(n, nasdaq_only + 1)
            self.assertEqual(d["rows"][0], nyse[0], "largest first")
            self.assertEqual(d["source"], "Nasdaq · SEC · Yahoo Finance")
            called = []
            later = fri + timedelta(hours=2)

            def partial(url, headers=None, **k):
                x = urllib.parse.parse_qs(urllib.parse.urlparse(url).query).get("exchange", [None])[0]
                if x == "nasdaq":
                    return nasdaq_payload("nasdaq", 600)
                if x:
                    raise TimeoutError("timed out")
                called.append(url)
                return spark_payload(url)
            n = universe.build_us(later, path, partial, nyse=lambda now: self.fail("NYSE rows are already there"))
            d = json.load(open(path, encoding="utf-8"))
            by = {r[0]: r for r in d["rows"]}
            self.assertEqual(by["JPM"][2], 105.0, "kept and repriced")
            self.assertEqual(by[tick("nasdaq", 10)][2], 20.25, "fresh from Nasdaq")
            self.assertEqual(d["source"], "Nasdaq · Yahoo Finance")
            self.assertTrue(called and all("JPM" in u for u in called), "only the rows Nasdaq did not give are repriced")

    def test_only_shares_in_the_us_list(self):
        import universe
        rows = [("AAPL", "Apple Inc. Common Stock"), ("GOOG", "Alphabet Inc. Class C Capital Stock"), ("TSM", "Taiwan Semiconductor Manufacturing Company Ltd. "
                 "American Depositary Shares each representing five ordinary shares"), ("MPLX", "MPLX LP Common Units Representing Limited Partner Interests"),
                ("EVRLW", "Everli Global Holdings Inc.  Warrant"), ("AFJKR", "Aimei Health Technology Co. Ltd Right"), ("BACCR", "Blue Acquisition Corp. Right "), ("BSAAU", "BEST SPAC I Acquisition Corp. Unit  "), ("GTENU", "Gores Holdings X Inc. Units"),
                ("GOOGM", "Alphabet Inc. Depositary Shares representing a 1/20th Interest in a Share of Series A Mandatory Convertible Preferred Stock"),
                ("TBB", "AT&T Inc. 5.350% Global Notes due 2066"), ("CCZ", "Comcast Holdings ZONES"), ("SOMN", "Southern Company (The) 2025 Series A Corporate Units"),
                ("HBANL", "Huntington Bancshares Incorporated Depositary Shares Each Representing a 1/40th Interest in a Share of 6.875% Series J")]
        got = universe.parse_nasdaq({"nyse": {"data": {"rows": [{"symbol": s, "name": n, "lastsale": "$10", "pctchange": "1%", "marketCap": "1000"} for s, n in rows]}}})
        self.assertEqual([(r[0], r[1]) for r in got], [("AAPL", "Apple Inc."), ("GOOG", "Alphabet Inc. Class C"),
                                                      ("TSM", "Taiwan Semiconductor Manufacturing Company Ltd."), ("MPLX", "MPLX LP")])

    def test_five_day_lines_for_us_and_world(self):
        import universe
        with tempfile.TemporaryDirectory() as tmp:
            us = os.path.join(tmp, "us.json")
            universe._dump(us, {"updated": NOW.isoformat(), "rows": [[f"S{i}", "x", 1] for i in range(150)] + [["BRK.B", "x", 1], ["BAD1", "x", 1]]})
            seen = []
            n = universe.build_us_spark(NOW, os.path.join(tmp, "sp.json"), us, lambda u, **k: seen.append(u) or spark_payload(u))
            self.assertEqual(n, 151)
            d = json.load(open(os.path.join(tmp, "sp.json"), encoding="utf-8"))["d"]
            self.assertEqual(d["BRK.B"], [100.0, 101.0, 102.0, 105.0])
            self.assertTrue(any("BRK-B" in u for u in seen))
            w = os.path.join(tmp, "w.json")
            n = universe.build_world(NOW, w, lambda u, **k: spark_payload(u))
            self.assertEqual(n, len(universe.world_list()))
            d = json.load(open(w, encoding="utf-8"))
            sap = next(r for r in d["rows"] if r[0] == "SAP.DE")
            self.assertEqual(sap, ["SAP.DE", "Name of SAP.DE", 105.0, 2.94, "EUR", "DE", "DAX", [100.0, 101.0, 102.0, 105.0]])
            self.assertIn("600519.SS", [r[0] for r in d["rows"]])
            self.assertIn("0700.HK", [r[0] for r in d["rows"]])

    def test_daily_change_and_both_yahoo_formats(self):
        import universe
        day = 86400
        mon, tue, wed = 1764835200 + 3600, 1764835200 + day + 3600, 1764835200 + 2 * day + 3600
        res = lambda t, px, closes, ts: {"spark": {"result": [{"symbol": "7203.T", "response": [{"meta": {
            "regularMarketPrice": px, "regularMarketTime": t, "gmtoffset": 32400, "currency": "JPY"},
            "timestamp": ts, "indicators": {"quote": [{"close": closes}]}}]}]}}
        g = universe.parse_spark5(res(wed + 3000, 2800.0, [2700.0, 2750.0], [mon, tue]))["7203.T"]
        self.assertEqual((g["px"], g["prev"], g["cl"]), (2800.0, 2750.0, [2700.0, 2750.0, 2800.0]))
        g = universe.parse_spark5(res(tue + 3000, 2790.0, [2700.0, 2750.0], [mon, tue]))["7203.T"]
        self.assertEqual((g["px"], g["prev"], g["cl"]), (2790.0, 2700.0, [2700.0, 2750.0]))
        g = universe.parse_spark5({"SAP.DE": {"symbol": "SAP.DE", "timestamp": [mon, tue, wed], "close": [220.0, None, 231.0],
                                              "chartPreviousClose": 200.0}})["SAP.DE"]
        self.assertEqual((g["px"], g["prev"], g["cl"]), (231.0, 220.0, [220.0, 231.0]))
        with tempfile.TemporaryDirectory() as tmp:
            w = os.path.join(tmp, "w.json")
            universe._dump(w, {"updated": "2000-01-01T00:00:00+00:00", "rows": [["SAP.DE", "SAP SE", 1, 0, "EUR", "DE", "DAX", []]]})
            v8 = lambda u, **k: {} if "query1" in u else {s: {"timestamp": [mon, tue], "close": [10.0, 11.0]}
                                                         for s in urllib.parse.unquote(u.split("symbols=")[1].split("&")[0]).split(",")}
            self.assertEqual(universe.build_world(NOW, w, v8), len(universe.world_list()))
            rows = {r[0]: r for r in json.load(open(w, encoding="utf-8"))["rows"]}
            self.assertEqual(rows["SAP.DE"][:5], ["SAP.DE", "SAP SE", 11.0, 10.0, "EUR"])
            self.assertEqual(rows["SHEL.L"][4], "GBp")
            self.assertEqual(rows["7203.T"][1:5], ["7203.T", 11.0, 10.0, "JPY"])

    def test_top_250_coins(self):
        import universe
        arr = [{"id": f"coin-{i}", "symbol": f"c{i}", "name": f"Coin {i}", "current_price": 1.5 + i, "market_cap": 1e9 - i, "total_volume": 5e6,
                "market_cap_rank": i + 1, "price_change_percentage_1h_in_currency": 0.1234, "price_change_percentage_24h_in_currency": -2.345,
                "price_change_percentage_7d_in_currency": 10.0, "sparkline_in_7d": {"price": [1 + j / 100 for j in range(168)]}} for i in range(250)]
        arr.append({"id": "nopx", "symbol": "np", "current_price": None})
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "c.json")
            self.assertEqual(universe.build_crypto(NOW, path, lambda u, **k: arr), 250)
            d = json.load(open(path, encoding="utf-8"))
            r = d["rows"][3]
            self.assertEqual(r[:10], ["C3", "Coin 3", 4.5, 0.12, -2.35, 10.0, 1e9 - 3, 5e6, 4, "coin-3"])
            self.assertTrue(40 <= len(r[10]) <= 44 and r[10][-1] == 2.67)
            self.assertEqual(universe.build_crypto(NOW + timedelta(minutes=3), path, lambda u, **k: 1 / 0), 0)

    def test_bot_runs_the_markets_builder(self):
        import news_bot
        self.assertIn("docs/universe", news_bot.DATA_PATHS)
        with open(os.path.join(os.path.dirname(HERE), "news_bot.py"), encoding="utf-8") as f:
            self.assertIn('("universe", ', f.read())


if __name__ == "__main__":
    unittest.main()
