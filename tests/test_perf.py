import json
import os
import re
import sys
import tempfile
import unittest
import urllib.parse
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

import perf  # noqa: E402

NOW = datetime(2026, 12, 7, 15, 0, tzinfo=timezone.utc)
DAY = 86400


def series(sym, n, step_days, base):
    end = int(NOW.timestamp()) - 3600
    h = sum(ord(ch) for ch in sym) % 50
    t = [end - (n - 1 - i) * step_days * DAY for i in range(n)]
    c = [round(base + h + i * 0.1 + (i % 7) * 0.05, 4) for i in range(n)]
    return t, c


class FakeYahoo:
    def __init__(self, missing=(), empty=False):
        self.calls = []
        self.missing = set(missing)
        self.empty = empty

    def __call__(self, url):
        self.calls.append(url)
        u = urllib.parse.urlparse(url)
        q = urllib.parse.parse_qs(u.query)
        if "/spark" in u.path:
            if self.empty:
                return {"spark": {"result": [], "error": None}}
            syms = q["symbols"][0].split(",")
            weekly = q["interval"][0] == "1wk"
            res = []
            for s in syms:
                if s in self.missing:
                    continue
                t, c = series(s, 262 if weekly else 253, 7 if weekly else 1.44, 50 if weekly else 100)
                if s == "^VIX" and not weekly:
                    c[100] = None
                if s == "CNYRUB=X":
                    t, c = t[-1:], [12.5]
                res.append({"symbol": s, "response": [{"meta": {"symbol": s}, "timestamp": t, "indicators": {"quote": [{"close": c}]}}]})
            if u.path.startswith("/v7/"):
                return {"spark": {"result": res, "error": None}}
            return {r["symbol"]: {"timestamp": r["response"][0]["timestamp"], "close": r["response"][0]["indicators"]["quote"][0]["close"]} for r in res}
        if "/chart/" in u.path:
            s = urllib.parse.unquote(u.path.rsplit("/", 1)[-1])
            weekly = q["interval"][0] == "1wk"
            t, c = series(s, 262 if weekly else 253, 7 if weekly else 1.44, 70)
            if s == "CNYRUB=X":
                t, c = t[-1:], [12.5]
            return {"chart": {"result": [{"meta": {"longName": "Long " + s}, "timestamp": t, "indicators": {"quote": [{"close": c}]}}]}}
        if "iss.moex.com" in u.netloc:
            start = int(q["start"][0])
            weekly = q["interval"][0] == "7"
            n = 262 if weekly else 366
            rows = []
            for i in range(start, min(n, start + 500)):
                d = (NOW - timedelta(days=(n - 1 - i) * (7 if weekly else 1))).strftime("%Y-%m-%d 00:00:00")
                rows.append([2700 + i, 2700 + i, 2800 + i, 2600 + i, 0, 0, d, d])
            return {"candles": {"columns": ["open", "close", "high", "low", "value", "volume", "begin", "end"], "data": rows}}
        raise AssertionError("unexpected request " + url)


def js_list(path, start, end, rx):
    with open(os.path.join(ROOT, "docs", "terminal", path), encoding="utf-8") as f:
        src = f.read()
    part = src[src.index(start):src.index(end)]
    return re.findall(rx, part)


