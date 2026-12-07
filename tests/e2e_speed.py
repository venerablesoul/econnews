#!/usr/bin/env python3
import asyncio
import functools
import http.server
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import e2e_terminal as E  # noqa: E402
import perf  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402

HOST = "econnews-bot.test.workers.dev"
API = "https://" + HOST
PHONE = {"width": 390, "height": 844}
check = E.check


def start_static(root):
    port = E.free_port()
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(E.Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def stamp(dt):
    return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def site_file(fake, when):
    rows = []
    for lst in (perf.FUTURES, perf.WORLD, perf.FX, perf.FUNDS):
        for i in range(0, len(lst), 40):
            q = urllib.parse.quote(",".join(lst[i:i + 40]), safe=",")
            d = json.loads(urllib.request.urlopen(f"{fake}/api/perf?s={q}", timeout=30).read())
            rows += [dict(r, px=1111.0 if r["s"] == "ES=F" else r["px"]) for r in d["rows"] if r.get("r")]
    return {"updated": stamp(when), "source": "test", "rows": rows}


class Net:
    def __init__(self, fake, sport, fx):
        self.fake, self.sport, self.fx = fake, sport, fx
        self.server = lambda port, path: 0.05
        self.site = lambda name: 0.02
        self.hung, self.log = [], []

    async def handle(self, route):
        u = urllib.parse.urlparse(route.request.url)
        if u.hostname == HOST:
            path = u.path + ("?" + u.query if u.query else "")
            delay = self.server(u.port or 443, path)
            self.log.append((time.time(), u.port or 443, path, delay))
            if delay is None:
                self.hung.append(route)
                return
            req = route.request
            hdr = {k: v for k, v in req.headers.items() if k.lower() in ("x-tg-init", "x-owner-key", "content-type")}

            def call():
                try:
                    r = urllib.request.urlopen(urllib.request.Request(self.fake + path, method=req.method, headers=hdr, data=req.post_data_buffer), timeout=30)
                    return r.status, r.read()
                except urllib.error.HTTPError as e:
                    return e.code, e.read()
            status, body = await asyncio.to_thread(call)
            await asyncio.sleep(delay)
            try:
                await route.fulfill(status=status, body=body, headers={"Content-Type": "application/json", "Access-Control-Allow-Origin": "*",
                                                                       "Access-Control-Allow-Headers": "X-Tg-Init, X-Owner-Key, Content-Type"})
            except Exception:
                pass
            return
        if any(b in route.request.url for b in E.BLOCK):
            return await route.abort()
        if u.netloc == f"127.0.0.1:{self.sport}":
            name = u.path.lstrip("/")
            if name == "config.json":
                return await route.fulfill(status=200, content_type="application/json", body=json.dumps({"api": API}))
            if name.endswith(".json") and not name.startswith("terminal/"):
                delay = self.site(name)
                if delay is None:
                    self.hung.append(route)
                    return
                await asyncio.sleep(delay)
                if name not in self.fx:
                    return await route.fulfill(status=404, body="not found")
                return await route.fulfill(status=200, content_type="application/json", body=self.fx[name])
            return await route.continue_()
        return await route.abort()

    async def release(self):
        for r in self.hung:
            try:
                await r.abort()
            except Exception:
                pass
        self.hung = []


async def cmd(page, text):
    await page.fill("#cmd", text)
    await page.press("#cmd", "Enter")


async def timed(page, text, js, timeout=20000):
    t0 = time.time()
    await cmd(page, text)
    try:
        await page.wait_for_function(js, timeout=timeout)
        return time.time() - t0
    except Exception:
        return None


WF_TABLE = "() => { const b = document.querySelector('#glob-body'); return b && b.querySelectorAll('table tr.row').length >= 30 }"
GMM_TABLE = "() => { const b = document.querySelector('#glob-body'); return b && b.querySelectorAll('table tr.row').length >= 30 && /S&P 500/.test(b.textContent) }"
WCR_TABLE = "() => { const b = document.querySelector('#glob-body'); return b && b.querySelectorAll('table tr.row').length === 26 }"
FPC_TABLE = "() => { const b = document.querySelector('#mon-body'); return b && b.querySelectorAll('table tr.row').length >= 30 }"
DES_CARD = "() => { const b = document.querySelector('#des-body'); return b && /Apple/.test(b.textContent) && !b.querySelector('.loading') }"
HP_CHART = "() => { const b = document.querySelector('#hp-body'); return b && b.querySelector('.cv canvas') }"


def es_price(page):
    return page.evaluate("() => { const r = Array.from(document.querySelectorAll('#glob-body tr.row')).find(x => /ES=F/.test(x.textContent)); return r ? r.children[1].textContent : null }")


async def run(docs, strict=True, shots=""):
    static, sport = start_static(docs)
    wproc, wport = E.start_fake_worker()
    fake = f"http://127.0.0.1:{wport}"
    fx = {n: urllib.request.urlopen(f"{fake}/__fx/{n}").read() for n in ("data.json", "stocks.json", "rates.json", "macro.json")}
    now = datetime.now(timezone.utc)
    fx["perf.json"] = json.dumps(site_file(fake, now - timedelta(minutes=9))).encode()
    out = {}
    base = f"http://127.0.0.1:{sport}/terminal/?lang=en"
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()

        async def session(net, ctx=None):
            ctx = ctx or await browser.new_context(viewport=PHONE)
            await ctx.route("**/*", net.handle)
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(base, wait_until="domcontentloaded")
            await page.wait_for_selector("#mkt table", timeout=10000)
            await asyncio.sleep(0.4)
            return ctx, page, errors

        net = Net(fake, sport, fx)
        net.server = lambda port, path: None if port == 443 else 6.0 if path.startswith("/api/perf") else 0.3
        ctx, page, errors = await session(net)
        try:
            t = await timed(page, "WF", WF_TABLE)
            out["A: WF, throttled server, first visit"] = t
            first = await es_price(page)
            if strict:
                check("A: WF is on screen at once from the bot's file although the server is slow (< 1.5 s)", t is not None and t < 1.5, t)
                check("A: it shows the file's numbers first", first == "1,111", first)
                ok = True
                try:
                    await page.wait_for_function("() => { const r = Array.from(document.querySelectorAll('#glob-body tr.row')).find(x => /ES=F/.test(x.textContent)); "
                                                 "return r && r.children[1].textContent !== '1,111' }", timeout=20000)
                except Exception:
                    ok = False
                check("A: then the server's newer answer replaces it by itself", ok, await es_price(page))
                sub = await page.inner_text("#glob-sub")
                check("A: the time line shows the newer answer", sub and "delayed" in sub, sub)
            t = await timed(page, "GMM", GMM_TABLE)
            out["A: GMM"] = t
            t2 = await timed(page, "WCR", WCR_TABLE)
            out["A: WCR"] = t2
            t3 = await timed(page, "FPC", FPC_TABLE)
            out["A: FPC"] = t3
            if strict:
                check("A: GMM, WCR and FPC open at once too (< 1.5 s)", all(x is not None and x < 1.5 for x in (t, t2, t3)), (t, t2, t3))
            t = await timed(page, "AAPL DES", DES_CARD)
            out["A: DES AAPL, server answers"] = t
            t = await timed(page, "HP AAPL", HP_CHART)
            out["A: HP AAPL, server answers"] = t
            if strict:
                check("A: no script errors", not errors, errors)
            if shots:
                await page.screenshot(path=os.path.join(shots, "speed_a.png"))
            await asyncio.sleep(1.0)

            net.server = lambda port, path: None
            net.site = lambda name: None if name == "perf.json" else 0.02
            await page.reload(wait_until="domcontentloaded")
            await page.wait_for_selector("#mkt table", timeout=10000)
            await asyncio.sleep(0.3)
            t = await timed(page, "WF", WF_TABLE, timeout=60000)
            out["B: WF, next visit, server and file out of reach"] = t
            t2 = await timed(page, "AAPL DES", DES_CARD, timeout=60000)
            out["B: DES AAPL, next visit, server out of reach"] = t2
            t3 = await timed(page, "HP AAPL", HP_CHART, timeout=60000)
            out["B: HP AAPL, next visit, server out of reach"] = t3
            if strict:
                check("B: next visit: WF from the saved copy at once (< 1 s) with nothing answering", t is not None and t < 1.0, t)
                check("B: next visit: the company card and the price history from the saved copy at once", t2 is not None and t2 < 1.0 and t3 is not None and t3 < 1.0, (t2, t3))
                check("B: no script errors", not errors, errors)
        finally:
            await net.release()
            await ctx.close()

        if strict:
            net = Net(fake, sport, {k: v for k, v in fx.items() if k != "perf.json"})
            net.server = lambda port, path: 0.2
            ctx, page, errors = await session(net)
            try:
                t = await timed(page, "WF", WF_TABLE)
                price = await es_price(page)
                check("C: no bot file yet: WF straight from the server (< 2 s)", t is not None and t < 2.0, t)
                check("C: the server's numbers", price and price != "1,111", price)
                check("C: no script errors", not errors, errors)
            finally:
                await net.release()
                await ctx.close()

            old = dict(fx, **{"perf.json": json.dumps(dict(json.loads(fx["perf.json"]), updated=stamp(now - timedelta(hours=26)))).encode()})
            net = Net(fake, sport, old)
            net.server = lambda port, path: 2.0 if path.startswith("/api/perf") else 0.05
            ctx, page, errors = await session(net)
            try:
                t = await timed(page, "WF", WF_TABLE)
                sub = await page.inner_text("#glob-sub")
                check("E: a file from yesterday shows its date, not only the time", t is not None and t < 1.5 and any(m in sub for m in ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")), (t, sub))
                await cmd(page, "TOP")
                await asyncio.sleep(3.0)
                await page.evaluate("TERM.show('p-glob')")
                await asyncio.sleep(0.5)
                sub2 = await page.inner_text("#glob-sub")
                check("E: newer numbers that came while the panel was away are shown when it is back", sub2 != sub and await es_price(page) != "1,111", (sub, sub2))
                check("E: no script errors", not errors, errors)
            finally:
                await net.release()
                await ctx.close()

            gap = json.loads(fx["perf.json"])
            gap["rows"] = [r for r in gap["rows"] if r["s"] != "ZT=F"]
            net = Net(fake, sport, dict(fx, **{"perf.json": json.dumps(gap).encode()}))
            net.server = lambda port, path: None
            ctx, page, errors = await session(net)
            try:
                t = await timed(page, "WF", WF_TABLE)
                zt = await page.evaluate("() => { const r = Array.from(document.querySelectorAll('#glob-body tr.row')).find(x => /ZT=F/.test(x.textContent)); return r ? r.children[1].textContent : null }")
                check("F: one contract missing from the file: WF still at once, a dash for it", t is not None and t < 1.5 and zt == "—", (t, zt))
                check("F: no script errors", not errors, errors)
            finally:
                await net.release()
                await ctx.close()

            net = Net(fake, sport, fx)
            net.server = lambda port, path: 0.1
            ctx, page, errors = await session(net)
            try:
                t = await timed(page, "WF", WF_TABLE)
                await asyncio.sleep(1.5)
                n = await page.evaluate("() => document.querySelectorAll('#glob-body table').length")
                check("D: one table, no repeated redraws", n == 1, n)
                reqs = [p for _, _, p, _ in net.log if p.startswith("/api/perf")]
                check("D: one server request for WF", len(reqs) == 1, reqs)
                check("D: no script errors", not errors, errors)
            finally:
                await net.release()
                await ctx.close()
        await browser.close()
    wproc.kill()
    static.shutdown()
    return out


def main():
    out = asyncio.run(run(os.path.join(os.path.dirname(HERE), "docs"), True, E.SHOTS))
    for k, v in out.items():
        print(f"       {k}: " + (f"{v:.2f} s" if v is not None else "no table"))
    if E.FAILS:
        print(f"\nSPEED E2E FAILED: {len(E.FAILS)} of {len(E.FAILS) + len(E.OKS)}")
        sys.exit(1)
    print(f"\nSPEED E2E PASSED ({len(E.OKS)} checks)")


if __name__ == "__main__":
    main()
