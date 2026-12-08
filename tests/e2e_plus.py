import json
import os
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import e2e_terminal as E  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

check = E.check
CODES = "OVME YAS FXCA BETA NRG NGAS IFMO WIRA FOMC WF WEIF GMM WCR WBG EQBT HS GF TK LAST SCAN".split()


def weekly(n, start, step, base):
    from datetime import date, timedelta
    d0 = date.fromisoformat(start)
    return [[(d0 - timedelta(days=7 * i)).isoformat(), base + step * i] for i in range(n)]


def daily(n, start, base):
    from datetime import date, timedelta
    d0 = date.fromisoformat(start)
    return [[(d0 - timedelta(days=i)).isoformat(), round(base + (i % 9) * 0.3, 2)] for i in range(n)]


ENERGY = {"updated": "2026-12-05T10:00:00+00:00", "source": "EIA", "series": {
    "crude": {"g": "stocks", "u": "kb", "f": "w", "p": weekly(120, "2026-11-27", 900, 427000)},
    "spr": {"g": "stocks", "u": "kb", "f": "w", "p": weekly(120, "2026-11-27", -200, 412000)},
    "gasoline": {"g": "stocks", "u": "kb", "f": "w", "p": weekly(120, "2026-11-27", 300, 209000)},
    "distillate": {"g": "stocks", "u": "kb", "f": "w", "p": weekly(120, "2026-11-27", 100, 114000)},
    "output": {"g": "supply", "u": "kbd", "f": "w", "p": weekly(120, "2026-11-27", -5, 13600)},
    "refinery": {"g": "supply", "u": "pct", "f": "w", "p": weekly(120, "2026-11-27", 0.1, 91.2)},
    "ngstor": {"g": "gas", "u": "bcf", "f": "w", "p": weekly(120, "2026-11-27", 40, 3920)},
    "wti": {"g": "prices", "u": "usd_bbl", "f": "d", "p": daily(90, "2026-12-01", 61.2)},
    "brent": {"g": "prices", "u": "usd_bbl", "f": "d", "p": daily(90, "2026-12-01", 64.9)},
    "henryhub": {"g": "prices", "u": "usd_mmbtu", "f": "d", "p": daily(90, "2026-12-01", 4.31)}}}
RESERVES = {"updated": "2026-12-05T10:00:00+00:00", "source": "World Bank (IMF International Financial Statistics)", "world": 15000.0, "rows": [
    {"c": "CHN", "c2": "CN", "n": "China", "reg": "East Asia & Pacific", "y": "2025", "tot": 3500.0, "gold": 200.0, "mo": 13.4},
    {"c": "JPN", "c2": "JP", "n": "Japan", "reg": "East Asia & Pacific", "y": "2025", "tot": 1300.0, "gold": 90.0, "mo": 14.1},
    {"c": "CHE", "c2": "CH", "n": "Switzerland", "reg": "Europe & Central Asia", "y": "2025", "tot": 950.0, "gold": 90.0, "mo": 30.2},
    {"c": "RUS", "c2": "RU", "n": "Russian Federation", "reg": "Europe & Central Asia", "y": "2025", "tot": 600.0, "gold": 230.0, "mo": 19.0},
    {"c": "USA", "c2": "US", "n": "United States", "reg": "North America", "y": "2024", "tot": 900.0, "gold": 660.0, "mo": 2.6}]}
BIGMAC = {"updated": "2026-12-05T10:00:00+00:00", "source": "The Economist, Big Mac index", "date": "2026-07-01", "prev": "2026-01-01", "rows": [
    {"c": "CHE", "n": "Switzerland", "cur": "CHF", "lp": 7.1, "ex": 0.8, "usd": 8.88, "raw": 41.0, "adj": 20.0, "praw": 37.0},
    {"c": "USA", "n": "United States", "cur": "USD", "lp": 6.3, "ex": 1.0, "usd": 6.3, "raw": 0.0, "adj": 0.0, "praw": 0.0},
    {"c": "EUZ", "n": "Euro area", "cur": "EUR", "lp": 5.8, "ex": 0.86, "usd": 6.74, "raw": 7.0, "adj": 15.0, "praw": 5.0},
    {"c": "RUS", "n": "Russia", "cur": "RUB", "lp": 250.0, "ex": 80.0, "usd": 3.13, "raw": -50.3, "adj": None, "praw": -55.0}]}
