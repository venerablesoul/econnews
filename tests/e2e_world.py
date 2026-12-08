import json
import os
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
WFX = os.path.join(HERE, "fixtures", "world")
NEW = [("FWCV", "fi"), ("WBI", "fi"), ("DDIS", "fi"), ("FRD", "fi"), ("CCRV", "fi"), ("CBQ", "wld"), ("OECD", "wld"), ("HIVG", "wld"), ("EMI", "wld")]
STAMP = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def fixture(name):
    with open(os.path.join(WFX, name), encoding="utf-8") as f:
        d = json.load(f)
    if isinstance(d, dict) and "updated" in d:
        d["updated"] = STAMP
    return json.dumps(d, ensure_ascii=False).encode()


def bootstrap_py(xs, ys):
    n = round(xs[-1] * 2)

    def lin(x):
        for i in range(1, len(xs)):
            if x <= xs[i] + 1e-9:
                return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1])
    grid, s = [1.0], 0.0
    for k in range(1, n + 1):
        c = (ys[0] if k / 2 < xs[0] else lin(k / 2)) / 100
        d = (1 - c / 2 * s) / (1 + c / 2)
        grid.append(d)
        s += d
    return grid


def run():
    static, sport = E.start_static()
    proc, wport = E.start_fake_worker()
    api = f"http://127.0.0.1:{wport}"
    fx = {n: urllib.request.urlopen(f"{api}/__fx/{n}").read() for n in ("data.json", "stocks.json")}
    for n in os.listdir(WFX):
        fx[n] = fixture(n)
    base = f"http://127.0.0.1:{sport}/terminal/"
    errors, hang = [], set()

    def setup(ctx):
        def handle(route):
            u = urllib.parse.urlparse(route.request.url)
            name = u.path.lstrip("/")
            if any(b in route.request.url for b in E.BLOCK):
                return route.abort()
            if u.netloc == f"127.0.0.1:{sport}":
                if name in hang:
                    return None
                if u.path == "/config.json":
                    return route.fulfill(status=200, content_type="application/json", body=json.dumps({"api": api}))
                if name in fx:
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

    def body(page, key):
        return page.inner_text(f"#{key}-body")

    def shot(page, name):
        if E.SHOTS:
            os.makedirs(E.SHOTS, exist_ok=True)
            page.screenshot(path=os.path.join(E.SHOTS, name + ".png"))

    def open_fn(page, code, key, sel="table tbody tr"):
        t0 = time.time()
        cmd(page, code)
        page.wait_for_selector(f"#{key}-body {sel}", timeout=20000)
        return time.time() - t0

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        setup(ctx)
        page = ctx.new_page()
        watch(page)
        page.goto(base)
        page.wait_for_selector("#mkt table")

        # ---------------- the maths ----------------
        rates = json.loads(fx["rates.json"])
        us = rates["curves"]["US"]
        m = page.evaluate("""(us) => {
          const W = window.WORLD, flat = W.termStructure('US', {x: [0.5, 1, 2, 5, 10, 30], y: [5, 5, 5, 5, 5, 5]});
          const z = W.termStructure('DE', {x: [1, 2, 5], y: [3, 3.04, 3.1]}), u = W.termStructure('US', us);
          return {fz: flat.zero(7), ff: flat.fwd(5, 10), fdf: flat.df(10), z12: z.fwd(1, 2), z25: z.fwd(2, 5), zz: z.zero(2),
            us11: u.fwd(1, 2), us55: u.fwd(5, 10), us2: u.zero(2), us10: u.zero(10), usdf10: u.df(10), usdf3: u.df(3), none: z.fwd(5, 10),
            f1: W.fxForward(1.1, 2, 4, 1), f2: W.fxForward(1.1, 2, 4, 2), f3: W.fxForward(90, 4, 16, 0.25),
            p1: W.pairFrom('EURUSD'), p2: W.pairFrom('rub'), p3: W.pairFrom('GBP'), p4: W.pairFrom('eur rub'), p5: W.pairFrom('XXX')};
        }""", us)
        check("par curve flat at 5%: zero 5% and forward 5% (semiannual)", abs(m["fz"] - 5) < 1e-9 and abs(m["ff"] - 5) < 1e-9, m)
        check("flat 5% semiannual: discount factor at 10 years = 1.025^-20", abs(m["fdf"] - 1.025 ** -20) < 1e-12, m)
        check("zero curve: 1Y1Y = (1.0304²/1.03) − 1", abs(m["z12"] - ((1.0304 ** 2 / 1.03) - 1) * 100) < 1e-9 and abs(m["zz"] - 3.04) < 1e-9, m)
        check("zero curve: 2Y3Y from the 2Y and 5Y points", abs(m["z25"] - (((1.031 ** 5) / (1.0304 ** 2)) ** (1 / 3) - 1) * 100) < 1e-9, m)
        check("no forward outside the curve", m["none"] is None, m)
        g = bootstrap_py([float(x) for x in us["x"]], us["y"])
        py_df10, py_df3 = g[20], g[6]
        check("US Treasury curve bootstrapped like an independent Python version", abs(m["usdf10"] - py_df10) < 1e-12 and abs(m["usdf3"] - py_df3) < 1e-12, (m["usdf10"], py_df10))
        f11 = 2 * ((g[2] / g[4]) ** (1 / 2) - 1) * 100
        check("US 1Y1Y from discount factors", abs(m["us11"] - f11) < 1e-9, (m["us11"], f11))
        check("US 2Y zero close to the 2Y par yield", abs(m["us2"] - us["y"][us["t"].index("2Y")]) < 0.05, m)
        check("FX forward one year: 1.1 × 1.04 / 1.02", abs(m["f1"] - 1.1 * 1.04 / 1.02) < 1e-12, m)
        check("FX forward two years: compounded", abs(m["f2"] - 1.1 * (1.04 / 1.02) ** 2) < 1e-12, m)
        check("FX forward 3 months: simple interest", abs(m["f3"] - 90 * (1 + 0.16 * 0.25) / (1 + 0.04 * 0.25)) < 1e-9, m)
        check("pairs from the command line", m["p1"] == ["EUR", "USD"] and m["p2"] == ["USD", "RUB"] and m["p3"] == ["GBP", "USD"] and m["p4"] == ["EUR", "RUB"] and m["p5"] is None, m)

        # ---------------- every function opens with real data ----------------
        times = {}
        for code, key in NEW:
            times[code] = open_fn(page, code, key)
            txt = body(page, key)
            check(f"{code}: opens in its panel with a table", page.inner_text(f"#{key}-code") == code and len(txt) > 100, txt[:120])
            check(f"{code}: no raw translation keys", "w_" not in txt and "undefined" not in txt and "NaN" not in txt, [l for l in txt.split("\n") if "w_" in l or "NaN" in l or "undefined" in l][:3])
            shot(page, "w_" + code.lower())
        print("  open times, s:", {k: round(v, 2) for k, v in times.items()})
        check("every new function opens within 1.5 s", max(times.values()) < 1.5, times)

        cmd(page, "FWCV")
        page.wait_for_selector("#fi-body table tbody tr")
        t = body(page, "fi")
        check("FWCV: matrix and all curves", "1Y1Y" in t and "5Y5Y" in t and "Germany" in t and "Japan" in t and len(E.charts(page, "#fi-body")[0]["series"]) >= 3, t[:200])
        page.click("#fi-body .chipbtn:has-text('JP')")
        page.wait_for_timeout(200)
        check("FWCV: another country from the chips", "Japan" in page.inner_text("#fi-sub"), page.inner_text("#fi-sub"))
        cmd(page, "CURV DE")
        page.wait_for_timeout(300)
        check("CURV opens the forward curves (as in Bloomberg)", page.inner_text("#fi-code") == "FWCV" and "Germany" in page.inner_text("#fi-sub"))

        cmd(page, "WBI")
        page.wait_for_selector("#fi-body table tbody tr")
        page.wait_for_function("() => document.querySelector('#fi-body').textContent.includes('iShares TIPS Bond')", timeout=15000)
        t = body(page, "fi")
        check("WBI: US real yields and breakevens from the Treasury", "2.89%" in t and "2.12%" in t and "US TIPS" in t, t[:300])
        check("WBI: UK and OFZ-IN", "UK index-linked" in t and "52002" in t and "OFZ-IN" in t, t[:600])
        check("WBI: inflation-linked funds with returns", page.locator("#fi-body tr:has-text('TIP')").count() >= 1 and "%" in t)

        cmd(page, "DDIS")
        page.wait_for_selector("#fi-body table tbody tr")
        t = body(page, "fi")
        check("DDIS: total, average maturity, share due within a year", "$32.50T" in t and "5.7 y" in t and "34.5%" in t, t[:300])
        dd = E.charts(page, "#fi-body")
        check("DDIS: bars by year and the next 12 months", len(dd) == 2 and E.points(dd, "bar") > 30 and all(c["ink"] > 300 for c in dd), dd)

        cmd(page, "FRD EUR RUB")
        page.wait_for_selector("#fi-body table tbody tr")
        page.wait_for_function("() => document.querySelector('#fi-body').textContent.includes('Outright')", timeout=15000)
        t = body(page, "fi")
        check("FRD EUR RUB: the pair, ten terms, points", page.locator("#fi-body select").first.input_value() == "EUR" and page.locator("#fi-body select").nth(1).input_value() == "RUB"
              and page.locator("#fi-body table").first.locator("tbody tr").count() == 10 and "RUONIA" in t and "€STR" in t, t[:400])
        rows = page.evaluate("() => [...document.querySelectorAll('#fi-body table')[0].querySelectorAll('tbody tr')].map(r => [...r.cells].map(c => c.textContent))")
        f1y = float(rows[6][3].replace(",", ""))
        spot = page.evaluate("() => document.querySelector('#fi-body .stat b').textContent")
        check("FRD: RUB rates above EUR give a forward above spot", f1y > float(spot.replace(",", "")), (spot, rows[6]))
        cmd(page, "FXIP")
        page.wait_for_timeout(300)
        check("FXIP opens the FX forwards", page.inner_text("#fi-code") == "FRD")

        cmd(page, "CCRV GOLD")
        page.wait_for_selector("#fi-body table tbody tr")
        t = body(page, "fi")
        check("CCRV GOLD: the gold curve, contango, all curves", "Gold" in t and ("Contango" in t or "Backwardation" in t) and "WTI crude" in t, t[:300])
        cc = E.charts(page, "#fi-body")
        check("CCRV: today, a week and a month ago on the chart", len(cc[0]["series"]) >= 3 and cc[0]["ink"] > 300, cc)

        cmd(page, "CBQ DE")
        page.wait_for_selector("#wld-body .kv", timeout=15000)
        t = body(page, "wld")
        check("CBQ DE: Germany with IMF data, ECB rate, DAX, reserves", "Germany" in t and "GDP growth" in t and "ECB" in t and "DAX" in t and "Reserves" in t, t[:500])
        cmd(page, "CBQ RU")
        page.wait_for_selector("#wld-body .kv", timeout=15000)
        page.wait_for_timeout(300)
        t = body(page, "wld")
        check("CBQ RU: Russia with the key rate and the OFZ curve", "Russia" in t and "10Y" in t, t[:400])

        cmd(page, "OECD")
        page.wait_for_selector("#wld-body table tbody tr")
        t = body(page, "wld")
        check("OECD: groups and countries, phases", "Groups" in t and "United States" in t and "G20" in t and ("expansion" in t or "slowdown" in t), t[:300])
        n0 = page.evaluate("() => (document.querySelector('#wld-body .ch-top') || {textContent: ''}).textContent")
        page.click("#wld-body tr:has-text('India')")
        page.wait_for_timeout(200)
        n1 = page.evaluate("() => (document.querySelector('#wld-body .ch-top') || {textContent: ''}).textContent")
        check("OECD: a click adds a country to the chart", "India" in n1 and "India" not in n0, (n0, n1))

        cmd(page, "HIVG AAPL")
        page.wait_for_selector("#wld-body table tbody tr")
        t = body(page, "wld")
        check("HIVG AAPL: Apple volatility against realized", "VXAPL" in t and "Apple" in t and "Percentile" in t, t[:300])
        inked = page.evaluate("() => { const c = document.querySelector('#wld-body canvas'); if (!c || !c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i]) n++; return n }")
        check("HIVG: the chart is drawn", inked > 50, inked)

        cmd(page, "EMI")
        page.wait_for_selector("#wld-body table tbody tr")
        t = body(page, "wld")
        check("EMI: breadth, US venues, MOEX turnover", "NYSE" in t and "Nasdaq" in t and "Off-exchange" in t and "Securities market" in t, t[:500])

        # ---------------- Bloomberg names ----------------
        for code, want in (("IMOV", "#p-mon"), ("FFIP", "#p-gc"), ("FED", "#p-gc"), ("YA", "#p-calc"), ("HCPI AAPL", "#p-hp"), ("NW", "#p-my"), ("BLP", "#p-my"),
                           ("GRR", "#p-mon"), ("IBQ", "#p-mon"), ("STAT", "#p-ana"), ("BBT", "#p-gc")):
            cmd(page, code)
            page.wait_for_timeout(250)
            vis = page.evaluate(f"() => {{ const p = document.querySelector('{want}'); return !!p && p.offsetParent !== null }}")
            check(f"{code} opens its screen", vis, code)
        cmd(page, "MAIN")
        page.wait_for_timeout(200)
        check("MAIN opens the list of all functions", page.evaluate("document.querySelector('#ov-fn').classList.contains('on')"))
        page.keyboard.press("Escape")
        fnlist = page.inner_text("#fnlist")
        check("the list of all functions has the nine new ones", all(x in fnlist for x in ("FWCV", "WBI", "DDIS", "FRD", "CCRV", "CBQ", "OECD", "HIVG", "EMI")))
        cmd(page, "EASY")
        page.wait_for_timeout(200)
        help_t = page.inner_text("#help-t")
        check("EASY opens the help, which lists the new functions", page.evaluate("document.querySelector('#ov-help').classList.contains('on')")
              and all(x in help_t for x in ("FWCV, CURV", "FRD EUR RUB, FXIP", "CCRV CL", "CBQ DE", "HIVG AAPL", "MAIN, BLP, FED")), help_t[-300:])
        page.keyboard.press("Escape")

        # ---------------- saved answers: instant even when the site hangs ----------------
        for n in ("rates.json", "wbi.json", "ddis.json", "ccrv.json", "oecd.json", "hivg.json", "emi.json", "macro.json", "reserves.json", "bigmac.json", "perf.json"):
            hang.add(n)
        p2 = ctx.new_page()
        watch(p2)
        p2.goto(base)
        p2.wait_for_selector("#mkt table")
        p2.wait_for_timeout(600)
        slow = {}
        for code, key in NEW:
            slow[code] = open_fn(p2, code, key, "table tbody tr, .kv")
        print("  open times with the site not answering, s:", {k: round(v, 2) for k, v in slow.items()})
        check("site not answering: every new function opens from the saved copy within 1 s", max(slow.values()) < 1.0, slow)
        p2.close()
        hang.clear()

        # ---------------- languages ----------------
        for lang, word, tab in (("ru", "ОБЛИГАЦИИ И ФОРВАРДЫ", "FWCV · ФОРВАРДНЫЕ СТАВКИ"), ("zh", "固定收益与远期", "FWCV · 远期利率"), ("ar", "الدخل الثابت والعقود الآجلة", "FWCV · الأسعار الآجلة")):
            lp = ctx.new_page()
            watch(lp)
            lp.goto(base + "?lang=" + lang)
            lp.wait_for_selector("#mkt table")
            bad = []
            for code, key in NEW:
                open_fn(lp, code, key, "table tbody tr, .kv")
                lp.wait_for_timeout(150)
                txt = lp.inner_text(f"#{key}-body") + lp.inner_text(f"#{key}-sub")
                bad += [code + ": " + l for l in txt.split("\n") if "w_" in l or "undefined" in l or "NaN" in l][:2]
            check(f"{lang}: panel title and tabs translated", word in lp.inner_text("#p-fi .ph") and tab in lp.inner_text("#fi-tabs"), lp.inner_text("#p-fi .ph"))
            check(f"{lang}: no raw keys or broken numbers in the nine functions", not bad, bad[:4])
            shot(lp, f"w_{lang}")
            lp.close()

        # ---------------- phone ----------------
        ph = ctx.new_page()
        ph.set_viewport_size({"width": 390, "height": 844})
        watch(ph)
        ph.goto(base + "?lang=en")
        ph.wait_for_selector("#mkt table")
        wide = []
        for code, key in NEW:
            open_fn(ph, code, key, "table tbody tr, .kv")
            ph.wait_for_timeout(150)
            if not ph.evaluate(f"document.querySelector('#p-{key}').classList.contains('show')") or ph.evaluate("document.documentElement.scrollWidth - window.innerWidth") > 0:
                wide.append(code)
            shot(ph, "w_phone_" + code.lower())
        check("phone: each new function alone on screen, no page scroll sideways", not wide, wide)
        browser.close()

    proc.kill()
    static.shutdown()
    check("no errors in the browser console", not errors, errors[:5])
    if E.FAILS:
        print(f"\nFAILED: {len(E.FAILS)} of {len(E.FAILS) + len(E.OKS)}")
        sys.exit(1)
    print(f"\nWORLD E2E PASSED ({len(E.OKS)} checks)")


if __name__ == "__main__":
    run()
