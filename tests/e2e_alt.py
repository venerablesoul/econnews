import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import e2e_terminal as E  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

check = E.check
AFX = os.path.join(HERE, "fixtures", "alt", "pages")
TABS = ["GOVC", "PRED", "COT", "SHRT", "ATTN", "TSA", "BIZJ"]
STAMP = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
RAW = re.compile(r"\b(ad|gm|rp|lg|m|pp|w)_[a-z0-9_]{2,}\b|undefined|NaN|\[object")


def fixture(name):
    with open(os.path.join(AFX, name), encoding="utf-8") as f:
        d = json.load(f)
    if isinstance(d, dict) and "updated" in d:
        d["updated"] = STAMP
    return json.dumps(d, ensure_ascii=False).encode()


def raw_lines(text):
    return [line for line in text.split("\n") if RAW.search(line)][:4]


def run():
    static, sport = E.start_static()
    proc, wport = E.start_fake_worker()
    api = f"http://127.0.0.1:{wport}"
    fx = {n: urllib.request.urlopen(f"{api}/__fx/{n}").read() for n in ("data.json", "stocks.json")}
    for n in os.listdir(AFX):
        fx[n] = fixture(n)
    base = f"http://127.0.0.1:{sport}/terminal/"
    errors, asked = [], []

    def setup(ctx):
        def handle(route):
            u = urllib.parse.urlparse(route.request.url)
            name = u.path.lstrip("/")
            if any(b in route.request.url for b in E.BLOCK):
                return route.abort()
            if u.netloc == f"127.0.0.1:{sport}":
                if u.path == "/config.json":
                    return route.fulfill(status=200, content_type="application/json", body=json.dumps({"api": api}))
                if name in fx:
                    asked.append(name)
                    return route.fulfill(status=200, content_type="application/json", body=fx[name])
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

    def shot(page, name):
        if E.SHOTS:
            os.makedirs(E.SHOTS, exist_ok=True)
            page.screenshot(path=os.path.join(E.SHOTS, name + ".png"))

    def open_alt(page, code, sel="table tbody tr"):
        t0 = time.time()
        cmd(page, code)
        page.wait_for_function(f"() => document.querySelector('#alt-code').textContent === '{code.split()[0]}'", timeout=10000)
        page.wait_for_selector(f"#alt-body {sel}", timeout=20000)
        page.wait_for_timeout(120)
        return time.time() - t0

    def body(page, key="alt"):
        return page.inner_text(f"#{key}-body")

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        setup(ctx)
        page = ctx.new_page()
        watch(page)
        page.goto(base + "?lang=en")
        page.wait_for_selector("#mkt table")

        # ---------------- every tab opens with its data ----------------
        times = {}
        for code in TABS:
            times[code] = open_alt(page, code)
            txt = body(page)
            check(f"{code}: opens in the alternative data panel", page.inner_text("#alt-code") == code and len(txt) > 200 and page.is_visible("#p-alt"), txt[:150])
            check(f"{code}: no raw keys or broken numbers", not raw_lines(txt + page.inner_text("#alt-sub")), raw_lines(txt))
            check(f"{code}: the tab is highlighted", page.inner_text("#alt-tabs button.on").startswith(code), page.inner_text("#alt-tabs button.on"))
            shot(page, "alt_" + code.lower())
        print("  open times, s:", {k: round(v, 2) for k, v in times.items()})
        check("every tab opens within 1.5 s", max(times.values()) < 1.5, times)

        # ---------------- GOVC ----------------
        open_alt(page, "GOVC")
        t = body(page)
        check("GOVC: totals, the CSI Aviation award and agencies", "Obligated" in t and "CSI AVIATION, INC." in t and "Department of Homeland Security" in t, t[:400])
        ch = E.charts(page, "#alt-body")
        check("GOVC: daily bars and the cumulative line are drawn", len(ch) == 1 and len(ch[0]["series"]) == 2 and ch[0]["ink"] > 300, ch)
        page.click("#alt-body .chipbtn:has-text('45D')")
        page.wait_for_timeout(300)
        n45 = page.locator("#alt-body table").nth(1).locator("tbody tr").count()
        page.click("#alt-body .chipbtn:has-text('Listed companies')")
        page.wait_for_timeout(300)
        t = body(page)
        rec = page.evaluate("() => [...document.querySelectorAll('#alt-body table')[1].querySelectorAll('tbody tr')].map(r => r.cells[0].textContent)")
        check("GOVC: listed companies only have tickers", rec and all(x.strip() for x in rec) and "BECHTEL" not in t, rec[:6])
        page.click("#alt-body .chipbtn:has-text('All')")
        page.wait_for_timeout(300)
        page.fill("#alt-body [data-k=alt-q]", "lockheed")
        page.wait_for_timeout(700)
        names = page.evaluate("() => [...document.querySelectorAll('#alt-body table')[1].querySelectorAll('tbody tr')].map(r => r.cells[1].textContent)")
        check("GOVC: the search narrows to one company", names == ["LOCKHEED MARTIN CORPORATION"], names)
        page.fill("#alt-body [data-k=alt-q]", "")
        page.wait_for_timeout(600)
        check("GOVC: clearing the search brings everyone back", page.locator("#alt-body table").nth(1).locator("tbody tr").count() == n45)
        link = page.get_attribute("#alt-body a.ext", "href")
        check("GOVC: award links go to USAspending", link and link.startswith("https://www.usaspending.gov/award/CONT_AWD_"), link)
        cmd(page, "GOVC LMT")
        page.wait_for_timeout(600)
        names = page.evaluate("() => [...document.querySelectorAll('#alt-body table')[1].querySelectorAll('tbody tr')].map(r => r.cells[1].textContent)")
        check("GOVC LMT: Lockheed and Sikorsky by ticker", sorted(names) == ["LOCKHEED MARTIN CORPORATION", "SIKORSKY AIRCRAFT CORPORATION"], names)
        page.fill("#alt-body [data-k=alt-q]", "")
        page.wait_for_timeout(600)

        # ---------------- PRED ----------------
        open_alt(page, "PRED")
        t = body(page)
        check("PRED: Kalshi and Polymarket events with outcomes", "Fed decision in Jan 2027?" in t and "Fed decision in January?" in t and "Hold" in t and "No change" in t, t[:400])
        check("PRED: 24h change in points", "+4.0 pp" in t and "−3.0 pp" in t, t[:600])
        page.click("#alt-body .chipbtn:has-text('Polymarket')")
        page.wait_for_timeout(300)
        t = body(page)
        check("PRED: the source filter", "Kalshi" not in t.replace("Kalshi", "", 1) and "Fed decision in Jan 2027?" not in t, t[:300])
        page.click("#alt-body .chipbtn:has-text('All') >> nth=1")
        page.wait_for_timeout(300)

        # ---------------- COT ----------------
        cmd(page, "COT GC")
        page.wait_for_timeout(500)
        t = body(page)
        check("COT GC: gold with managed money and 3-year lines", "Gold" in page.inner_text("#alt-body .stat") and "Managed money, net" in t, t[:300])
        rows = page.locator("#alt-body table tbody tr.row").count()
        check("COT: all 42 markets in the table", rows == 42, rows)
        cot = E.charts(page, "#alt-body")
        check("COT: positions and open interest are drawn", cot and len(cot[0]["series"]) == 3 and cot[0]["ink"] > 300, cot)
        page.click("#alt-body tr.row:has-text('Euro')")
        page.wait_for_timeout(300)
        check("COT: a click on a row opens that market", "Euro" in page.inner_text("#alt-body .stat") and "Leveraged funds, net" in body(page))

        # ---------------- SHRT ----------------
        cmd(page, "SHRT AAPL")
        page.wait_for_timeout(500)
        s = page.inner_text("#alt-body .stat")
        check("SHRT AAPL: Apple's short share and its 20-day average", "AAPL" in s and "20-day average" in s and "%" in s, s)
        for chip in ("Most traded", "Highest share", "Biggest rise"):
            page.click(f"#alt-body .chipbtn:has-text('{chip}')")
            page.wait_for_timeout(250)
            check(f"SHRT: the '{chip}' view has rows", page.locator("#alt-body table tbody tr").count() > 3)
        page.click("#alt-body .chipbtn:has-text('Watchlist')")
        page.wait_for_timeout(250)

        # ---------------- ATTN, TSA, BIZJ ----------------
        open_alt(page, "ATTN")
        check("ATTN: 32 topics, the hottest first", page.locator("#alt-body table tbody tr").count() == 32, page.locator("#alt-body table tbody tr").count())
        first = page.inner_text("#alt-body table tbody tr >> nth=0")
        check("ATTN: a spike in the fixture is at the top", any(w in first for w in ("Recession", "Layoff", "Tariff", "Bank run")), first)
        open_alt(page, "TSA")
        t = body(page)
        check("TSA: latest day, vs last year, 7-day and since 1 January", "17 Dec 2026" in t and "Same weekday last year" in t and "Since January 1" in t, t[:300])
        check("TSA: the last two weeks in a table", page.locator("#alt-body table tbody tr").count() == 14)
        tc = E.charts(page, "#alt-body")
        check("TSA: this year against last year, by day and by month", len(tc) == 2 and len(tc[0]["series"]) == 2 and all(c["ink"] > 300 for c in tc), tc)
        open_alt(page, "BIZJ")
        t = body(page)
        check("BIZJ: 16 airfields and the total", page.locator("#alt-body table tbody tr").count() == 17 and "Teterboro" in t and "Le Bourget" in t, t[:300])
        check("BIZJ: no registrations or callsigns", not re.search(r"\bN\d{2,5}[A-Z]{0,2}\b|\bEJA\d", t))
        page.click("#alt-body tr.row:has-text('Teterboro')")
        page.wait_for_timeout(300)
        check("BIZJ: one airfield's history", "Teterboro (KTEB)" in body(page))
        page.click("#alt-body button:has-text('On the map')")
        page.wait_for_timeout(800)
        on = page.evaluate("() => !!(window.MAPS && window.MAPS.M.on.MAP.jets)")
        check("BIZJ: the map button turns on the business jets layer", on and page.is_visible("#p-map") and "jets.json" in asked, (on, asked[-5:]))
        shot(page, "alt_map_jets")

        # ---------------- GRDM ----------------
        cmd(page, "GRDM")
        page.wait_for_selector("#nrg-body table tbody tr", timeout=15000)
        page.wait_for_timeout(200)
        t = page.inner_text("#nrg-body")
        check("GRDM: demand now, forecast, a week and a year ago", page.inner_text("#nrg-code") == "GRDM" and "Demand now" in t and "Day-ahead forecast" in t and "A year ago" in t and " GW" in t, t[:300])
        g = E.charts(page, "#nrg-body")
        check("GRDM: hourly demand and the generation mix are drawn", len(g) == 2 and len(g[0]["series"]) == 3 and len(g[1]["series"]) >= 6 and all(c["ink"] > 300 for c in g), g)
        check("GRDM: 13 regions", page.locator("#nrg-body table").nth(1).locator("tbody tr").count() == 13)
        check("GRDM: no raw keys", not raw_lines(t), raw_lines(t))
        shot(page, "alt_grdm")
        cmd(page, "POWER")
        page.wait_for_timeout(300)
        check("POWER opens GRDM", page.inner_text("#nrg-code") == "GRDM")

        # ---------------- RPLY ----------------
        cmd(page, "RPLY")
        page.wait_for_selector("#my-body button:has-text('START')", timeout=10000)
        check("RPLY: opens in My panel", page.inner_text("#my-code") == "RPLY")
        page.click("#my-body button:has-text('START')")
        page.wait_for_selector("#my-body canvas", timeout=15000)
        page.wait_for_timeout(300)
        inked = page.evaluate("() => { const c = document.querySelector('#my-body .cv canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i]) n++; return n }")
        check("RPLY: candles are drawn", inked > 500, inked)
        s0 = page.inner_text("#my-body .rp-stat")
        check("RPLY: the dates are hidden", not re.search(r"\b(19|20)\d\d\b", s0), s0)
        page.click("#my-body button:has-text('TO 100%')")
        page.wait_for_timeout(150)
        for _ in range(5):
            page.click("#my-body button:has-text('STEP')")
        page.click("#my-body button:has-text('TO 0')")
        page.wait_for_timeout(150)
        st = page.evaluate("() => { const R = window.REPLAY.state; return {trades: R.trades.length, q: R.q, eq: R.eq.length, cash: R.cash} }")
        check("RPLY: buy, five days, sell", st["trades"] == 2 and abs(st["q"]) < 1e-9 and st["eq"] == 6, st)
        fees = page.evaluate("() => { const R = window.REPLAY.state; return R.trades.map(t => [t.fee, Math.abs(t.q) * t.px * 0.0002]) }")
        check("RPLY: fee is 0.02% with a $1 minimum", all(abs(f - max(1, x)) < 1e-6 for f, x in fees), fees)
        page.click("#my-body button:has-text('TO THE END')")
        page.wait_for_selector("#my-body .blk h4", timeout=10000)
        q = page.locator("#my-body .blk .frm button")
        check("RPLY: at the end, four crashes to choose from", q.count() == 4, q.count())
        shot(page, "alt_rply_end")
        q.first.click()
        page.wait_for_timeout(200)
        t = page.inner_text("#my-body")
        check("RPLY: the answer and the real dates are shown", ("Right!" in t or "Not this one." in t) and re.search(r"\b(19|20)\d\d\b", t), t[-300:])
        check("RPLY: the score is kept", "Games: 1" in t, t[:200])
        page.click("#my-body .chipbtn:has-text('Any ticker')")
        page.fill("#my-body [data-k=rp-sym]", "AAPL")
        page.click("#my-body button:has-text('NEW GAME'), #my-body button:has-text('START')")
        page.wait_for_selector("#my-body .err, #my-body canvas", timeout=15000)
        t = page.inner_text("#my-body")
        check("RPLY: a ticker with too little history says so", "Not enough history for AAPL" in t or page.locator("#my-body canvas").count() > 0, t[:200])
        check("RPLY: no raw keys", not raw_lines(t), raw_lines(t))

        # ---------------- LEAG and the MCP key ----------------
        cmd(page, "LEAG")
        page.wait_for_timeout(500)
        t = page.inner_text("#my-body")
        check("LEAG: without Telegram or the owner it asks for Telegram", "Telegram" in t, t[:200])
        page.click("#b-set")
        page.wait_for_selector("#ov-set.on")
        check("MCP: hidden before the owner signs in", not page.is_visible("#k-mcp"))
        page.fill("#k-pass", E.OWNER_PW)
        page.click("#k-login")
        page.wait_for_function("() => document.querySelector('#k-msg').textContent.length > 3 && !/Checking/.test(document.querySelector('#k-msg').textContent)", timeout=15000)
        page.wait_for_function("() => document.querySelector('#k-mcp-key').value.length > 0", timeout=10000)
        url, key = page.input_value("#k-mcp-url"), page.input_value("#k-mcp-key")
        check("MCP: the owner sees the address and the key", url == api + "/mcp" and re.fullmatch(r"[0-9a-f]{40}", key) and page.get_attribute("#k-mcp-key", "type") == "password", (url, key))
        page.click("#k-mcp-show")
        check("MCP: the key can be shown", page.get_attribute("#k-mcp-key", "type") == "text")
        shot(page, "alt_settings_mcp")
        req = urllib.request.Request(url, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).encode(), method="POST",
                                     headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "Accept": "application/json, text/event-stream"})
        tools = json.loads(urllib.request.urlopen(req).read())["result"]["tools"]
        check("MCP: the key works against the server", len(tools) >= 15 and {"gov_contracts", "cot", "quotes"} <= {x["name"] for x in tools}, [x["name"] for x in tools])
        page.click("#ov-set [data-close]")
        cmd(page, "LEAG")
        page.wait_for_selector("#my-body [data-k=lg-nick]", timeout=10000)
        page.fill("#my-body [data-k=lg-nick]", "Tester")
        page.click("#my-body button:has-text('JOIN')")
        page.wait_for_selector("#my-body [data-k=lg-s]", timeout=10000)
        page.fill("#my-body [data-k=lg-s]", "BTC")
        page.fill("#my-body [data-k=lg-a]", "$1000")
        page.click("#my-body form.frm button.solid")
        page.wait_for_function("() => [...document.querySelectorAll('#my-body table tbody tr')].some(r => r.textContent.includes('BTC'))", timeout=10000)
        t = page.inner_text("#my-body")
        check("LEAG: joined, bought BTC at the server price, in the table", "Tester" in t and "BTC" in t and "Week" in t and "Players: 1" in t, t[:400])
        page.fill("#my-body [data-k=lg-s]", "BTC")
        page.fill("#my-body [data-k=lg-a]", "5")
        page.click("#my-body form.frm button:not(.solid)")
        page.wait_for_selector("#my-body .err", timeout=10000)
        check("LEAG: selling more than held is refused", "You hold only" in page.inner_text("#my-body .err"), page.inner_text("#my-body .err"))
        check("LEAG: no raw keys", not raw_lines(page.inner_text("#my-body")), raw_lines(page.inner_text("#my-body")))
        shot(page, "alt_leag")

        # ---------------- lists and help ----------------
        cmd(page, "MAIN")
        page.wait_for_timeout(200)
        fnlist = page.inner_text("#fnlist")
        page.keyboard.press("Escape")
        check("the list of all functions has the new ones", all(x in fnlist for x in TABS + ["GRDM", "LEAG", "RPLY"]), fnlist[-400:])
        cmd(page, "EASY")
        page.wait_for_timeout(200)
        help_t = page.inner_text("#help-t")
        page.keyboard.press("Escape")
        check("the help lists the new functions", all(x in help_t for x in ("ALTERNATIVE DATA", "GOVC, GOVC LOCKHEED", "COT GC, COT ES", "SHRT AAPL", "BIZJ, MAP JETS", "GRDM", "LEAG", "RPLY")), help_t[-400:])
        for alias, want in (("CONTRACTS", "GOVC"), ("ODDS", "PRED"), ("CFTC", "COT"), ("WIKI", "ATTN"), ("AIR", "TSA"), ("BJETS", "BIZJ")):
            cmd(page, alias)
            page.wait_for_timeout(250)
            check(f"{alias} opens {want}", page.inner_text("#alt-code") == want, page.inner_text("#alt-code"))

        # ---------------- languages ----------------
        for lang, title, tab in (("ru", "АЛЬТЕРНАТИВНЫЕ ДАННЫЕ", "GOVC · ГОСКОНТРАКТЫ"), ("zh", "另类数据", "GOVC · 政府合同"), ("ar", "البيانات البديلة", "GOVC · العقود الحكومية")):
            lp = ctx.new_page()
            watch(lp)
            lp.goto(base + "?lang=" + lang)
            lp.wait_for_selector("#mkt table")
            bad = []
            for code in TABS:
                open_alt(lp, code)
                bad += [code + ": " + x for x in raw_lines(body(lp) + "\n" + lp.inner_text("#alt-sub"))]
            check(f"{lang}: panel title and tabs translated", title in lp.inner_text("#p-alt .ph") and tab in lp.inner_text("#alt-tabs"), lp.inner_text("#p-alt .ph"))
            check(f"{lang}: no raw keys or broken numbers in the seven tabs", not bad, bad[:4])
            shot(lp, f"alt_{lang}_bizj")
            for code, key, sel in (("GRDM", "nrg", "table tbody tr"), ("RPLY", "my", "button")):
                cmd(lp, code)
                lp.wait_for_selector(f"#{key}-body {sel}", timeout=15000)
                lp.wait_for_timeout(200)
                bad = raw_lines(lp.inner_text(f"#{key}-body"))
                check(f"{lang}: {code} translated", not bad, bad)
            shot(lp, f"alt_{lang}_rply")
            lp.close()

        # ---------------- phone ----------------
        ph = ctx.new_page()
        ph.set_viewport_size({"width": 390, "height": 844})
        watch(ph)
        ph.goto(base + "?lang=en")
        ph.wait_for_selector("#mkt table")
        wide = []
        for code in TABS:
            open_alt(ph, code)
            if not ph.evaluate("document.querySelector('#p-alt').classList.contains('show')") or ph.evaluate("document.documentElement.scrollWidth - window.innerWidth") > 0:
                wide.append(code)
            shot(ph, "alt_phone_" + code.lower())
        cmd(ph, "RPLY")
        ph.wait_for_selector("#my-body button:has-text('START')")
        ph.click("#my-body button:has-text('START')")
        ph.wait_for_selector("#my-body canvas", timeout=15000)
        ph.wait_for_timeout(300)
        if ph.evaluate("document.documentElement.scrollWidth - window.innerWidth") > 0:
            wide.append("RPLY")
        shot(ph, "alt_phone_rply")
        check("phone: each new screen fits, no page scroll sideways", not wide, wide)
        browser.close()

    proc.kill()
    static.shutdown()
    check("no errors in the browser console", not errors, errors[:5])
    if E.FAILS:
        print(f"\nFAILED: {len(E.FAILS)} of {len(E.FAILS) + len(E.OKS)}")
        sys.exit(1)
    print(f"\nALT E2E PASSED ({len(E.OKS)} checks)")


if __name__ == "__main__":
    run()