class Returns(unittest.TestCase):
    def setUp(self):
        perf._WEEKLY.clear()
        self.tmp = tempfile.mkdtemp()
        self.path = os.path.join(self.tmp, "perf.json")

    def load(self):
        with open(self.path, encoding="utf-8") as f:
            return json.load(f)

    def test_every_list_of_the_terminal_is_in_the_file(self):
        fut = js_list("plus.js", "var FUT = [", "var GROUPS", r"\['\w+', '([^']+)'")
        fxl = js_list("plus.js", "var FXL = [", "function fxData", r"'([A-Z]+=X)'")
        gmm = [s.strip().strip("'") for grp in js_list("plus.js", "var GMM = [", "function drawGmm", r"\['\w+', \[([^\]]+)\]") for s in grp.split(",")]
        funds = js_list("mon.js", "var FUNDS = [", "var FUND_NAME", r"\['([A-Z]+)', '(?:eq|sec|bond|cmd|alt)'")
        self.assertEqual((len(fut), len(fxl), len(gmm), len(funds)), (35, 26, 30, 38))
        have = {x["s"] for x in perf.items()}
        for s in fut + fxl + gmm + funds:
            self.assertIn(s, have)

    def test_builds_the_file_from_yahoo_and_moex(self):
        y = FakeYahoo(missing={"KZT=X", "^BSESN"})
        n = perf.build(NOW, path=self.path, fetch=y)
        d = self.load()
        self.assertEqual(n, len(perf.items()))
        self.assertEqual(len(d["rows"]), n)
        self.assertTrue(d["updated"].endswith("Z") and d["updated"].startswith("2026-12-07T15:00:00"))
        by = {r["s"]: r for r in d["rows"]}
        for s in ("ES=F", "BTC=F", "S&P", "Газ", "EUR/USD", "IMOEX", "KZT=X", "SENSEX", "IBIT", "USD/RUB"):
            r = by[s]
            self.assertTrue(r["px"] > 0, s)
            for k in ("1d", "1w", "1m", "3m", "ytd", "1y", "3y"):
                self.assertIsInstance(r["r"].get(k), float, (s, k, r["r"]))
        self.assertEqual((by["Газ"]["name"], by["Газ"]["name_ru"], by["Газ"]["key"]), ("Natural gas", "Газ", "Газ"))
        self.assertIsNone(by["ES=F"]["name"])
        self.assertEqual(by["KZT=X"]["name"], "Long KZT=X")
        self.assertEqual(by["SENSEX"]["name"], "Sensex")
        self.assertEqual(by["IMOEX"]["px"], 2700 + 365)
        self.assertEqual((by["CNY/RUB"]["px"], by["CNY/RUB"]["r"]), (12.5, {}), "one point: the price without returns, as the server gives it")
        spark = [u for u in y.calls if "/spark" in u]
        self.assertTrue(all("v7/finance/spark" in u for u in spark), "the second host only when the first gives nothing")
        self.assertTrue(all(len(urllib.parse.parse_qs(urllib.parse.urlparse(u).query)["symbols"][0].split(",")) <= 20 for u in spark))
        self.assertIn("%5EGSPC", "".join(spark))
        with open(self.path, encoding="utf-8") as f:
            self.assertIn('"s":"Газ"', f.read())

    def test_fresh_file_is_kept_and_weekly_series_are_reused(self):
        y = FakeYahoo()
        self.assertGreater(perf.build(NOW, path=self.path, fetch=y), 100)
        self.assertEqual(perf.build(NOW + timedelta(minutes=2), path=self.path, fetch=y), 0)
        y2 = FakeYahoo()
        self.assertGreater(perf.build(NOW + timedelta(minutes=5), path=self.path, fetch=y2), 100)
        self.assertFalse(any("/spark" in u and "interval=1wk" in u for u in y2.calls), "5-year series are kept for hours")
        self.assertTrue(any("interval=1d" in u for u in y2.calls))

    def test_no_answer_leaves_the_old_file(self):
        self.assertGreater(perf.build(NOW, path=self.path, fetch=FakeYahoo()), 100)
        before = self.load()
        self.assertEqual(perf.build(NOW + timedelta(hours=1), path=self.path, fetch=FakeYahoo(empty=True)), 0)
        self.assertEqual(self.load(), before)

        def broken(url):
            raise OSError("down")
        perf._WEEKLY.clear()
        self.assertEqual(perf.build(NOW + timedelta(hours=2), path=self.path, fetch=broken), 0)
        self.assertEqual(self.load(), before)

    def test_bad_points_are_skipped(self):
        perf.build(NOW, path=self.path, fetch=FakeYahoo())
        r = {x["s"]: x for x in self.load()["rows"]}["VIX"]
        self.assertTrue(r["px"] > 0 and r["r"]["1d"] is not None)


class Wiring(unittest.TestCase):
    def test_the_bot_builds_and_publishes_the_file(self):
        import news_bot
        self.assertIn("docs/perf.json", news_bot.DATA_PATHS)
        with open(os.path.join(ROOT, "news_bot.py"), encoding="utf-8") as f:
            self.assertIn('("perf", ', f.read())
        with open(os.path.join(ROOT, ".gitignore"), encoding="utf-8") as f:
            self.assertIn("/docs/perf.json", f.read().split())


if __name__ == "__main__":
    unittest.main()