SECTORS = ["Technology", "Health Care", "Finance", "Energy", "Industrials"]
US_ROWS = [["ZETA" if i == 7 else "DOW" if i == 8 else "T" + "".join("ABCDEFGHIJKLMNOPQRSTUVWXYZ"[(i // 26 ** k) % 26] for k in (2, 1, 0)),
            "Zeta Global Holdings" if i == 7 else "Dow Inc." if i == 8 else f"Test Company {i}", 10.0 + i, round(((i * 37) % 41 - 20) / 4, 2),
            (400 - i) * 1e9 if i < 60 else (400 - i) * 1e7, 1000 * ((i * 13) % 97), SECTORS[i % 5], "Software", "NYSE" if i == 8 else ["NASDAQ", "NYSE", "AMEX"][i % 3],
            "United States"] for i in range(350)]
UNIVERSE = {
    "universe/us.json": {"updated": "2026-12-07T15:00:00+00:00", "source": "Nasdaq", "cols": ["s", "n", "px", "ch", "mc", "v", "sec", "ind", "x", "co"], "rows": US_ROWS},
    "universe/us_spark.json": {"updated": "2026-12-07T05:00:00+00:00", "d": {r[0]: [r[2] * 0.9, r[2] * 0.95, r[2]] for r in US_ROWS[:200]}},
    "universe/world.json": {"updated": "2026-12-07T15:00:00+00:00", "europe": ["DE", "FR", "GB"], "cols": ["s", "n", "px", "ch", "cur", "cc", "ix", "cl"],
                            "rows": [["SAP.DE", "SAP SE", 230.5, 1.2, "EUR", "DE", "DAX", [220, 225, 230.5]], ["MC.PA", "LVMH", 610.0, -0.8, "EUR", "FR", "CAC 40", [600, 615, 610]],
                                     ["SHEL.L", "Shell plc", 27.1, 0.3, "GBP", "GB", "FTSE 100", [26, 27, 27.1]], ["7203.T", "Toyota Motor Corporation", 2800, 2.1, "JPY", "JP", "Nikkei 225", [2700, 2750, 2800]],
                                     ["0700.HK", "Tencent Holdings Limited", 410.2, -1.5, "HKD", "HK", "Hang Seng", [420, 415, 410.2]]]},
    "universe/crypto.json": {"updated": "2026-12-07T15:00:00+00:00", "source": "CoinGecko", "cols": ["s", "n", "px", "c1h", "c24h", "c7d", "mc", "v", "rank", "id", "cl"],
                             "rows": [["BTC", "Bitcoin", 90000, 0.1, 1.5, 4.0, 1.8e12, 3e10, 1, "bitcoin", [85000, 88000, 90000]]] +
                                     [[f"C{i}X", f"Coin {i}", 1.0 + i / 10, -0.2, (i % 9) - 4.0, 2.0, 1e10 / (i + 1), 1e8, i + 1, f"coin-{i}", [1, 1.1, 1.2]] for i in range(1, 150)]},
}
PAGES = {"energy.json": ENERGY, "reserves.json": RESERVES, "bigmac.json": BIGMAC, **UNIVERSE}


def run():
    static, sport = E.start_static()
    proc, wport = E.start_fake_worker()
    api = f"http://127.0.0.1:{wport}"
    fx = {n: urllib.request.urlopen(f"{api}/__fx/{n}").read() for n in ("data.json", "stocks.json", "rates.json", "macro.json")}
    fx.update({k: json.dumps(v).encode() for k, v in PAGES.items()})
    from datetime import datetime, timedelta, timezone
    site = json.loads(fx["data.json"])
    soon = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()
    site["calendar"] = [{"title": "CPI m/m", "title_ru": "Инфляция (CPI), м/м", "country": "USD", "flag": "🇺🇸", "impact": "High", "ts": soon,
                         "forecast": "0.3%", "previous": "0.25%"}]
    fx["data.json"] = json.dumps(site).encode()
    base = f"http://127.0.0.1:{sport}/terminal/"
    errors = []

    def setup(ctx):
        def handle(route):
            u = urllib.parse.urlparse(route.request.url)
            if any(b in route.request.url for b in E.BLOCK):
                return route.abort()
            if u.netloc == f"127.0.0.1:{sport}":
                if u.path == "/config.json":
                    return route.fulfill(status=200, content_type="application/json", body=json.dumps({"api": api}))
                if u.path.lstrip("/") in fx:
                    return route.fulfill(status=200, content_type="application/json", body=fx[u.path.lstrip("/")])
            if u.netloc not in (f"127.0.0.1:{sport}", f"127.0.0.1:{wport}"):
                return route.abort()
            return route.continue_()
        ctx.route("**/*", handle)

    def watch(page):
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text and "ERR_FAILED" not in m.text else None)
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

    def cmd(page, text):
        page.fill("#cmd", text)
        page.press("#cmd", "Enter")

    def wait_text(page, sel, text, timeout=15000):
        page.wait_for_function("([s, t]) => { const e = document.querySelector(s); return e && e.textContent.includes(t) }", arg=[sel, text], timeout=timeout)

    def shot(page, name):
        if E.SHOTS:
            os.makedirs(E.SHOTS, exist_ok=True)
            page.screenshot(path=os.path.join(E.SHOTS, name + ".png"))

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        setup(ctx)
        page = ctx.new_page()
        watch(page)
        page.goto(base)
        page.wait_for_selector("#mkt table")

        # ---------------- the maths against textbook values ----------------
        m = page.evaluate("""() => {
          const P = window.PLUS, c = P.bs(100, 100, 1, 0.2, 0.05, 0, true), p = P.bs(100, 100, 1, 0.2, 0.05, 0, false);
          const iv = P.impliedVol(c.p, 100, 100, 1, 0.05, 0, true);
          const s = new Date(Date.UTC(2026, 0, 15)), mat = new Date(Date.UTC(2036, 0, 15)), b = P.bond(s, mat, 0.05, 2, 0.05);
          const y = P.bondYield(s, mat, 0.05, 2, 95), b2 = P.bond(s, mat, 0.05, 2, y);
          const mid = P.bond(new Date(Date.UTC(2026, 3, 15)), mat, 0.05, 2, 0.05);
          const r = P.regress([1, 2, 3, 4, 5], [2.1, 3.9, 6.1, 8, 9.9]);
          const t = [0, 1, 2, 3, 4].map(i => i * 86400), cl = [100, 110, 99, 120, 130];
          const bt = P.backtest(t, cl, [1, 1, 1, 1, 1], 0), bt2 = P.backtest(t, cl, [0, 1, 0, 1, 1], 0);
          const st = P.btStats(t, [1, 1.2, 0.9, 1.1], [0.2, -0.25, 0.2222], 252);
          return {c: c.p, p: p.p, d: c.d, parity: c.p - p.p - (100 - 100 * Math.exp(-0.05)), iv, clean: b.clean, mac: b.mac, mod: b.mod, ai: b.ai,
                  y, back: b2.clean, aiMid: mid.ai, beta: r.b, r2: r.r2, bh: bt.eq[4], strat: bt2.eq[4], trades: bt2.trades.length, mdd: st.mdd};
        }""")
        check("Black–Scholes call 10.4506 (S=K=100, T=1, σ=20%, r=5%)", abs(m["c"] - 10.4506) < 1e-3, m)
        check("Black–Scholes put 5.5735 and put–call parity", abs(m["p"] - 5.5735) < 1e-3 and abs(m["parity"]) < 1e-6, m)
        check("call delta 0.6368", abs(m["d"] - 0.6368) < 1e-3, m)
        check("implied volatility recovers 20%", abs(m["iv"] - 0.2) < 1e-6, m)
        check("a 5% bond at a 5% yield on a coupon date is at par", abs(m["clean"] - 100) < 1e-9 and m["ai"] == 0, m)
        check("10-year 5% semiannual: Macaulay 7.99, modified 7.79", abs(m["mac"] - 7.9894) < 2e-3 and abs(m["mod"] - 7.7946) < 2e-3, m)
        check("yield from price 95 prices back to 95", abs(m["back"] - 95) < 1e-6 and 0.055 < m["y"] < 0.06, m)
        check("accrued interest after 3 of 6 months is about 1.24", abs(m["aiMid"] - 2.5 * 90 / 181) < 1e-9, m)
        check("regression beta of a near line", abs(m["beta"] - 1.97) < 1e-9 and m["r2"] > 0.99, m)
        check("always long equals buy and hold", abs(m["bh"] - 1.3) < 1e-9, m)
        check("the strategy earns only while it holds", abs(m["strat"] - 0.9 * 130 / 120) < 1e-9 and m["trades"] == 2, m)
        check("max drawdown 25%", abs(m["mdd"] + 25) < 1e-9, m)

        # ---------------- the four panels ----------------
        cmd(page, "OVME AAPL")
        page.wait_for_selector("#calc-body .kv")
        wait_text(page, "#calc-body", "Delta")
        page.wait_for_function("() => document.querySelector('#calc-body input[name=S]').value !== '100'", timeout=15000)
        check("OVME AAPL: spot and volatility come from AAPL's history", page.eval_on_selector("#calc-body input[name=S]", "e => +e.value > 0"))
        ov = E.charts(page, "#calc-body")
        check("OVME: payoff, greeks and time-decay charts", len(ov) == 3 and len(ov[0]["series"]) >= 2 and all(c["ink"] > 300 for c in ov), ov)
        page.fill("#calc-body input[name=m]", "5")
        page.click("#calc-body button.solid")
        wait_text(page, "#calc-body", "Implied vol.")
        shot(page, "p1_ovme")

        cmd(page, "YAS")
        wait_text(page, "#calc-body", "Modified duration")
        check("YAS: cash flows listed", page.locator("#calc-body table tbody tr").count() >= 10)
        page.select_option("#calc-body select[name=mode]", "p")
        page.fill("#calc-body input[name=y]", "5")
        page.click("#calc-body button.solid")
        page.wait_for_function("() => document.querySelector('#calc-body input[name=px]').value !== '100'", timeout=5000)
        check("YAS: a higher yield gives a lower price", page.eval_on_selector("#calc-body input[name=px]", "e => +e.value < 100"))

        cmd(page, "FXCA 100 EUR USD")
        wait_text(page, "#calc-body", "100.00 EUR =")
        check("FXCA: the rest of the currencies are listed", page.locator("#calc-body table tbody tr").count() >= 5)
        shot(page, "p2_fxca")

        cmd(page, "AAPL BETA")
        wait_text(page, "#calc-body", "Adjusted beta")
        bt = E.charts(page, "#calc-body")
        check("BETA: scatter with a regression line", E.points(bt, "dots") > 20 and E.points(bt, "line") == 2, bt)

        cmd(page, "NRG")
        wait_text(page, "#nrg-body", "Refinery utilization")
        check("NRG: six weekly series and two charts", page.locator("#nrg-body table tbody tr").count() == 6 and len(E.charts(page, "#nrg-body")) == 2)
        check("NRG: crude in million barrels with the weekly change", "427.0" in page.inner_text("#nrg-body") and "0.9" in page.inner_text("#nrg-body table tbody tr:first-child td:nth-child(4)"))
        shot(page, "p3_nrg")
        cmd(page, "NGAS")
        wait_text(page, "#nrg-body", "Weekly change")
        ng = E.charts(page, "#nrg-body")
        check("NGAS: storage, weekly bars, Henry Hub", len(ng) == 3 and E.points(ng, "bar") > 10, ng)
        labels = [c for x in ng if x["cats"] for c in x["cats"]]
        check("NGAS: each week named once under the weekly bars", len(labels) == len(set(labels)) and len(labels) >= 3, labels)

        cmd(page, "IFMO")
        page.wait_for_selector("#nrg-body table")
        check("IFMO: central banks with real rates", page.locator("#nrg-body table tbody tr").count() >= 2, page.inner_text("#nrg-body")[:300])

        cmd(page, "WIRA")
        wait_text(page, "#nrg-body", "China")
        check("WIRA: countries ranked by reserves", page.inner_text("#nrg-body table tbody tr:first-child").find("China") >= 0)
        page.fill("#nrg-body .frm input", "swi")
        check("WIRA: the filter keeps one country", page.locator("#nrg-body table tbody tr").count() == 1)

        cmd(page, "FOMC")
        page.wait_for_selector("#p-gc #gc-code:has-text('WIRP')")
        check("FOMC opens the Fed path", True)

        cmd(page, "WF")
        wait_text(page, "#glob-body", "S&P 500 E-mini", 30000)
        check("WF: grouped futures", all(x in page.inner_text("#glob-body") for x in ("Gold", "Corn", "Bitcoin (CME)")))
        shot(page, "p4_wf")
        page.click("#glob-body .frm .chipbtn:has-text('Energy')")
        wait_text(page, "#glob-body", "Brent crude", 30000)
        check("WF: a group filter", "Gold" not in page.inner_text("#glob-body table"))
        cmd(page, "GMM")
        wait_text(page, "#glob-body", "Commodities", 30000)
        cmd(page, "WCR")
        wait_text(page, "#glob-body", "JPY", 30000)
        check("WCR: 26 currencies", page.locator("#glob-body table tbody tr").count() == 26)
        cmd(page, "WBG")
        wait_text(page, "#glob-body", "Switzerland")
        check("WBG: implied rate from the US price", "1.127" in page.inner_text("#glob-body"))

        cmd(page, "EQBT SPY")
        wait_text(page, "#lab-body", "Max drawdown", 20000)
        check("EQBT: strategy against buy and hold with a chart", len(E.charts(page, "#lab-body")) == 1)
        shot(page, "p5_eqbt")
        cmd(page, "HP SBER")
        wait_text(page, "#hp-sub", "moex")
        page.click("#hp-tabs button[data-t=COMP]")
        page.wait_for_timeout(300)
        check("COMP does not keep the subtitle of the last HP security", page.inner_text("#hp-sub").strip() == "", page.inner_text("#hp-sub"))
        cmd(page, "CL=F")
        page.wait_for_function("() => { const c = document.querySelector('#ownc canvas'); if (!c || !c.width) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i]) n++; return n > 3000 }", timeout=15000)
        check("built-in chart draws any security from the server's history (CL=F)", "CL=F" in page.inner_text("#chart-title"))
        cmd(page, "HS XOM CVX")
        wait_text(page, "#lab-body", "Z-score", 20000)
        cmd(page, "GF AAPL")
        page.wait_for_function("() => /Revenue|No financials|Couldn/.test(document.querySelector('#lab-body').textContent)", timeout=20000)
        cmd(page, "TK APPL")
        wait_text(page, "#lab-body", "APPLE INC")
        page.click("#lab-body table tbody tr:first-child td.actions button:has-text('DES')")
        page.wait_for_selector("#p-des")
        cmd(page, "LAST")
        wait_text(page, "#lab-body", "TK APPL")
        check("LAST: recent commands newest first", page.inner_text("#lab-body table tbody tr:first-child").find("TK APPL") >= 0)
        page.click("#cmd")
        page.keyboard.press("ArrowUp")
        check("↑ in the command line brings back the last command", page.input_value("#cmd") == "TK APPL", page.input_value("#cmd"))
        page.fill("#cmd", "")

        n_err = len(errors)
        for c in CODES:
            cmd(page, c)
            page.wait_for_timeout(300)
        page.wait_for_timeout(1500)
        check("every new code runs without a script error", len(errors) == n_err, errors[n_err:n_err + 5])
        check("every new code is a terminal command", page.evaluate("cs => cs.every(c => TERM.CMDS[c])", CODES + ["GRAB"]))

        cmd(page, "NRG DES")
        page.wait_for_function("() => /NRG/.test(document.querySelector('#des-title').textContent)", timeout=15000)
        check("NRG DES still opens the company NRG, not the energy panel", True)

        # ---------------- all markets ----------------
        cmd(page, "SCAN")
        page.wait_for_selector("#all-body table tbody tr")
        check("SCAN: 100 of 350 US stocks at first, largest first", page.locator("#all-body table tbody tr").count() == 100 and page.inner_text("#all-body table tbody tr:first-child td:first-child") == "TAAA")
        check("SCAN: breadth line", all(x in page.inner_text("#all-body .stat") for x in ("Total: 350", "Up", "Down", "Median")))
        vols = page.eval_on_selector_all("#all-body table tbody tr td:nth-child(7)", "es => es.map(e => e.textContent)")
        check("SCAN: volume in whole shares", not any("." in v for v in vols), vols[:10])
        shot(page, "s1_scan_us")
        page.click("#all-body button.btn:has-text('more')")
        check("SCAN: more rows on demand", page.locator("#all-body table tbody tr").count() == 200)
        check("SCAN: five-day lines", page.locator("#all-body svg.mk-sp path").count() >= 150)
        page.select_option("#all-body select >> nth=1", "Energy")
        page.wait_for_timeout(200)
        secs = set(page.eval_on_selector_all("#all-body table tbody tr td:nth-child(8)", "es => es.map(e => e.textContent)"))
        check("SCAN: sector filter", secs == {"Energy"}, secs)
        page.select_option("#all-body select >> nth=1", "")
        page.click("#all-body .chipbtn >> nth=0")
        page.wait_for_timeout(200)
        top = float(page.inner_text("#all-body table tbody tr:first-child td:nth-child(4)").replace("+", "").replace("%", "").replace("−", "-"))
        check("SCAN: gainers first", abs(top - max(r[3] for r in US_ROWS)) < 0.01, top)
        page.fill("#all-body form input", "zeta")
        page.wait_for_timeout(400)
        check("SCAN: search by company name", page.locator("#all-body table tbody tr").count() == 1 and "ZETA" in page.inner_text("#all-body table tbody tr"))
        page.click("#all-body table tbody tr")
        page.wait_for_function("() => /ZETA/.test(document.querySelector('#chart-title').textContent)", timeout=8000)
        cmd(page, "SCAN dow inc")
        page.wait_for_selector("#all-body table tbody tr")
        check("SCAN with words: opens the search", page.input_value("#all-body form input") == "dow inc" and page.locator("#all-body table tbody tr").count() == 1)
        page.click("#all-body table tbody tr:has-text('DOW')")
        page.wait_for_timeout(300)
        title = page.inner_text("#chart-title")
        check("SCAN: the stock DOW opens Dow Inc., not the Dow Jones index", "NYSE:DOW" in title and "JONES" not in title, title)
        cmd(page, "SCAN EU")
        page.wait_for_selector("#all-body table tbody tr")
        eu = page.inner_text("#all-body table tbody")
        check("SCAN EU: only European stocks", "SAP.DE" in eu and "MC.PA" in eu and "7203.T" not in eu, eu[:200])
        cmd(page, "SCAN ASIA")
        page.wait_for_selector("#all-body table tbody tr")
        asia = page.inner_text("#all-body table tbody")
        check("SCAN ASIA: Japan and Hong Kong", "7203.T" in asia and "0700.HK" in asia and "SAP.DE" not in asia)
        shot(page, "s2_scan_asia")
        check("SCAN ASIA: prices carry their currency", "JPY" in page.inner_text("#all-body table tbody tr:has-text('7203.T')"))
        page.select_option("#all-body select", "JP")
        page.wait_for_timeout(200)
        check("SCAN ASIA: country filter", page.locator("#all-body table tbody tr").count() == 1)
        page.click("#all-tabs button[data-t='EU']")
        page.wait_for_selector("#all-body table tbody tr")
        check("a country picked in Asia does not empty Europe", page.locator("#all-body table tbody tr").count() == 3)
        page.click("#all-tabs button[data-t='AS']")
        page.wait_for_selector("#all-body table tbody tr")
        page.click("#all-body table tbody tr:has-text('7203.T')")
        page.wait_for_function("() => { const c = document.querySelector('#ownc canvas'); if (!c || !c.width) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i]) n++; return n > 3000 }", timeout=15000)
        check("an Asian stock opens a chart from the server's history", "7203.T" in page.inner_text("#chart-title"))
        tv = page.evaluate("() => ['7203.T', '0700.HK', 'NOVO-B.CO', 'BT-A.L', 'SAP.DE', 'PEPE-USD', 'AAPL'].map(TERM.tvSym)")
        check("TradingView names for world stocks and coins", tv == ["TSE:7203", "HKEX:700", "OMXCOP:NOVO_B", "LSE:BT.A", "XETR:SAP", "BINANCE:PEPEUSDT", "AAPL"], tv)
        tv = page.evaluate("() => { window.BN_USDT = {BTC: 1, PEPE: 1}; const r = ['PEPE-USD', 'LEO-USD', 'NYSE:DOW'].map(TERM.tvSym); delete window.BN_USDT; return r }")
        check("a coin missing on Binance opens the built-in chart", tv == ["BINANCE:PEPEUSDT", "", "NYSE:DOW"], tv)
        cmd(page, "SCAN CRYPTO")
        page.wait_for_selector("#all-body table tbody tr")
        check("SCAN CRYPTO: the bot's file when CoinGecko is out of reach", page.locator("#all-body table tbody tr").count() == 100 and "Bitcoin" in page.inner_text("#all-body table tbody tr:first-child"))
        shot(page, "s3_scan_crypto")
        page.click("#all-body table tbody tr:has-text('C5X')")
        page.wait_for_function("() => /C5X/.test(document.querySelector('#chart-title').textContent)", timeout=8000)
        cmd(page, "TK zeta")
        wait_text(page, "#lab-body", "Zeta Global")
        check("TK finds any US stock by name", "ZETA" in page.inner_text("#lab-body table") and "NASDAQ:" not in page.inner_text("#lab-body table"))
        cmd(page, "TK dow")
        wait_text(page, "#lab-body", "Dow Inc.")
        page.click("#lab-body table tbody tr:first-child")
        page.wait_for_timeout(300)
        check("TK: DOW opens the stock", "NYSE:DOW" in page.inner_text("#chart-title"), page.inner_text("#chart-title"))

        caps = page.eval_on_selector_all("#mkt td.nm small, #mkt .sec small b", "es => es.map(e => e.textContent)")
        check("WEI: captions under names and in group headers are in place", all(x in caps for x in ("US", "Germany", "$", "$ per €", "$/bbl", "points · daily change", "rate · daily change")), caps)
        # ---------------- GRAB: a picture of the page, never a screen recording ----------------
        import io, base64
        from PIL import Image, ImageChops, ImageStat
        page.evaluate("() => { window.__rec = 0; if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = () => { window.__rec++; return Promise.reject(new Error('recording')) } }")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        real = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        with page.expect_download() as dl:
            cmd(page, "GRAB")
        got = Image.open(dl.value.path()).convert("RGB")
        diff = ImageStat.Stat(ImageChops.difference(real, got)).mean
        check("GRAB: a PNG of the screen without starting a screen recording", page.evaluate("window.__rec") == 0 and got.size == real.size
              and dl.value.suggested_filename.startswith("terminal-") and max(diff) < 12, (got.size, real.size, diff))
        tv = page.evaluate("""() => { const o = document.getElementById('ownc'), t = document.getElementById('tvc'); if (!o || !t) return null;
          o.style.display = 'none'; t.style.display = 'block';
          t.innerHTML = '<div style="position:absolute;inset:0"><iframe style="width:100%;height:100%;border:0" srcdoc="<body style=background:#123></body>"></iframe></div>';
          const r = t.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height] }""")
        if tv:
            page.wait_for_timeout(400)
            data = page.evaluate("() => PLUS.shot().then(b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b) }))")
            pic = Image.open(io.BytesIO(base64.b64decode(data.split(",")[1]))).convert("RGB")
            box = pic.crop((int(tv[0] - tv[2] / 3), int(tv[1] - tv[3] / 3), int(tv[0] + tv[2] / 3), int(tv[1] + tv[3] / 3)))
            cols = {c for _, c in box.getcolors(1 << 20)}
            check("GRAB: the TradingView frame becomes the built-in chart of the same symbol", (17, 34, 51) not in cols and any(c[1] > 150 and c[0] < 100 for c in cols), len(cols))
            page.evaluate("() => { document.getElementById('tvc').innerHTML = ''; document.getElementById('ownc').style.display = '' }")

        cmd(page, "HELP")
        help_t = page.inner_text("#help-t")
        help_all = page.inner_text("#ov-help")
        check("HELP: how-to lines in place, no setup notes or file paths", "press Enter" in help_all and "opens the chart" in help_all and "ИНСАЙДЕРЫ" in help_all
              and "aisstream" not in help_all and "through the bot server" not in help_all and "docs/" not in help_all, help_all[-300:])
        check("HELP lists the new functions", all(x in help_t for x in ("OVME AAPL", "FXCA 100 EUR RUB", "WIRA", "EQBT SPY", "GRAB", "SCAN CRYPTO")), help_t[-400:])
        page.keyboard.press("Escape")

        wait_text(page, "#eco", "0.25%")
        check("calendar in English keeps the decimal point", "0.3%" in page.inner_text("#eco"))

        # ---------------- other languages ----------------
        for lang, word in (("ru", "Модифицированная дюрация"), ("zh", "修正久期"), ("ar", "المدة المعدلة")):
            page.goto(base + "?lang=" + lang)
            page.wait_for_selector("#mkt table")
            cmd(page, "YAS")
            wait_text(page, "#calc-body", word)
            cmd(page, "WIRA")
            page.wait_for_selector("#nrg-body table tbody tr")
            first = page.inner_text("#nrg-body table tbody tr:first-child")
            check(f"{lang}: YAS and WIRA are translated", "China" not in first, first)
            cmd(page, "SCAN")
            page.wait_for_selector("#all-body table tbody tr")
            head = page.inner_text("#all-body thead") + page.inner_text("#p-all .ph")
            body = page.inner_text("#all-body tbody")
            check(f"{lang}: SCAN is translated, sectors too", "Ticker" not in head and "Market cap" not in head and "ALL MARKETS" not in head
                  and "Technology" not in body and "Health Care" not in body, head[:160])
            shot(page, "s4_scan_" + lang)
            if lang == "ru":
                eco = page.inner_text("#eco")
                check("ru: the calendar uses decimal commas", "0,3%" in eco and "0,25%" in eco and "Инфляция (CPI)" in eco, eco[:200])
        shot(page, "p6_ar")
        page.goto(base + "?lang=en")
        page.wait_for_selector("#mkt table")

        m = ctx.new_page()
        m.set_viewport_size({"width": 390, "height": 844})
        watch(m)
        m.goto(base)
        m.wait_for_selector("#mkt table")
        m.fill("#cmd", "WF")
        m.press("#cmd", "Enter")
        m.wait_for_selector("#glob-body table", timeout=30000)
        check("phone: WF alone on screen", m.evaluate("document.querySelector('#p-glob').classList.contains('show')"))
        ov = m.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check("phone: no horizontal page scroll", ov <= 0, ov)
        shot(m, "p7_mobile")
        m.fill("#cmd", "SCAN")
        m.press("#cmd", "Enter")
        m.wait_for_selector("#all-body table tbody tr")
        check("phone: SCAN alone on screen, no page scroll", m.evaluate("document.querySelector('#p-all').classList.contains('show')")
              and m.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0)
        shot(m, "s5_scan_phone")
        m.fill("#cmd", "GP S&P")
        m.press("#cmd", "Enter")
        m.wait_for_timeout(2500)
        inked = m.evaluate("() => { const c = document.querySelector('#ownc canvas'); if (!c || !c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i]) n++; return n }")
        check("phone: the built-in chart is drawn when the chart panel opens", inked > 20, inked)
        m.fill("#cmd", "DES")
        m.press("#cmd", "Enter")
        m.wait_for_selector("#des-body form input", timeout=5000)
        check("DES without a ticker asks for one", m.is_visible("#des-body form input"))
        browser.close()

    proc.kill()
    static.shutdown()
    check("no errors in the browser console", not errors, errors[:5])
    if E.FAILS:
        print(f"\nFAILED: {len(E.FAILS)} of {len(E.FAILS) + len(E.OKS)}")
        sys.exit(1)
    print(f"\nPLUS E2E PASSED ({len(E.OKS)} checks)")


if __name__ == "__main__":
    run()
