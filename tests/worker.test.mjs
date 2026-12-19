import assert from "node:assert/strict";
import crypto from "node:crypto";

import { PAGES, TOKEN, OWNER, PW, sent, flags, dataJson, stocksJson, KV, installMocks, iso, calls } from "./mocks.mjs";
installMocks();
const env = { TELEGRAM_BOT_TOKEN: TOKEN, OWNER_ID: OWNER, FINNHUB_API_KEY: "FHKEY", TERMINAL_PASSWORD: PW, PAGES_URL: PAGES, SUBS: new KV() };
const ctx = { waits: [], waitUntil(p) { this.waits.push(p); } };

const worker = (await import("../worker/src/index.js")).default;
const { handleUpdate, newsText, marketsText, watchBot } = await import("../worker/src/index.js");
const { LOGIN_MAX, TG_INIT_TTL } = await import("../worker/src/lib.js");
const { parseSymbol } = await import("../worker/src/market.js");
const { parseAlert, cleanPort } = await import("../worker/src/user.js");
const { clearMemo, fmt, money, pct, cached, swr, within, memo, PENDING_MAX } = await import("../worker/src/lib.js");
const { t, newsField, sectorName, tradeLabel, setLang } = await import("../worker/src/i18n.js");

let passed = 0;
async function test(name, fn) {
  try {
    clearMemo();
    await fn();
    passed++;
    console.log("  ok  " + name);
  } catch (e) {
    console.log("  FAIL " + name);
    console.log(e && e.stack || e);
    process.exitCode = 1;
  }
}

const api = async (path, headers = {}, method = "GET", body) => {
  const r = await worker.fetch(new Request("https://w.test" + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, ctx);
  return { status: r.status, json: await r.json(), headers: r.headers };
};
let uid = 1000;
const msg = async (text, chatId = 555, type = "private", from = {}) => {
  const start = sent.length;
  await handleUpdate({ update_id: ++uid, message: { message_id: uid, chat: { id: chatId, type }, from: { id: chatId, first_name: "Test", ...from }, text } }, env);
  return sent.slice(start);
};
const cb = async (data, chatId = 555) => {
  const start = sent.length;
  await handleUpdate({ update_id: ++uid, callback_query: { id: "c" + uid, data, from: { id: chatId }, message: { chat: { id: chatId, type: "private" } } } }, env);
  return sent.slice(start).filter((m) => m.method !== "answerCallbackQuery");
};
const texts = (out) => out.map((m) => m.text || m.caption || "").join("\n----\n");
const noErrors = (out) => assert.ok(!/That didn't work|I don't know that command|Не получилось|Не знаю такой команды/.test(texts(out)), texts(out));
const buttons = (out) => out.flatMap((m) => (m.reply_markup && m.reply_markup.inline_keyboard || []).flat());
const RU = 556;

console.log("Bot server:");

await test("number formats in both languages", () => {
  assert.equal(fmt(81800.5, 0), "81,801");
  assert.equal(fmt(81800.5, 0, "ru"), "81\u202f801");
  assert.equal(fmt(-3429.6, 2), "−3,429.60");
  assert.equal(fmt(3429.6, 2, "ru"), "3\u202f429,60");
  assert.equal(pct(6.2), "+6.20%");
  assert.equal(pct(6.2, 2, "ru"), "+6,20%");
  assert.equal(money(416e9), "$416B");
  assert.equal(money(416e9, "$", "ru"), "$416 млрд");
  assert.equal(money(5.0459e12), "$5.05T");
});

await test("names: sectors, trade labels, news fields in both languages", () => {
  assert.equal(sectorName("Technology", "ru"), "Технологии");
  assert.equal(sectorName("Технологии", "en"), "Technology");
  assert.equal(tradeLabel("House, CA12", "ru"), "Палата, CA12");
  assert.equal(tradeLabel("Палата, CA12", "en"), "House, CA12");
  const [fresh, old] = dataJson.news;
  assert.equal(newsField(fresh, "title", "en"), "Fed holds rates");
  assert.equal(newsField(fresh, "title", "ru"), "ФРС сохранила ставку");
  assert.equal(newsField(old, "title", "en"), "Tesla shares plunge after recall");
  assert.equal(newsField(old, "title", "ru"), "Акции Tesla обвалились после отзыва");
  assert.equal(t("en", "need_symbol"), "A ticker is needed.");
  assert.equal(t("ru", "need_symbol"), "Нужен тикер.");
  assert.equal(t("xx", "rates_none"), "No data yet.", "unknown language falls back to English");
});

await test("ticker parsing", () => {
  assert.equal(parseSymbol("aapl").key, "AAPL");
  assert.equal(parseSymbol("AAPL US Equity").key, "AAPL");
  assert.equal(parseSymbol("NASDAQ:AAPL").key, "AAPL");
  assert.equal(parseSymbol("BRK-B").key, "BRK.B");
  assert.equal(parseSymbol("btc").kind, "crypto");
  assert.equal(parseSymbol("BINANCE:ETHUSDT").key, "ETH");
  assert.equal(parseSymbol("SBER").key, "MOEX:SBER");
  assert.equal(parseSymbol("MOEX:T").key, "MOEX:T");
  assert.equal(parseSymbol("T").key, "T");
  assert.equal(parseSymbol("oil").key, "Brent");
  assert.equal(parseSymbol("нефть").key, "Brent");
  assert.equal(parseSymbol("gold").key, "Золото");
  assert.equal(parseSymbol("S&P").key, "S&P");
  assert.equal(parseSymbol("привет"), null);
  assert.equal(parseSymbol(""), null);
});

await test("alert parsing (English and Russian words)", () => {
  assert.deepEqual(parseAlert("AAPL > 200"), { k: "px", s: "AAPL", op: ">", v: 200 });
  assert.deepEqual(parseAlert("BTC below 60 000"), { k: "px", s: "BTC", op: "<", v: 60000 });
  assert.deepEqual(parseAlert("BTC ниже 60 000"), { k: "px", s: "BTC", op: "<", v: 60000 });
  assert.deepEqual(parseAlert("oil 5%"), { k: "chg", s: "Brent", v: 5 });
  assert.deepEqual(parseAlert("SBER ±3,5%"), { k: "chg", s: "MOEX:SBER", v: 3.5 });
  assert.deepEqual(parseAlert("news Fed"), { k: "news", kw: "Fed" });
  assert.deepEqual(parseAlert("новости ФРС"), { k: "news", kw: "ФРС" });
  assert.deepEqual(parseAlert("AAPL 400"), { k: "px", s: "AAPL", op: "?", v: 400 });
  assert.equal(parseAlert("something unclear"), null);
});

await test("portfolio: one position per instrument with the average price", () => {
  assert.deepEqual(cleanPort([{ s: "aapl", q: 10, c: 100 }, { s: "AAPL", q: 10, c: 200 }, { s: "???", q: 1, c: 1 }, { s: "BTC", q: 0, c: 1 }]),
    [{ s: "AAPL", q: 20, c: 150 }]);
});

await test("any coin and world stocks: parsed and charted", async () => {
  const { parseSymbol } = await import("../worker/src/market.js");
  assert.deepEqual(parseSymbol("PEPE-USD"), { kind: "crypto", s: "PEPE", key: "PEPE" });
  assert.equal(parseSymbol("BINANCE:WIFUSDT").kind, "crypto");
  for (const s of ["SAP.DE", "7203.T", "0700.HK", "NOVO-B.CO", "M&M.NS", "600519.SS"]) assert.equal(parseSymbol(s).kind, "yf", s);
  assert.equal(parseSymbol("BRK.B").kind, "us");
  for (const [raw, s] of [["NYSE:DOW", "DOW"], ["NASDAQ:SOL", "SOL"], ["NYSE:WTI", "WTI"], ["NYSE:MAGN", "MAGN"], ["NYSE:BRK.B", "BRK.B"]])
    assert.deepEqual(parseSymbol(raw), { kind: "us", s, key: s }, raw);
  assert.equal(parseSymbol("DOW").kind, "mkt");
  assert.equal(parseSymbol("MAGN").kind, "moex");
  const h = (await api("/api/history?s=SAP.DE&r=1m")).json;
  assert.ok(h.c && h.c.length > 5 && h.src === "yahoo", JSON.stringify(h).slice(0, 200));
  const c = (await api("/api/history?s=PEPE-USD&r=1m")).json;
  assert.ok(c.c && c.c.length > 5, JSON.stringify(c).slice(0, 200));
});

await test("Moscow Exchange over plain HTTP when its certificate is refused", async () => {
  const seen = [], realFetch = globalThis.fetch;
  globalThis.fetch = (u, i) => { seen.push(String(u)); return realFetch(u, i); };
  flags.failIssTls = true;
  try {
    const h = (await api("/api/history?s=SBER&r=3m")).json;
    assert.ok(h.c && h.c.length > 10, JSON.stringify(h).slice(0, 200));
    const q = (await api("/api/quote?s=SBER")).json.quotes["MOEX:SBER"];
    assert.ok(q && q.px > 0 && q.src !== "bot", JSON.stringify(q));
    assert.ok(seen.some((u) => u.startsWith("http://iss.moex.com/iss/")));
  } finally { flags.failIssTls = false; globalThis.fetch = realFetch; }
});

await test("/api/quote: Moscow Exchange falls back to the bot's fresh file, never to an old one", async () => {
  const { moexJson } = await import("./mocks.mjs");
  const keep = moexJson.updated;
  flags.failIss = true;
  const realNow = Date.now;
  try {
    moexJson.updated = new Date(Date.now() - 9 * 864e5).toISOString();
    let q = (await api("/api/quote?s=SBER,LKOH")).json.quotes;
    assert.match(q["MOEX:SBER"].error, /526/);
    Date.now = () => realNow() + 120e3;
    moexJson.updated = new Date(Date.now() - 3600e3).toISOString();
    q = (await api("/api/quote?s=SBER,GAZP")).json.quotes;
    assert.equal(q["MOEX:SBER"].src, "bot");
    assert.equal(q["MOEX:SBER"].px, moexJson.rows.find((r) => r.s === "SBER").px);
  } finally { Date.now = realNow; flags.failIss = false; moexJson.updated = keep; }
});

await test("/api/quote: US stocks, crypto, Moscow Exchange, oil", async () => {
  const r = await api("/api/quote?s=AAPL,BTC,SBER,oil,ZZZZ");
  assert.equal(r.json.ok, true);
  const q = r.json.quotes;
  assert.equal(q.AAPL.px, 342.96);
  assert.equal(q.BTC.px, 81800.5);
  assert.equal(q["MOEX:SBER"].px, 285.52);
  assert.equal(q.Brent.px, 80.1);
  assert.equal(q.Brent.name, "Brent crude");
  assert.equal(q.Brent.name_ru, "Нефть Brent");
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "*");
  assert.ok(!JSON.stringify(r.json).includes("FHKEY"), "the key must not leak into the answer");
});

await test("/api/quotes: free world quotes (Yahoo) for everyone, no paid key needed", async () => {
  const r = await api("/api/quotes");
  assert.equal(r.json.tier, "free");
  assert.equal(r.json.paid, false);
  assert.equal(r.json.world["S&P"].value, 7730);
  assert.ok(Math.abs(r.json.world["S&P"].change - 1) < 1e-9);
  assert.equal(r.json.world["Золото"].value, 4020);
  assert.equal(r.json.world.IMOEX.value, 2741.5);
  assert.ok(!r.json.errors.some((e) => /EODHD/.test(e)), "no EODHD key is not an error any more");
  clearMemo();
  flags.failSpark = true;
  try {
    const f = await api("/api/quotes?only=world");
    assert.equal(f.json.ok, true, "a Yahoo failure does not break the answer");
    assert.ok(f.json.errors.some((e) => /Yahoo/.test(e)));
  } finally { flags.failSpark = false; }
});

await test("/api/quotes: answers within ~1.5 s when a source hangs; the rest comes in the next answer", async () => {
  const realNow = Date.now;
  flags.hang = ["finance.yahoo.com"];
  try {
    let t0 = realNow();
    let r = await api("/api/quotes");
    let ms = realNow() - t0;
    assert.ok(ms < 2500, "the answer did not wait for the hanging source: " + ms + " ms");
    assert.equal(r.json.ok, true);
    assert.ok(r.json.stocks.AAPL, "US stocks are there");
    assert.deepEqual(r.json.wait, ["world"], "the terminal is told what is still loading");
    flags.hang = [];
    clearMemo();
    r = await api("/api/quotes");
    assert.equal(r.json.world["S&P"].value, 7730);
    assert.equal(r.json.wait, undefined);
    flags.hang = ["finance.yahoo.com"];
    const waits = ctx.waits.length;
    Date.now = () => realNow() + 60e3;
    t0 = realNow();
    r = await api("/api/quotes");
    ms = realNow() - t0;
    assert.ok(ms < 1200, "stale values do not wait: " + ms + " ms");
    assert.equal(r.json.world["S&P"].value, 7730, "the last good value");
    assert.ok(ctx.waits.length > waits, "the refresh goes on after the answer (ctx.waitUntil)");
    Date.now = () => realNow() + 20 * 60e3;
    r = await api("/api/quotes");
    assert.ok((r.json.wait || []).includes("world"));
    assert.equal(r.json.world["S&P"], undefined, "a 20-minute-old value is not served");
  } finally {
    flags.hang = [];
    Date.now = realNow;
  }
});

await test("/api/quotes: a compact answer; Yahoo's second host is used at once when the first hangs", async () => {
  flags.hang = ["query1.finance.yahoo.com"];
  try {
    const t0 = Date.now();
    const r = await api("/api/quotes");
    assert.ok(Date.now() - t0 < 2500, "no waiting for the hanging host");
    assert.equal(r.json.world["S&P"].value, 7730, "from query2 (v8)");
    assert.equal(r.json.wait, undefined);
    for (const group of ["stocks", "fx", "world"]) {
      for (const [id, x] of Object.entries(r.json[group])) {
        assert.deepEqual(Object.keys(x).filter((k) => !["value", "change", "base"].includes(k)), [], group + " " + id);
        if (x.change != null) assert.ok(Math.abs(x.change * 1000 - Math.round(x.change * 1000)) < 1e-6, "change to 0.001%: " + x.change);
        assert.ok(String(x.value).replace(/[^0-9]/g, "").replace(/^0+/, "").length <= 7, "7 significant digits: " + x.value);
      }
    }
    assert.equal(r.json.stocks.AAPL.value, 342.96);
    assert.equal(r.json.stocks.AAPL.base, 341.27);
  } finally { flags.hang = []; }
  const { trimQuotes } = await import("../worker/src/index.js");
  const src = { A: { value: 1.114523456, change: -0.6869023208243785, t: 1, base: 1.12 }, B: { value: null }, C: { value: 24649.7834, change: null } };
  assert.deepEqual(trimQuotes(src), { A: { value: 1.114523, change: -0.687 }, C: { value: 24649.78 } });
  assert.deepEqual(trimQuotes(src, true).A, { value: 1.114523, change: -0.687, base: 1.12 });
  assert.equal(src.A.t, 1, "the cached object is not changed");
});

await test("/api/quotes: an old value kept because its source fails is reported, not shown as fresh", async () => {
  flags.hang = ["finance.yahoo.com"];
  try {
    memo.world = { at: Date.now() - 5 * 60e3, value: { "S&P": { value: 7700, change: 0.1 } }, err: "Yahoo: HTTP 429" };
    const r = await api("/api/quotes?only=world");
    assert.equal(r.json.world["S&P"].value, 7700, "still served (stale-while-revalidate)");
    assert.ok(r.json.errors.some((e) => /^world: 5 min old — Yahoo: HTTP 429$/.test(e)), JSON.stringify(r.json.errors));
  } finally { flags.hang = []; }
});

await test("cache: a load stuck for over PENDING_MAX is started again; a failed one keeps the last value", async () => {
  const realNow = Date.now;
  try {
    let n = 0;
    const never = () => { n++; return new Promise(() => {}); };
    cached("k", 10, never);
    cached("k", 10, never);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(n, 1, "one load for everyone while it runs");
    Date.now = () => realNow() + PENDING_MAX + 1000;
    const p = cached("k", 10, async () => { n++; return 42; });
    assert.equal(await p, 42, "a lost load does not block later requests");
    assert.equal(n, 2);
    Date.now = () => realNow() + PENDING_MAX + 60e3;
    await assert.rejects(cached("k", 10, async () => { throw new Error("down"); }));
    assert.equal(memo.k.value, 42, "the last good value is kept after a failed refresh");
    assert.equal(await swr("k", 10, async () => { throw new Error("down"); }, { maxAge: 3600 }), 42, "swr serves it");
    assert.equal(await within(new Promise(() => {}), 50, "late"), "late");
    assert.equal(await within(Promise.resolve("now"), 50, "late"), "now");
  } finally { Date.now = realNow; }
});

await test("/api/live?since=: only the stories found after the viewer's data, without the market block", async () => {
  const key = crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex");
  const news = [
    { title: "Newest", ts: "2099-01-01T00:10:00.123456+00:00", level: "high", sources: ["X"] },
    { title: "New", ts: "2099-01-01T00:05:00+00:00", level: "high", sources: ["X"] },
    { title: "Old", ts: "2099-01-01T00:00:00+00:00", level: "high", sources: ["X"] },
  ];
  const market = Array.from({ length: 40 }, (_, i) => ({ id: "M" + i, value: i, spark: Array(60).fill(i) }));
  await api("/sync/live", { Authorization: "Bearer " + key, "Content-Type": "application/json" }, "POST", { updated: "2099-01-01T00:10:00+00:00", news, market });
  clearMemo();
  const full = await api("/api/live");
  assert.equal(full.json.news.length, 3);
  assert.equal(full.json.market.length, 40);
  const r = await api("/api/live?since=" + encodeURIComponent("2099-01-01T00:00:00.5+00:00"));
  assert.deepEqual(r.json.news.map((n) => n.title), ["Newest", "New"]);
  assert.equal(r.json.market, undefined, "no market block: the terminal has it from the site and /api/quotes");
  assert.equal(r.json.updated, "2099-01-01T00:10:00+00:00");
  assert.ok(JSON.stringify(r.json).length < JSON.stringify(full.json).length / 5, "a small answer");
  const none = await api("/api/live?since=2099-01-01T00:10:00.5Z");
  assert.deepEqual(none.json.news, []);
  const bad = await api("/api/live?since=garbage");
  assert.equal(bad.json.news.length, 3, "an unreadable time gives the whole feed");
  await env.SUBS.delete("live");
});

await test("/api/company: all parts; headlines translated only when asked", async () => {
  const r = await api("/api/company?s=AAPL");
  const c = r.json;
  assert.equal(c.ok, true, JSON.stringify(c));
  assert.equal(c.profile.name, "Apple Inc");
  assert.equal(c.quote.px, 342.96);
  assert.equal(c.m.pe, 38.83);
  assert.equal(c.fin.annual[0].rev, 416e9);
  assert.equal(c.faSeries.quarterly[0].eps, 2.0244);
  assert.equal(c.anr[0].sb, 12);
  assert.equal(c.next.hour, "amc");
  assert.equal(c.ern.length, 2);
  assert.equal(c.cn[0].h, "Apple beats estimates", "English by default — no translator calls");
  assert.equal(c.ins.length, 1, "only open-market buys and sells");
  assert.deepEqual(c.peers, ["NVDA", "DELL", "HPQ"]);
  assert.deepEqual(c.errors, []);
  assert.equal(c.co.targets.mean, 329.38, "the deep file docs/co/AAPL.json is included");
  assert.ok(c.opt.exp.length >= 4 && c.opt.chains[0].rows.length > 5, "the option snapshot docs/opt/AAPL.json");
  assert.deepEqual(c.rv.rows.map((r) => r.s), ["AAPL", "NVDA"], "peers that are in stocks.json");
  assert.equal(c.dvd, undefined, "dividends come from the deep file, no live request");
  clearMemo();
  const ru = await api("/api/company?s=AAPL&parts=cn&lang=ru");
  assert.equal(ru.json.cn[0].h, "Apple превзошла прогнозы");
  assert.equal(ru.json.cn[0].en, "Apple beats estimates");
});

await test("short paths /api/history/AAPL/1m and /api/quote/AAPL,BTC", async () => {
  const r = await api("/api/history/AAPL/1m");
  assert.equal(r.json.ok, true);
  assert.equal(r.json.range, "1m");
  const q = await api("/api/quote/AAPL,BTC");
  assert.equal(q.json.quotes.BTC.px, 81800.5);
});

await test("translation: the Google address that answers goes first, the other one is a backup", async () => {
  flags.failGtx = true;
  try {
    clearMemo();
    const ru = await api("/api/company?s=AAPL&parts=cn&lang=ru");
    assert.equal(ru.json.cn[0].h, "Apple превзошла прогнозы");
    assert.equal(ru.json.cn[1].h, "Продажи iPhone выросли & ещё", "entities are decoded");
    assert.deepEqual(ru.json.errors, []);
    flags.failGtx = false; flags.failClients5 = true;
    clearMemo();
    const zh = await api("/api/company?s=AAPL&parts=cn&lang=zh");
    assert.equal(zh.json.cn[0].h, "苹果业绩超出预期", "the old address still works as a backup");
  } finally { flags.failGtx = false; flags.failClients5 = false; clearMemo(); }
});

await test("fallbacks: crypto without Binance, translation without Google", async () => {
  flags.failBinance = true; flags.failGoogle = true; flags.failYahoo = true;
  try {
    const q = await api("/api/quote?s=BTC");
    assert.equal(q.json.quotes.BTC.px, 81700);
    assert.equal(q.json.quotes.BTC.src, "cryptocompare");
    clearMemo();
    const h = await api("/api/history?s=BTC&r=6m");
    assert.equal(h.json.ok, true);
    assert.equal(h.json.src, "coinbase");
    clearMemo();
    const w = await api("/api/history?s=BTC&r=5y");
    assert.ok(w.json.c.length > 250 && w.json.c.length < 270, "five years: weekly points (" + w.json.c.length + ")");
    clearMemo();
    const c = await api("/api/company?s=AAPL&parts=cn&lang=ru");
    assert.equal(c.json.cn[0].h, "Apple превзошла оценки");
    flags.failYahoo = false;
    clearMemo();
    const y = await api("/api/history?s=BTC&r=5y");
    assert.equal(y.json.src, "yahoo", "without Binance: Yahoo first");
  } finally { flags.failBinance = false; flags.failGoogle = false; flags.failYahoo = false; }
});

await test("/api/company: a company outside the SEC list and the Moscow Exchange (EN and RU)", async () => {
  const r = await api("/api/company?s=ZZZZ&parts=des");
  assert.equal(r.json.ok, false);
  const m = await api("/api/company?s=SBER");
  assert.equal(m.json.ok, true);
  assert.equal(m.json.profile.name, "Sberbank of Russia PJSC");
  assert.equal(m.json.profile.isin, "RU0009029540");
  assert.equal(m.json.quote.px, 285.52);
  const mr = await api("/api/company?s=SBER&lang=ru");
  assert.equal(mr.json.profile.name, "Сбербанк России ПАО ао");
  const nf = await api("/api/company?s=MSFT&parts=fa");
  assert.equal(nf.json.ok, true);
  assert.equal(nf.json.fin, undefined);
  assert.ok(nf.json.faSeries);
});

await test("/api/history: stocks, crypto, Moscow Exchange, failure", async () => {
  const a = await api("/api/history?s=AAPL&r=1y");
  assert.equal(a.json.ok, true);
  assert.equal(a.json.c.length, 250);
  assert.equal(a.json.src, "yahoo");
  const b = await api("/api/history?s=BTC&r=6m");
  assert.equal(b.json.src, "binance");
  assert.ok(b.json.c.length > 100);
  const s = await api("/api/history?s=SBER&r=3m");
  assert.equal(s.json.src, "moex");
  const g = await api("/api/history?s=gold&r=1y");
  assert.equal(g.json.name, "Gold");
  assert.equal(g.json.name_ru, "Золото");
  flags.failYahoo = true;
  clearMemo();
  const f = await api("/api/history?s=MSFT&r=1y");
  flags.failYahoo = false;
  assert.equal(f.json.ok, false);
  assert.ok(/429/.test(f.json.error));
});

await test("the webhook without the secret is rejected", async () => {
  const r = await worker.fetch(new Request("https://w.test/tg", { method: "POST", body: "{}" }), env, ctx);
  assert.equal(r.status, 403);
});

await test("bot (English by default): /start, /q /des /fa /ern /anr /cn /hds", async () => {
  let out = await msg("/start", 555, "private", { language_code: "ru" });
  assert.match(texts(out), /You are subscribed/);
  assert.ok(!/\/lang|\/help/.test(texts(out)), "no hints after /start");
  assert.match(texts(out), /Top stories of the day/);
  assert.match(texts(out), /Fed holds rates/);
  assert.match(texts(out), /💡 Rates stay high for longer/);
  assert.match(texts(out), /Tesla shares plunge after recall/, "old-format stories show the English original");
  assert.ok(!/Отзыв машин/.test(texts(out)), "a Russian-only AI note is not shown to English readers");
  assert.ok(buttons(out).some((b) => b.web_app && /terminal\/$/.test(b.web_app.url) && b.text === "🖥 Terminal"));
  out = await msg("/q AAPL BTC oil SBER");
  noErrors(out);
  assert.match(texts(out), /AAPL.*342\.96/);
  assert.match(texts(out), /BTC.*81,801/);
  assert.match(texts(out), /<i>Brent crude<\/i>/);
  out = await msg("/des AAPL");
  noErrors(out);
  assert.match(texts(out), /Apple Inc/);
  assert.match(texts(out), /P\/E: 38\.8/);
  assert.match(texts(out), /Analysts \(53\): <b>buy/);
  assert.match(texts(out), /Market cap: <b>\$5\.01T/);
  assert.ok(buttons(out).some((b) => b.callback_data === "fa:AAPL" && b.text === "FA financials"));
  assert.ok(buttons(out).some((b) => b.web_app && /terminal\/\?cmd=AAPL%20DES$/.test(b.web_app.url)));
  out = await msg("/fa AAPL"); noErrors(out); assert.match(texts(out), /revenue \$416B/); assert.match(texts(out), /27 Sep 2025/);
  out = await msg("/ern AAPL"); noErrors(out); assert.match(texts(out), /Next:/); assert.match(texts(out), /❌ Q3 2026/);
  out = await msg("/anr AAPL"); noErrors(out); assert.match(texts(out), /Consensus: <b>buy/); assert.match(texts(out), /Strong buy +12/);
  out = await msg("/cn AAPL"); noErrors(out); assert.match(texts(out), /Apple beats estimates/);
  out = await msg("/hds AAPL"); noErrors(out); assert.match(texts(out), /Cook Tim/); assert.match(texts(out), /🔴 sale 2,399 shares at \$332\.01/);
  out = await msg("/des SBER"); noErrors(out); assert.match(texts(out), /Sberbank of Russia PJSC/); assert.match(texts(out), /Moscow Exchange/);
});

await test("bot: /lang ru switches the chat to Russian everywhere", async () => {
  let out = await msg("/lang", RU);
  assert.ok(buttons(out).some((b) => b.callback_data === "lang:ru"));
  out = await cb("lang:ru", RU);
  assert.match(texts(out), /Язык: русский/);
  assert.ok(buttons(out).some((b) => b.web_app && /terminal\/\?lang=ru$/.test(b.web_app.url) && b.text === "🖥 Терминал"));
  assert.equal(await env.SUBS.get("l:" + RU), "ru");
  out = await msg("/start", RU);
  assert.match(texts(out), /Вы подписаны/);
  assert.match(texts(out), /ФРС сохранила ставку/);
  assert.match(texts(out), /💡 Ставки останутся высокими дольше/);
  assert.match(texts(out), /#ФРС/);
  const meta = (await env.SUBS.getWithMetadata("u:" + RU)).metadata;
  assert.equal(meta.l, "ru", "the language is kept in the subscriber's metadata for the news bot");
  out = await msg("/q AAPL BTC нефть", RU);
  assert.match(texts(out), /AAPL.*342,96/);
  assert.match(texts(out), /BTC.*81\u202f801/);
  assert.match(texts(out), /<i>Нефть Brent<\/i>/);
  out = await msg("/des AAPL", RU);
  assert.match(texts(out), /Аналитики \(53\): <b>покупать/);
  assert.match(texts(out), /Капитализация: <b>\$5,01 трлн/);
  assert.ok(buttons(out).some((b) => b.web_app && /terminal\/\?cmd=AAPL%20DES&lang=ru$/.test(b.web_app.url)));
  out = await msg("/fa AAPL", RU); assert.match(texts(out), /выручка \$416 млрд/); assert.match(texts(out), /27\.09\.2025/);
  out = await msg("/cn AAPL", RU); assert.match(texts(out), /Apple превзошла прогнозы/);
  out = await msg("/des SBER", RU); assert.match(texts(out), /Сбербанк России/);
  out = await msg("/map", RU); assert.match(texts(out), /Технологии \+1,90%/);
  out = await msg("/rates", RU); assert.match(texts(out), /США/); assert.match(texts(out), /спред 10Y−2Y: 37/);
  out = await msg("/cb", RU); assert.match(texts(out), /ЦБ РФ: <b>14,00%<\/b> <i>\(было 15,00%, с 12\.09\.2026/);
  out = await msg("/wirp", RU); assert.match(texts(out), /повышение: 50%/);
  out = await msg("/help", RU); assert.match(texts(out), /\/lang en — in English/);
  out = await msg("/lang en", RU); assert.match(texts(out), /Language: English/);
  out = await msg("/q AAPL", RU); assert.match(texts(out), /342\.96/);
  await msg("/lang ru", RU);
});

await test("Chinese and Arabic: every text exists, with the same arguments, placeholders and markup", async () => {
  const { ZH, AR } = await import("../worker/src/i18n_xl.js");
  const tags = (s) => (String(s).match(/<\/?[a-z]+[^>]*>/g) || []).join("");
  const { TEXT_KEYS } = await import("../worker/src/i18n.js");
  const keys = Object.keys(ZH);
  assert.deepEqual(TEXT_KEYS.filter((k) => !(k in ZH)), [], "every English text has a Chinese one");
  for (const [name, X] of [["zh", ZH], ["ar", AR]]) {
    assert.deepEqual(Object.keys(X).sort(), keys.slice().sort(), name + " has the same keys as zh");
    for (const k of keys) {
      const v = X[k];
      assert.equal(typeof v, typeof ZH[k], name + ": " + k);
      if (typeof v === "function") {
        assert.equal(v.length, ZH[k].length, name + ": arguments of " + k);
        const args = ["A1", "B2", "C3", "D4", "E5", "F6", "G7", "H8"].slice(0, v.length);
        const out = k === "hello" ? v({ fresh: true }).join("\n") : String(v(...args));
        assert.ok(!/undefined|NaN/.test(out), name + ": " + k + " → " + out);
        if (k !== "hello") for (const a of args) if (String(t("en", k, ...args)).includes(a)) assert.ok(out.includes(a), name + ": " + k + " loses " + a);
        if (k !== "hello") assert.equal(tags(out), tags(t("en", k, ...args)), name + ": markup of " + k);
      } else {
        const en = t("en", k) || t("ru", k);
        if (typeof v === "string") assert.equal(tags(v), tags(en), name + ": markup of " + k);
        else if (Array.isArray(v)) assert.equal(v.length, en.length, name + ": length of " + k);
        else assert.deepEqual(Object.keys(v).sort(), Object.keys(en).sort(), name + ": keys of " + k);
      }
    }
  }
  assert.equal(t("zh", "need_symbol"), "需要股票代码。");
  assert.equal(t("ar", "need_symbol"), "يلزم رمز السهم.");
});

await test("number and date formats in Chinese and Arabic", async () => {
  const { dm, dmy } = await import("../worker/src/lib.js");
  assert.equal(fmt(81800.5, 0, "zh"), "81,801");
  assert.equal(pct(6.2, 2, "ar"), "+6.20%");
  assert.equal(money(5.0459e12, "$", "zh"), "$5.05万亿");
  assert.equal(money(416e9, "$", "zh"), "$4,160亿");
  assert.equal(money(2.5e6, "$", "zh"), "$250万");
  assert.equal(money(416e9, "$", "ar"), "$416 مليار");
  assert.equal(dm("2025-06-30", "zh"), "6月30日");
  assert.equal(dmy("2025-06-30", "zh"), "2025年6月30日");
  assert.equal(dmy("2025-06-30", "ar"), "30 يونيو 2025");
  assert.equal(sectorName("Technology", "zh"), "科技");
  assert.equal(sectorName("Технологии", "ar"), "التكنولوجيا", "older Russian data is shown in Arabic too");
  assert.equal(tradeLabel("House, CA12", "zh"), "众议院, CA12");
  assert.equal(tradeLabel("Палата, CA12", "ar"), "مجلس النواب, CA12");
});

await test("bot: the language buttons, and /lang zh and ar switch the chat everywhere", async () => {
  const ZHC = 557, ARC = 558;
  let out = await msg("/start", ZHC, "private", { language_code: "zh-hans" });
  assert.ok(!/\/lang/.test(texts(out)), "no language hint after /start");
  assert.ok(buttons(out).some((b) => b.callback_data === "lang" && b.text === "🌐 Language"), "the main menu has the language button");
  out = await cb("lang", ZHC);
  assert.deepEqual(buttons(out).map((b) => b.callback_data), ["lang:en", "lang:ru", "lang:zh", "lang:ar"]);
  assert.deepEqual(buttons(out).map((b) => b.text), ["🇬🇧 English", "🇷🇺 Русский", "🇨🇳 中文", "🇸🇦 العربية"]);
  out = await cb("lang:zh", ZHC);
  assert.match(texts(out), /语言：中文/);
  assert.ok(buttons(out).some((b) => b.web_app && /terminal\/\?lang=zh$/.test(b.web_app.url) && b.text === "🖥 终端"));
  assert.ok(buttons(out).some((b) => b.callback_data === "lang" && b.text === "🌐 语言"));
  assert.equal(await env.SUBS.get("l:" + ZHC), "zh");
  assert.equal((await env.SUBS.getWithMetadata("u:" + ZHC)).metadata.l, "zh", "kept for the news bot");
  out = await msg("/news", ZHC);
  assert.match(texts(out), /今日要闻/); assert.match(texts(out), /美联储维持利率不变/);
  assert.match(texts(out), /美联储将利率维持不变/, "no Chinese AI note — the summary instead");
  assert.match(texts(out), /#美联储/);
  out = await msg("/des AAPL", ZHC); noErrors(out);
  assert.match(texts(out), /市值：<b>\$5\.01万亿/); assert.match(texts(out), /分析师（53）/);
  assert.ok(buttons(out).some((b) => b.web_app && /terminal\/\?cmd=AAPL%20DES&lang=zh$/.test(b.web_app.url)));
  out = await msg("/cn AAPL", ZHC); assert.match(texts(out), /苹果业绩超出预期/, "company news translated into Chinese");
  out = await msg("/anr AAPL", ZHC); noErrors(out); assert.match(texts(out), /<code>强烈买入 /);
  out = await msg("/cb", ZHC); assert.match(texts(out), /俄罗斯央行|ЦБ РФ|Bank of Russia/);
  out = await msg("/macro China", ZHC); noErrors(out); assert.match(texts(out), /中国/);
  out = await msg("/help", ZHC); assert.match(texts(out), /全部命令|公司与报价/);
  out = await msg("/lang ar", ZHC); assert.match(texts(out), /اللغة: العربية/);
  out = await msg("/lang 中文", ARC); assert.match(texts(out), /语言：中文/);
  out = await cb("lang:ar", ARC);
  assert.ok(buttons(out).some((b) => b.web_app && /terminal\/\?lang=ar$/.test(b.web_app.url) && b.text === "🖥 المنصة"));
  out = await msg("/markets", ARC); assert.match(texts(out), /الأسواق/); assert.match(texts(out), /خام برنت/);
  out = await msg("/q AAPL BTC", ARC); assert.match(texts(out), /342\.96/); assert.match(texts(out), /بيتكوين/);
  out = await msg("/trades", ARC); noErrors(out);
  out = await msg("/xyz", ARC); assert.match(texts(out), /لا أعرف هذا الأمر/);
  await msg("/lang en", ZHC); await msg("/lang en", ARC);
});

await test("/eia relays only the bot's power-grid requests", async () => {
  const k = crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex"), seen = [], realFetch = globalThis.fetch;
  globalThis.fetch = (u, i) => {
    if (String(u).startsWith("https://api.eia.gov/")) { seen.push(String(u)); return Promise.resolve(new Response(JSON.stringify({ response: { data: [{ value: "1" }] } }), { status: 200 })); }
    return realFetch(u, i);
  };
  try {
    assert.equal((await api("/eia/region-data/data/?api_key=x")).status, 403, "only the bot may use it");
    const r = await api("/eia/region-data/data/?api_key=x&start=2026-12-10T00", { Authorization: "Bearer " + k });
    assert.equal(r.json.response.data[0].value, "1");
    assert.deepEqual(seen, ["https://api.eia.gov/v2/electricity/rto/region-data/data/?api_key=x&start=2026-12-10T00"]);
    assert.equal((await api("/eia/petroleum/pri/data/", { Authorization: "Bearer " + k })).status, 404, "nothing else is relayed");
    assert.equal(seen.length, 1);
  } finally { globalThis.fetch = realFetch; }
});

await test("/subs gives each subscriber's language to the news bot", async () => {
  const k = crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex");
  await env.SUBS.put("l:" + OWNER, "ru");
  clearMemo();
  const s = await api("/subs", { Authorization: "Bearer " + k });
  assert.equal(s.json.ok, true);
  assert.ok(s.json.ids.includes("555") && s.json.ids.includes(String(RU)));
  assert.equal(s.json.langs[String(RU)], "ru");
  assert.equal(s.json.langs["555"], undefined, "English is the default and is not listed");
  assert.equal(s.json.langs[OWNER], "ru", "the owner gets the mailing without subscribing");
});

await test("bot: /chart sends a picture", async () => {
  let out = await msg("/chart AAPL 1y");
  let photo = out.find((m) => m.method === "sendPhoto");
  assert.ok(photo, texts(out));
  assert.equal(photo.photo, "https://quickchart.io/chart/render/zf-test");
  assert.match(photo.caption, /1 year/);
  out = await msg("/chart AAPL 1y", RU);
  photo = out.find((m) => m.method === "sendPhoto");
  assert.match(photo.caption, /1 год/);
});

await test("bot: watchlist", async () => {
  let out = await msg("/watch AAPL BTC SBER", 777);
  noErrors(out);
  assert.match(texts(out), /Added: AAPL, BTC, MOEX:SBER/);
  assert.match(texts(out), /My watchlist/);
  out = await msg("/unwatch BTC", 777);
  assert.match(texts(out), /Removed: BTC/);
  const u = JSON.parse(await env.SUBS.get("p:777"));
  assert.deepEqual(u.w, ["AAPL", "MOEX:SBER"]);
  out = await cb("w+:NVDA", 777);
  assert.match(texts(out), /NVDA/);
});

await test("bot: portfolio", async () => {
  let out = await msg("/buy AAPL 10 300", 778);
  noErrors(out);
  assert.match(texts(out), /Bought: AAPL × 10 at 300/);
  out = await msg("/buy BTC 0.5", 778);
  assert.match(texts(out), /Bought: BTC × 0\.5000 at 81,801/);
  assert.match(texts(out), /AAPL<\/b> × 10: \$3,429\.60/);
  out = await msg("/port", 778);
  assert.match(texts(out), /AAPL.*× 10/);
  assert.match(texts(out), /Total/);
  out = await msg("/sell AAPL 4", 778);
  const u = JSON.parse(await env.SUBS.get("p:778"));
  assert.equal(u.p.find((x) => x.s === "AAPL").q, 6);
  out = await msg("/sell TSLA 1", 778);
  assert.match(texts(out), /TSLA is not in your portfolio/);
  out = await msg("/port clear", 778);
  assert.match(texts(out), /cleared/);
});

await test("bot: alerts and cron, each person in their language, few KV writes", async () => {
  let out = await msg("/alert AAPL > 300", 779);
  assert.match(texts(out), /Alert #\d+: AAPL above 300/);
  await msg("/alert BTC < 10", 779);
  out = await msg("/alert AAPL 1000", 779);
  assert.match(texts(out), /AAPL above 1,000/);
  await msg("/alert oil 5%", 779);
  await msg("/alert news Fed", 779);
  await msg("/alert новости ФРС", RU);
  out = await msg("/alerts", 779);
  assert.match(texts(out), /a story with the word «Fed»/);
  const start = sent.length;
  const ev = { waits: [], waitUntil(p) { this.waits.push(p); } };
  await worker.scheduled({ cron: "*/2 * * * *" }, env, ev);
  await Promise.all(ev.waits);
  let fired = sent.slice(start).map((m) => m.text).join("\n");
  assert.match(fired, /AAPL<\/b> rose above 300/);
  assert.match(fired, /Brent<\/b> is up <b>\+6\.20%/);
  assert.equal(await env.SUBS.get("alerts"), null, "no shared key for everyone's alerts");
  let a = JSON.parse(await env.SUBS.get("a:779"));
  assert.ok(!a.list.some((x) => x.s === "AAPL" && x.v === 300), "a fired alert is removed");
  assert.ok(a.list.some((x) => x.s === "BTC"), "the others stay");
  assert.ok(await env.SUBS.get("anews"));
  assert.equal(JSON.parse(await env.SUBS.get("a:" + RU)).list.length, 1, "each person has a key of their own");
  const puts = env.SUBS.puts;
  const ev1 = { waits: [], waitUntil(p) { this.waits.push(p); } };
  await worker.scheduled({}, env, ev1);
  await Promise.all(ev1.waits);
  assert.equal(env.SUBS.puts, puts, "a quiet check costs no KV writes");
  await env.SUBS.put("live", JSON.stringify({ updated: iso(Date.now() + 1000), news: [{ title: "Fed unexpectedly cuts rates", lang: "en",
    title_ru: "ФРС неожиданно снизила ставку", lead: "", sources: ["Reuters"], link: "https://x/2", level: "high", ts: iso(Date.now() + 1000) }],
    market: dataJson.market }));
  clearMemo();
  const s2 = sent.length;
  const ev2 = { waits: [], waitUntil(p) { this.waits.push(p); } };
  await worker.scheduled({}, env, ev2);
  await Promise.all(ev2.waits);
  const got = sent.slice(s2);
  const en = got.filter((m) => String(m.chat_id) === "779").map((m) => m.text).join("\n");
  const ru = got.filter((m) => String(m.chat_id) === String(RU)).map((m) => m.text).join("\n");
  assert.match(en, /A story with the word «Fed»/);
  assert.match(en, /Fed unexpectedly cuts rates/);
  assert.match(ru, /Новость по слову «ФРС»/);
  assert.match(ru, /ФРС неожиданно снизила ставку/);
  assert.ok(!/Brent/.test(en), "the oil move is not sent twice in a day");
  a = JSON.parse(await env.SUBS.get("a:779"));
  const id = a.list.find((x) => x.s === "BTC").id;
  out = await cb("adel:" + id, 779);
  assert.match(texts(out), /deleted/);
});

await test("bot: screener, map, earnings, rates, WIRP, help (English)", async () => {
  let out = await msg("/eqs"); noErrors(out); assert.ok(buttons(out).some((b) => b.callback_data === "eqs:div" && b.text === "🏦 Dividend payers"));
  out = await cb("eqs:div"); noErrors(out); assert.match(texts(out), /1\. <b>XOM/);
  out = await msg("/eqs gainers"); assert.match(texts(out), /1\. <b>NVDA/);
  out = await msg("/eqs лидеры"); assert.match(texts(out), /1\. <b>NVDA/);
  out = await msg("/map"); noErrors(out); assert.match(texts(out), /Technology \+1\.90%/);
  out = await msg("/earnings"); noErrors(out); assert.match(texts(out), /AAPL<\/b> Apple/); assert.match(texts(out), /EPS est\. \$2\.02/);
  out = await msg("/rates"); noErrors(out); assert.match(texts(out), /United States/); assert.match(texts(out), /10Y <b>5\.19%<\/b> \(−9\)/);
  assert.match(texts(out), /10Y−2Y spread: 37/);
  out = await msg("/cb"); noErrors(out); assert.match(texts(out), /Bank of Russia: <b>14\.00%<\/b> <i>\(was 15\.00%, since 12 Sep 2026/);
  out = await msg("/wirp"); noErrors(out); assert.match(texts(out), /hike: 50%/);
  out = await msg("/help"); assert.match(texts(out), /\/alert AAPL > 200/); assert.match(texts(out), /\/lang ru/);
  out = await msg("/markets"); assert.match(texts(out), /Gold: <b>\$4,012<\/b> \+0\.4%/); assert.match(texts(out), /Brent crude: <b>\$80\.10<\/b>/);
  out = await msg("/nonsense"); assert.match(texts(out), /I don't know that command/);
});

await test("bot: a ticker as a plain message", async () => {
  let out = await msg("AAPL");
  assert.match(texts(out), /Apple Inc/);
  out = await msg("oil");
  assert.match(texts(out), /Brent/);
  out = await msg("нефть", RU);
  assert.match(texts(out), /Нефть Brent/);
  out = await msg("hi");
  assert.equal(texts(out), "I send economic news on my own.");
});

await test("bot: no usage hints in any language, only /help and /menu list commands", async () => {
  const hint = /(^|[\s(«:：])\/[a-z]{2,}/m;
  const ids = { en: 5601, ru: 5602, zh: 5603, ar: 5604 };
  for (const [lang, id] of Object.entries(ids)) {
    await msg("/lang " + lang, id);
    for (const c of ["/start", "/lang " + lang, "/q", "/chart", "/des", "/fa", "/buy", "/sell AAPL", "/watch", "/port",
      "/alert", "/alert nonsense words", "/alert del 99", "/alerts", "/macro", "/calendar", "/trades", "/earnings", "/stop",
      "hi", "/nonsense"]) {
      const out = texts(await msg(c, id));
      assert.ok(out.length > 0, lang + " " + c + " answers");
      assert.ok(!hint.test(out), lang + " " + c + " → " + out);
    }
    assert.match(texts(await msg("/help", id)), hint, lang + ": /help still lists the commands");
    assert.match(texts(await msg("/menu", id)), hint, lang + ": /menu still lists the commands");
  }
  assert.equal(texts(await msg("/q", ids.ru)), "Нужен тикер.");
  assert.equal(texts(await msg("/buy", ids.ru)), "Нужны тикер и количество.");
  assert.match(texts(await msg("/alert", ids.en)), /No alerts/, "/alert alone shows the alerts");
});

await test("replies from data.json: news and markets texts", () => {
  const en = newsText(dataJson, "en"), ru = newsText(dataJson, "ru");
  assert.match(en, /Reuters · \d\d:\d\d · #Fed #rates/);
  assert.match(ru, /#ФРС #ставки/);
  assert.match(marketsText(dataJson, "ru"), /Золото: <b>\$4\u202f012<\/b> \+0,4%/);
});

await test("/api/me: owner sign-in, watchlist, portfolio, alerts, errors in the asked language", async () => {
  let r = await api("/api/me");
  assert.equal(r.json.ok, false);
  assert.equal(r.json.error, "Not signed in.");
  r = await api("/api/me?lang=ru");
  assert.equal(r.json.error, "Вход не выполнен.");
  const H = { "X-Owner-Key": PW, "Content-Type": "application/json" };
  r = await api("/api/me", H);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.id, OWNER);
  r = await api("/api/me", H, "POST", { w: ["aapl", "btc", "aapl"], p: [{ s: "NVDA", q: 3, c: 200 }] });
  assert.deepEqual(r.json.w, ["AAPL", "BTC"]);
  r = await api("/api/me", H, "POST", { op: "alert_add", text: "NVDA > 500" });
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(r.json.alerts.length, 1);
  r = await api("/api/me", H, "POST", { op: "alert_add", text: "???" });
  assert.equal(r.json.error, "Didn't understand the alert.");
  r = await api("/api/me", H, "POST", { op: "alert_del", id: (await api("/api/me", H)).json.alerts[0].id });
  assert.equal(r.json.alerts.length, 0);
  r = await api("/api/me", { "X-Owner-Key": "wrong" });
  assert.equal(r.json.ok, false);
});

await test("/api/me: sign-in with the Telegram signature", async () => {
  const user = JSON.stringify({ id: 4242, first_name: "Ann" });
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: "q1", user };
  const check = Object.keys(fields).sort().map((k) => k + "=" + fields[k]).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(TOKEN).digest();
  const hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
  const init = new URLSearchParams({ ...fields, hash }).toString();
  let r = await api("/api/me", { "X-Tg-Init": init, "Content-Type": "application/json" }, "POST", { w: ["TSLA"] });
  assert.equal(r.json.id, "4242");
  assert.deepEqual(r.json.w, ["TSLA"]);
  r = await api("/api/me", { "X-Tg-Init": init.replace(/hash=[^&]+/, "hash=00") });
  assert.equal(r.json.ok, false);
});

function signedInit(id, ageSeconds) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000) - ageSeconds), query_id: "q" + id, user: JSON.stringify({ id, first_name: "U" }) };
  const check = Object.keys(fields).sort().map((k) => k + "=" + fields[k]).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(TOKEN).digest();
  return new URLSearchParams({ ...fields, hash: crypto.createHmac("sha256", secret).update(check).digest("hex") }).toString();
}

await test("/api/me: a Telegram signature is accepted for a day only", async () => {
  let r = await api("/api/me", { "X-Tg-Init": signedInit(5151, 3600) });
  assert.equal(r.json.id, "5151");
  r = await api("/api/me", { "X-Tg-Init": signedInit(5151, TG_INIT_TTL + 60) });
  assert.equal(r.json.ok, false, "an old signature is refused");
});

await test("/api/me: an old password kept by a terminal tab does not lock the owner out", async () => {
  for (let i = 0; i < LOGIN_MAX * 3; i++) {
    assert.equal((await api("/api/me", { "X-Owner-Key": "old-password", "CF-Connecting-IP": "192.0.2.5" })).json.ok, false);
  }
  assert.equal(await env.SUBS.get("lock:192.0.2.5"), null, "the same wrong password again is not a new guess");
  assert.equal((await api("/api/me", { "X-Owner-Key": PW, "CF-Connecting-IP": "192.0.2.5" })).json.id, OWNER,
    "the new password works from the same address");
});

await test("/api/me: the owner password is locked after too many wrong guesses from one address", async () => {
  const from = (ip, pass) => api("/api/me", { "X-Owner-Key": pass, "CF-Connecting-IP": ip });
  const puts = env.SUBS.puts;
  for (let i = 0; i < LOGIN_MAX - 1; i++) assert.equal((await from("203.0.113.7", "guess" + i)).json.ok, false);
  assert.equal(env.SUBS.puts, puts, "wrong guesses below the limit cost no KV writes");
  assert.equal((await from("203.0.113.7", PW)).json.ok, true, "the right password still works below the limit");
  for (let i = 0; i < LOGIN_MAX; i++) await from("203.0.113.7", "guess" + i);
  assert.ok(await env.SUBS.get("lock:203.0.113.7"), "the lock is stored for every copy of the server");
  assert.equal((await from("203.0.113.7", PW)).json.ok, false, "locked: even the right password is refused");
  assert.equal((await from("198.51.100.1", PW)).json.id, OWNER, "other addresses are not affected");
  assert.equal((await api("/api/me", { "X-Tg-Init": signedInit(Number(OWNER), 60), "CF-Connecting-IP": "203.0.113.7" })).json.id, OWNER,
    "the Telegram sign-in still works from the locked address");
});

await test("watchdog: the owner hears when the news bot goes quiet and when it is back", async () => {
  const e = { ...env, SUBS: new KV() };
  await setLang(e, OWNER, "en");
  const live = (minsAgo) => e.SUBS.put("live", JSON.stringify({ updated: new Date(Date.now() - minsAgo * 60000).toISOString(), news: [], market: [] }));
  assert.deepEqual(await watchBot(e), { skipped: true }, "no feed yet — nothing to say");
  await live(5);
  let start = sent.length, puts = e.SUBS.puts;
  assert.equal((await watchBot(e)).ok, true);
  assert.equal(sent.length, start); assert.equal(e.SUBS.puts, puts, "a normal check sends and writes nothing");
  await live(90);
  assert.equal((await watchBot(e)).down, true);
  let got = sent.slice(start);
  assert.equal(got.length, 1);
  assert.equal(String(got[0].chat_id), OWNER);
  assert.match(got[0].text, /gone quiet.*90 min.*did not restart by itself/s);
  assert.match(got[0].text, /GitHub → Actions → Economic news \(or the server it runs on\)/, "no repository known: plain words");
  start = sent.length; puts = e.SUBS.puts;
  await watchBot(e);
  assert.equal(sent.length, start, "one message per outage");
  assert.equal(e.SUBS.puts, puts);
  await live(0);
  assert.equal((await watchBot(e)).back, true);
  assert.match(sent[sent.length - 1].text, /is back<\/b> after 90 min/);
  assert.equal(await e.SUBS.get("bot_down"), null);
  await setLang(e, OWNER, "ru");
  await live(120);
  await watchBot(e);
  assert.match(sent[sent.length - 1].text, /Бот новостей молчит<\/b>: нет обновлений 120 мин/, "in the owner's language");
  assert.equal((await watchBot({ ...e, BOT_STALE_MINUTES: "180" })).back, true, "the limit can be raised");
  await setLang(e, OWNER, "en");
  await live(75);
  await watchBot({ ...e, GITHUB_REPO: "someone/econnews" });
  assert.match(sent[sent.length - 1].text, /<a href="https:\/\/github\.com\/someone\/econnews\/actions\/workflows\/news\.yml">/);
  await live(0);
  await watchBot(e);
  await live(75);
  await watchBot({ ...e, PAGES_URL: "https://venerablesoul.github.io/econnews/" });
  assert.match(sent[sent.length - 1].text, /github\.com\/venerablesoul\/econnews\/actions\/workflows\/news\.yml/);
  await live(0);
  await watchBot(e);
  await live(75);
  await watchBot({ ...e, GITHUB_REPO: "bad repo <x>" });
  assert.ok(!/<a href/.test(sent[sent.length - 1].text), "an odd value is not put into a link");
});

await test("live feed: accepted with the key and served", async () => {
  const key = crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex");
  let r = await api("/sync/live", { Authorization: "Bearer nope" }, "POST", { news: [] });
  assert.equal(r.status, 403);
  r = await api("/sync/live", { Authorization: "Bearer " + key, "Content-Type": "application/json" }, "POST",
    { updated: "2099-01-01T00:00:00Z", news: [{ title: "Fresh story", ts: "2099-01-01T00:00:00Z", level: "high", sources: ["X"] }], market: [] });
  assert.equal(r.json.ok, true);
  clearMemo();
  r = await api("/api/live");
  assert.equal(r.json.news[0].title, "Fresh story");
});

await test("/api/company: live fallbacks for a company without deep files (dividends, filings, IV30)", async () => {
  const r = await api("/api/company?s=XOM&parts=co,dvd,cf,opt,rv");
  const c = r.json;
  assert.equal(c.co, undefined);
  assert.deepEqual(c.dvd.hist[0], ["2026-08-06", 0.99]);
  assert.deepEqual(c.dvd.splits[0], ["2001-09-09", "2:1"]);
  assert.deepEqual(c.cf.map((f) => f.type), ["10-Q", "8-K"], "Form 4 (insider trades) is left to HDS");
  assert.equal(c.opt.lite, true);
  assert.equal(c.opt.iv30, 24.4);
  assert.deepEqual(c.rv.rows.map((r) => r.s), ["XOM"], "no peers in the list and alone in its sector");
  assert.deepEqual(c.errors, []);
});

await test("bot (English): deep company functions EE ANR HDS SI DVD CF MGMT RV OMON", async () => {
  let out = await msg("/des AAPL"); noErrors(out);
  assert.match(texts(out), /American multinational technology company/);
  assert.match(texts(out), /Employees: 150,000/);
  assert.match(texts(out), /Price target: <b>\$329\.38<\/b> \(\$215 – \$405\) · −4\.0% from now/);
  for (const cbk of ["ee:AAPL", "hds:AAPL", "dvd:AAPL", "omon:AAPL", "rv:AAPL", "cf:AAPL"]) assert.ok(buttons(out).some((b) => b.callback_data === cbk), cbk);
  out = await msg("/ee AAPL"); noErrors(out);
  assert.match(texts(out), /Current quarter<\/b> \(to 30 Sep 2026\)\nEPS \$1\.98 \(1\.93–2\.07\) · \+6\.9% y\/y/);
  assert.match(texts(out), /Next report: <b>2 Nov 2026<\/b>/);
  assert.match(texts(out), /30 Jun 2026: \$2\.02 vs \$1\.89 · \+6\.7%/);
  out = await msg("/anr AAPL"); noErrors(out);
  assert.match(texts(out), /mean <b>\$329\.38<\/b>, median \$340\.00/);
  assert.match(texts(out), /12 Oct <b>JP Morgan<\/b>: ▪️ maintained Overweight · target \$360 \(was \$340\)/);
  out = await cb("hds:AAPL"); noErrors(out);
  assert.match(texts(out), /Insiders <b>1\.6%<\/b> · institutions <b>66\.3%<\/b> \(7,697\)/);
  assert.match(texts(out), /Blackrock Inc\.: 7\.97% · \$399B · \+1\.6%/);
  assert.match(texts(out), /Vanguard Total Stock Market Index Fund: 3\.19%/);
  assert.match(texts(out), /Cook Tim/);
  out = await cb("si:AAPL"); noErrors(out);
  assert.match(texts(out), /Short: <b>120,763,539 shares<\/b> on 30 Sep 2026/);
  assert.match(texts(out), /Before: 128,753,092 on 15 Sep 2026 \(−6\.2%\)/);
  out = await msg("/dvd AAPL"); noErrors(out);
  assert.match(texts(out), /Annual: <b>\$1\.05<\/b> · yield 0\.32% · payout 12%/);
  assert.match(texts(out), /10 Aug 2026: \$0\.27/);
  assert.match(texts(out), /Splits: 4:1 \(31 Aug 2020\)/);
  out = await msg("/dvd XOM"); noErrors(out); assert.match(texts(out), /6 Aug 2026: \$0\.99/);
  out = await msg("/cf AAPL"); noErrors(out); assert.match(texts(out), /<b>10-Q<\/b> — quarterly report/);
  out = await msg("/mgmt AAPL"); noErrors(out); assert.match(texts(out), /<b>Mr\. Timothy D\. Cook<\/b>, 64\nExecutive Chairman of the Board · pay \$16\.8M/);
  out = await msg("/rv AAPL"); noErrors(out); assert.match(texts(out), /AAPL +38\.8/); assert.match(texts(out), /Median/);
  out = await msg("/omon AAPL"); noErrors(out);
  assert.match(texts(out), /IV30 <b>26\.2%<\/b>/);
  assert.match(texts(out), /16 Oct \(1d\): IV \d+\.\d% · ±\$\d/);
  out = await msg("/omon XOM"); noErrors(out); assert.match(texts(out), /only the IV30/i);
  out = await msg("/ee XOM"); noErrors(out); assert.match(texts(out), /No detailed data for XOM yet/);
  out = await msg("/dvd SBER"); noErrors(out); assert.match(texts(out), /Moscow Exchange shares are not in the free data/);
});

await test("news on/off button: subscriber and owner", async () => {
  const has = (out, d) => buttons(out).some((b) => b.callback_data === d);
  let out = await msg("/start", 777);
  assert.ok(has(out, "news:off"), "after /start the button offers to turn news off");
  out = await cb("news:off", 777);
  assert.equal(await env.SUBS.get("u:777"), null);
  assert.match(texts(out), /News is off/);
  let r = await api("/subs", { Authorization: "Bearer " + crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex") });
  assert.ok(!r.json.ids.includes("777"));
  out = await msg("/help", 777);
  assert.ok(has(out, "news:on"), "when off, the button offers to turn news on");
  out = await cb("news:on", 777);
  assert.notEqual(await env.SUBS.get("u:777"), null);
  assert.match(texts(out), /News is on/);
  out = await cb("news:off", Number(OWNER));
  r = await api("/subs", { Authorization: "Bearer " + crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex") });
  assert.equal(r.json.owner_off, true);
  await cb("news:on", Number(OWNER));
  r = await api("/subs", { Authorization: "Bearer " + crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex") });
  assert.equal(r.json.owner_off, false);
  await msg("/stop", Number(OWNER));
  r = await api("/subs", { Authorization: "Bearer " + crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex") });
  assert.equal(r.json.owner_off, true);
  await msg("/start", Number(OWNER));
  r = await api("/subs", { Authorization: "Bearer " + crypto.createHash("sha256").update("econnews-sync:" + TOKEN).digest("hex") });
  assert.equal(r.json.owner_off, false);
});

await test("main menu button on news replies", async () => {
  let out = await msg("/news", 777);
  assert.ok(buttons(out).some((b) => b.callback_data === "menu"));
  out = await cb("menu", 777);
  assert.ok(buttons(out).some((b) => b.callback_data === "news"), "the menu has the full button set");
  noErrors(out);
});

await test("bot (English): macro, IPO, Moscow Exchange", async () => {
  let out = await msg("/macro"); noErrors(out);
  assert.match(texts(out), /United States: GDP 2\.0 \/ 2\.1 · CPI 2\.8 \/ 2\.4/);
  out = await msg("/macro RU"); noErrors(out); assert.match(texts(out), /<b>Russia<\/b>/); assert.match(texts(out), /GDP growth, %\s+5\.7/);
  out = await msg("/ipo"); noErrors(out); assert.match(texts(out), /CTY · CITY THERAPEUTICS, INC\.\n\$17\.00-19\.00 · 9,722,222 shares/);
  out = await msg("/moex"); noErrors(out);
  assert.match(texts(out), /Moscow Exchange today<\/b> · 14:05 MSK/);
  assert.match(texts(out), /Real Estate \+3\.10%/);
  assert.match(texts(out), /Gainers:<\/b> PIK \+3\.1%/);
});

await test("bot (Russian): the new functions speak Russian", async () => {
  await msg("/lang ru", RU);
  let out = await msg("/des AAPL", RU);
  assert.match(texts(out), /американская корпорация/);
  assert.match(texts(out), /Целевая цена: <b>\$329,38<\/b>/);
  assert.ok(buttons(out).some((b) => b.text === "EE прогнозы"));
  out = await msg("/ee AAPL", RU); noErrors(out); assert.match(texts(out), /Текущий квартал<\/b> \(до 30\.09\.2026\)/); assert.match(texts(out), /г\/г/);
  out = await msg("/hds AAPL", RU); noErrors(out); assert.match(texts(out), /Инсайдеры <b>1,6%<\/b> · институционалы <b>66,3%<\/b>/);
  out = await msg("/si AAPL", RU); noErrors(out); assert.match(texts(out), /В шорте: <b>120 763 539 акций<\/b>/);
  out = await msg("/dvd AAPL", RU); noErrors(out); assert.match(texts(out), /Отсечка 10\.08\.2026 · выплата 13\.08\.2026/);
  out = await msg("/cf AAPL", RU); noErrors(out); assert.match(texts(out), /квартальный отчёт/);
  out = await msg("/omon AAPL", RU); noErrors(out); assert.match(texts(out), /Пут\/колл/);
  out = await msg("/rv AAPL", RU); noErrors(out); assert.match(texts(out), /Медиана/);
  out = await msg("/macro", RU); noErrors(out); assert.match(texts(out), /США: ВВП 2,0 \/ 2,1 · ИПЦ 2,8 \/ 2,4/);
  out = await msg("/macro Россия", RU); noErrors(out); assert.match(texts(out), /Рост ВВП, %\s+5,7/);
  out = await msg("/ipo", RU); noErrors(out); assert.match(texts(out), /ожидается/);
  out = await msg("/moex", RU); noErrors(out); assert.match(texts(out), /Недвижимость \+3,10%/); assert.match(texts(out), /ПИК ао \+3,1%/);
  out = await msg("/ee XOM", RU); noErrors(out); assert.match(texts(out), /Подробных данных по XOM пока нет/);
});

await test("morning note: watchlist companies reporting today or tomorrow, once a day, in each person's language", async () => {
  const { watchReminders } = await import("../worker/src/botcmd.js");
  const earn = stocksJson.earnings[0];
  const day = new Date(Date.parse(earn.d + "T06:05:00Z") - 864e5);
  await env.SUBS.put("p:701", JSON.stringify({ w: ["AAPL", "BTC"], p: [] }));
  await env.SUBS.put("p:702", JSON.stringify({ w: ["XOM"], p: [] }));
  await env.SUBS.put("p:703", JSON.stringify({ w: ["AAPL"], p: [] }));
  await env.SUBS.put("l:703", "ru");
  assert.deepEqual(await watchReminders(env, new Date(day.getTime() - 3600e3)), { skipped: true }, "only at 09:00 MSK");
  const start = sent.length;
  const r = await watchReminders(env, day);
  const out = sent.slice(start).filter((m) => ["701", "702", "703"].includes(String(m.chat_id)));
  assert.equal(r.sent, sent.length - start, "other test chats with AAPL in their watchlist get it too");
  assert.deepEqual(out.map((m) => String(m.chat_id)).sort(), ["701", "703"]);
  assert.match(out.find((m) => String(m.chat_id) === "701").text, /<b>AAPL<\/b> Apple reports tomorrow after the close · EPS estimate \$2\.02/);
  assert.match(out.find((m) => String(m.chat_id) === "703").text, /отчитывается завтра/);
  assert.deepEqual(await watchReminders(env, new Date(day.getTime() + 600e3)), { done: true }, "once a day");
  for (const k of ["p:701", "p:702", "p:703", "l:703"]) await env.SUBS.delete(k);
});

await test("/api/ipo and intraday history (1D, 5D)", async () => {
  const r = await api("/api/ipo");
  assert.equal(r.json.ipo[0].symbol, "CTY", "upcoming first (Finnhub)");
  assert.deepEqual(r.json.ipo.map((x) => x.status), ["expected", "priced", "filed"], "then recently priced and filed (Nasdaq file)");
  assert.equal(r.json.source, "Nasdaq + Finnhub");
  const h = await api("/api/history?s=AAPL&r=1d");
  assert.equal(h.json.range, "1d");
  assert.ok(calls.some((u) => /chart\/AAPL\?range=1d&interval=5m/.test(u)), "5-minute bars");
  const b = await api("/api/history?s=BTC&r=5d");
  assert.equal(b.json.range, "5d");
  assert.ok(calls.some((u) => /klines\?symbol=BTCUSDT&interval=30m&limit=240/.test(u)), "30-minute bars");
  clearMemo();
  flags.failBinance = true; flags.failYahoo = true;
  const c = await api("/api/history?s=BTC&r=5d");
  flags.failBinance = false; flags.failYahoo = false;
  assert.equal(c.json.c.length, 120, "without Binance: hourly bars from Coinbase");
  assert.equal(c.json.src, "coinbase");
  const out = await msg("/chart AAPL 1d"); noErrors(out);
  assert.match(texts(out), /1 day/);
});

await test("/api/ipo without Finnhub and without the file; the bot's /ipo shows recently priced deals", async () => {
  clearMemo();
  flags.failFinnhubIpo = true;
  const r = await api("/api/ipo");
  assert.deepEqual(r.json.ipo.map((x) => x.symbol), ["IAM", null], "the Nasdaq file alone");
  let out = await msg("/ipo"); noErrors(out);
  assert.match(texts(out), /No IPOs in the next 30 days[\s\S]*Recently priced[\s\S]*IAM · Iambic Therapeutics/);
  clearMemo();
  flags.noIpoFile = true;
  const e = await api("/api/ipo");
  assert.equal(e.json.ok, false);
  assert.match(e.json.error, /IPO calendar/);
  flags.failFinnhubIpo = false; flags.noIpoFile = false;
  clearMemo();
});

await test("/api/corr: one request for the matrix; returns on common trading days", async () => {
  const { corrPair } = await import("../worker/src/market.js");
  const a = {}, b = {};
  let pa = 100, pb = 50;
  for (let i = 0; i < 60; i++) {
    const d = new Date(Date.UTC(2026, 0, 1) + i * 864e5), day = d.toISOString().slice(0, 10), wd = d.getUTCDay();
    pa *= 1 + Math.sin(i * 1.7) * 0.02;
    a[day] = pa;
    if (wd !== 0 && wd !== 6) b[day] = pa / 2;
  }
  const p = corrPair(a, b);
  assert.equal(p.r, 1, "identical prices on common days correlate exactly");
  assert.ok(p.n > 35);
  const r = await api("/api/corr?s=" + encodeURIComponent("AAPL,BTC,gold,NOPE!!") + "&r=1y");
  assert.equal(r.json.ok, true);
  assert.deepEqual(r.json.syms, ["AAPL", "BTC", "gold"]);
  assert.equal(r.json.m.length, 3);
  assert.equal(r.json.m[0][0], 1);
  assert.equal(r.json.m[0][1], r.json.m[1][0], "symmetric");
  assert.deepEqual(r.json.bad.map((x) => x.s), ["NOPE!!"]);
  const few = await api("/api/corr?s=AAPL");
  assert.equal(few.status, 400);
});

await test("/api/geo: only the listed sources, JSON passed through; /api/perf: returns over periods", async () => {
  const ok = await api("/api/geo?u=" + encodeURIComponent("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson"));
  assert.equal(ok.status, 200);
  assert.ok(Array.isArray(ok.json.features) && ok.json.features.length > 0);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), "*");
  const hol = await api("/api/geo?u=" + encodeURIComponent("https://date.nager.at/api/v3/PublicHolidays/2026/RU"));
  assert.ok(Array.isArray(hol.json) && hol.json.some((x) => x.date.endsWith("-11-04")), JSON.stringify(hol.json).slice(0, 200));
  for (const bad of ["https://evil.example.com/x.json", "http://earthquake.usgs.gov/x", "file:///etc/passwd", "not a url", "https://gdacs.org/redir-evil"]) {
    const r = await api("/api/geo?u=" + encodeURIComponent(bad));
    assert.equal(r.json.ok, false, bad);
  }
  const redir = await api("/api/geo?u=" + encodeURIComponent("https://gdacs.org/redir-ok"));
  assert.ok(Array.isArray(redir.json.features), "a redirect to a listed source is followed");
  const { returnsFrom } = await import("../worker/src/extra.js");
  const day = 86400, t1 = Date.UTC(2026, 9, 21) / 1000, t = [], c = [];
  for (let i = 400; i >= 0; i--) { t.push(t1 - i * day); c.push(100 + (400 - i) * 0.25); }
  const r = returnsFrom({ t, c });
  assert.equal(r["1d"], Math.round((200 / 199.75 - 1) * 1e4) / 100);
  assert.ok(r["1y"] > 50 && r["1y"] < 100, "a year: " + r["1y"]);
  assert.ok(r.ytd > 0 && r.mtd > 0 && r.qtd >= r.mtd);
  const perf = await api("/api/perf?s=AAPL,ZZZZ!!");
  assert.equal(perf.json.ok, true);
  const a = perf.json.rows.find((x) => x.s === "AAPL");
  assert.ok(a && a.r && typeof a.r["1d"] === "number", JSON.stringify(a));
  assert.ok(perf.json.rows.find((x) => x.s === "ZZZZ!!").error);
  const fut = await api("/api/perf?s=ES=F,EURUSD=X,^GSPC");
  for (const s of ["ES=F", "EURUSD=X", "^GSPC"]) {
    const r = fut.json.rows.find((x) => x.s === s);
    assert.ok(r && !r.error && r.px > 0 && r.r && typeof r.r["1d"] === "number", s + " " + JSON.stringify(r));
  }
  const fh = await api("/api/history?s=CL%3DF&r=1y");
  assert.equal(fh.json.ok, true);
  assert.equal(fh.json.kind, "yf");
  assert.ok(fh.json.c.length > 100);
});

await test("/api/perf: a stale answer at once, refreshed in the background; Yahoo parts and hosts asked together", async () => {
  const list = "ES=F,EURUSD=X,^GSPC";
  const first = await api("/api/perf?s=" + list);
  assert.equal(first.json.ok, true);
  assert.ok(!first.json.stale);
  const key = "perf:" + list;
  memo[key].at -= 3600e3;
  memo[key].value = { ...memo[key].value, updated: new Date(Date.now() - 3600e3).toISOString() };
  const waits = ctx.waits.length, before = calls.length, t0 = Date.now();
  const again = await api("/api/perf?s=" + list);
  assert.ok(Date.now() - t0 < 200, "the old answer comes at once");
  assert.equal(again.json.stale, true);
  assert.ok(ctx.waits.length > waits, "the refresh runs in the background");
  await Promise.all(ctx.waits.slice(waits));
  assert.ok(calls.slice(before).some((u) => u.includes("/spark")), "Yahoo was asked again");
  const fresh = await api("/api/perf?s=" + list);
  assert.ok(!fresh.json.stale && Date.now() - Date.parse(fresh.json.updated) < 60e3, JSON.stringify(fresh.json).slice(0, 200));
  memo[key].at -= 7 * 3600e3;
  memo[key].value = { ...memo[key].value, updated: new Date(Date.now() - 7 * 3600e3).toISOString() };
  const old = await api("/api/perf?s=" + list);
  assert.ok(!old.json.stale, "too old to show: computed anew");
  clearMemo();
  const n0 = calls.length;
  const many = Array.from({ length: 40 }, (_, i) => (i < 8 ? ["^GSPC", "^GDAXI", "GC=F", "EURUSD=X", "^TNX", "JPY=X", "GBPUSD=X", "CNY=X"][i] : "T" + i + "=F")).join(",");
  await api("/api/perf?s=" + encodeURIComponent(many));
  const sp = calls.slice(n0).filter((u) => u.includes("/spark") && u.includes("interval=1d"));
  assert.ok(sp.some((u) => u.includes("query1") && u.includes("/v7/")) && sp.some((u) => u.includes("query2") && u.includes("/v8/")), sp.join("\n"));
  assert.equal(sp.length, 4, "two parts of 20, both hosts each: " + sp.length);
});

await test("returns over periods: the bot's file (perf.py) and the server give the same numbers", async () => {
  const { returnsFrom } = await import("../worker/src/extra.js");
  const { execFileSync } = await import("node:child_process");
  const day = 86400, cases = [];
  for (const [end, n, step, wn] of [[Date.UTC(2026, 11, 4, 21), 260, 0.37, 262], [Date.UTC(2026, 0, 2, 21), 250, -0.11, 140], [Date.UTC(2026, 6, 1, 13, 30), 5, 1.5, 0],
    [Date.UTC(2026, 9, 30, 20), 300, 0.05, 30]]) {
    const t = [], c = [], wt = [], wc = [];
    for (let i = n - 1; i >= 0; i--) { const k = n - 1 - i; t.push(end / 1000 - Math.round(i * 1.4) * day); c.push(Math.round((100 + k * step + Math.sin(k) * 3) * 1e4) / 1e4); }
    for (let i = wn - 1; i >= 0; i--) { wt.push(end / 1000 - i * 7 * day - 3 * day); wc.push(Math.round((80 + (wn - i) * 0.4 + Math.cos(i) * 2) * 1e4) / 1e4); }
    cases.push({ d: { t, c }, w: wn ? { t: wt, c: wc } : null });
  }
  const js = cases.map((x) => returnsFrom(x.d, x.w || undefined));
  const py = JSON.parse(execFileSync("python3", ["-c", "import json, sys; sys.path.insert(0, '.'); import perf; " +
    "print(json.dumps([perf.returns_from(x['d'], x['w']) for x in json.load(sys.stdin)]))"], { input: JSON.stringify(cases), cwd: new URL("..", import.meta.url).pathname }).toString());
  assert.deepEqual(py, JSON.parse(JSON.stringify(js)));
  assert.ok(js[0]["5y"] != null && js[0]["3y"] != null && js[1]["ytd"] != null && js[2]["1y"] == null, JSON.stringify(js));
});

await test("/api/search: markets, coins and Finnhub symbol search", async () => {
  const a = await api("/api/search?q=app");
  assert.equal(a.json.ok, true);
  assert.ok(a.json.rows.some((r) => r.s === "AAPL" && /APPLE/.test(r.n)), JSON.stringify(a.json));
  const g = await api("/api/search?q=gold");
  assert.ok(g.json.rows.some((r) => r.s === "Золото" && r.type === "market"), JSON.stringify(g.json));
  const b = await api("/api/search?q=BT");
  assert.ok(b.json.rows.some((r) => r.s === "BTC" && r.type === "crypto"), JSON.stringify(b.json));
  const e = await api("/api/search?q=");
  assert.deepEqual(e.json.rows, []);
});

await test("terminal service worker: every file is checked with the server, never a 10-minute-old browser copy", async () => {
  const vm = await import("node:vm");
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../docs/terminal/sw.js", import.meta.url), "utf8");
  const handlers = {}, fetched = [], stored = new Map(), added = [];
  const cache = { put: async (r, res) => { stored.set(r.url, res); }, addAll: async (reqs) => { added.push(...reqs); } };
  const sandbox = {
    self: { addEventListener: (t, f) => { handlers[t] = f; }, registration: { scope: "https://x.github.io/econnews/terminal/" },
            skipWaiting: () => {}, clients: { claim: () => {} } },
    location: new URL("https://x.github.io/econnews/terminal/sw.js"),
    caches: { open: async () => cache, keys: async () => [], delete: async () => true,
              match: async (r) => stored.get(typeof r === "string" ? r : r.url) },
    fetch: async (r) => { fetched.push(r); return new Response("new", { status: 200 }); },
    Request: class extends Request { constructor(u, o) { super(typeof u === "string" ? new URL(u, "https://x.github.io/econnews/terminal/sw.js").href : u, o); } },
    Response, URL, Promise, setTimeout, clearTimeout,
  };
  vm.runInNewContext(src, sandbox);
  let waits = [];
  await handlers.install({ waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.ok(added.length >= 10 && added.every((r) => r.cache === "reload"), "the shell is cached straight from the server");
  for (const [url, mode] of [["https://x.github.io/econnews/terminal/i18n.js", "no-cors"],
                             ["https://x.github.io/econnews/terminal/?lang=zh", "navigate"]]) {
    fetched.length = 0;
    let answer = null;
    const req = { method: "GET", url, mode, headers: new Headers(), clone() { return this; } };
    handlers.fetch({ request: mode === "navigate" ? req : new Request(url), respondWith: (p) => { answer = p; }, waitUntil: () => {} });
    const res = await answer;
    assert.equal(await res.text(), "new");
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].cache, "no-cache", url);
    assert.equal(fetched[0].url, url);
  }
});

await test("bot: the nine new functions answer in four languages with a terminal button", async () => {
  const cases = [["/fwcv", /5Y5Y <b>[\d.]+%<\/b>/, "FWCV"], ["/frd EURUSD", /EUR\/USD/, "FRD"], ["/ccrv", /WTI/, "CCRV"], ["/hivg", /VIX/, "HIVG"],
    ["/oecd", /G20/, "OECD"], ["/ddis", /\$32\.\d+T/, "DDIS"], ["/wbi", /TIPS/, "WBI"], ["/cbq DE", /ECB|ЕЦБ|欧洲央行|المركزي الأوروبي/, "CBQ"], ["/emi", /NYSE/, "EMI"]];
  for (const [c, re, code] of cases) {
    const out = await msg(c);
    noErrors(out);
    assert.match(texts(out), re, c);
    assert.ok(buttons(out).some((b) => (b.web_app || {}).url && decodeURIComponent(b.web_app.url).includes("cmd=" + code)), c + " has a terminal button");
  }
  for (const id of [RU, 557, 558]) {
    const lang = { [RU]: "ru", 557: "zh", 558: "ar" }[id];
    await msg("/lang " + lang, id);
    for (const [c] of cases) {
      const out = await msg(c, id);
      noErrors(out);
      assert.ok(!/undefined|NaN|\[object/.test(texts(out)), lang + " " + c + ": " + texts(out).slice(0, 300));
    }
  }
  let out = await msg("/oecd", RU); assert.match(texts(out), /Германия/); assert.match(texts(out), /ОЭСР/);
  out = await msg("/frd EUR RUB", RU); assert.match(texts(out), /RUONIA/); assert.match(texts(out), /€STR/);
  out = await msg("/ccrv gold"); assert.match(texts(out), /Gold/); assert.match(texts(out), /Contango|Backwardation/);
  out = await msg("/hivg aapl"); assert.match(texts(out), /VXAPL/); assert.doesNotMatch(texts(out), /<b>VIX<\/b>/);
  out = await msg("/frd XYZ"); assert.match(texts(out), /Which pair/);
  out = await msg("/cbq ZZ"); assert.match(texts(out), /Which country/);
  out = await msg("/curv"); assert.match(texts(out), /Forward rates/);
  out = await msg("/fxip USDRUB"); assert.match(texts(out), /USD\/RUB/);
});

await test("bot and terminal compute forward rates and FX forwards the same way", async () => {
  const fs = await import("node:fs");
  const W = await import("../worker/src/world.js");
  const src = fs.readFileSync(new URL("../docs/terminal/world.js", import.meta.url), "utf8");
  const part = src.slice(src.indexOf("var PAR = "), src.indexOf("var FW_STARTS"));
  const fx = src.slice(src.indexOf("var FRD_CUR = "), src.indexOf("function pairFrom("));
  const term = new Function(part + fx + "; return {termStructure, rateCurve, rateAt, fxForward};")();
  const rates = JSON.parse(fs.readFileSync(new URL("./fixtures/world/rates.json", import.meta.url), "utf8"));
  for (const [k, c] of Object.entries(rates.curves)) {
    const a = W.termStructure(k, c), b = term.termStructure(k, c);
    for (const [s, m] of [[0, 2], [0, 10], [1, 1], [2, 1], [5, 5], [10, 10], [0, 0.25], [0.5, 0.5]]) {
      assert.equal(a.fwd(s, s + m), b.fwd(s, s + m), k + " " + s + "/" + m);
    }
  }
  for (const cur of ["USD", "EUR", "GBP", "JPY", "RUB", "CNY", "CHF"]) {
    const a = W.rateCurve(cur, rates), b = term.rateCurve(cur, rates);
    for (const t of [0, 0.1, 0.5, 1, 2, 5, 40]) assert.equal(W.rateAt(a, t), term.rateAt(b, t), cur + " " + t);
  }
  assert.equal(W.fxForward(80, 4, 16, 0.5), term.fxForward(80, 4, 16, 0.5));
  assert.equal(W.fxForward(80, 4, 16, 3), term.fxForward(80, 4, 16, 3));
  assert.deepEqual(W.pairFrom(["usd", "rub"]), ["USD", "RUB"]);
  assert.deepEqual(W.pairFrom(["GBP"]), ["GBP", "USD"]);
  assert.deepEqual(W.pairFrom([]), ["EUR", "USD"]);
  assert.equal(W.pairFrom(["EUREUR"]), null);
});

await test("the root address answers", async () => {
  const r = await api("/");
  assert.equal(r.json.ok, true);
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const freshEnv = (extra = {}) => ({ ...env, SUBS: new KV(), ...extra });
const call = async (e, path, headers = {}, method = "GET", body) => {
  const r = await worker.fetch(new Request("https://w.test" + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), e, ctx);
  return { status: r.status, json: await r.json(), headers: r.headers };
};

await test("addresses: IPv6 counts by its /64 block, IPv4 as is", async () => {
  const { ipKey } = await import("../worker/src/lib.js");
  assert.equal(ipKey("203.0.113.7"), "203.0.113.7");
  assert.equal(ipKey("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(ipKey("2001:db8:1:2::1"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:db8::5"), "2001:db8:0:0::/64");
  assert.equal(ipKey(""), "unknown");
});

await test("owner sign-in: changing addresses inside one IPv6 block does not get around the lock", async () => {
  const e = freshEnv();
  for (let i = 0; i < LOGIN_MAX; i++) {
    await call(e, "/api/me", { "X-Owner-Key": "guess" + i, "CF-Connecting-IP": "2001:db8:7:7::" + (i + 1).toString(16) });
  }
  assert.ok(await e.SUBS.get("lock:2001:db8:7:7::/64"), "the whole /64 is locked");
  assert.equal((await call(e, "/api/me", { "X-Owner-Key": PW, "CF-Connecting-IP": "2001:db8:7:7::ff" })).json.ok, false);
});

await test("owner sign-in: many wrong guesses from many addresses lock the password for everyone", async () => {
  const { LOGIN_MAX_ALL } = await import("../worker/src/lib.js");
  const fresh = await import("../worker/src/index.js?all-lock");
  const e = freshEnv();
  const go = (path, headers, method) => fresh.default.fetch(new Request("https://w.test" + path, { method, headers }), e, ctx).then((r) => r.json());
  const s = await go("/api/login", { "X-Owner-Key": PW, "CF-Connecting-IP": "192.0.2.200" }, "POST");
  assert.ok(s.ok && s.token, "a session before the attack");
  for (let i = 0; i < LOGIN_MAX_ALL; i++) await go("/api/me", { "X-Owner-Key": "g" + i, "CF-Connecting-IP": "198.18." + (i >> 8) + "." + (i & 255) });
  assert.ok(await e.SUBS.get("lock:all"), "the password is locked for every address");
  assert.equal((await go("/api/me", { "X-Owner-Key": PW, "CF-Connecting-IP": "192.0.2.201" })).ok, false, "even the right password is refused");
  assert.equal((await go("/api/me", { "X-Owner-Token": s.token })).id, OWNER, "a session made before still works");
  assert.equal((await go("/api/me", { "X-Tg-Init": signedInit(Number(OWNER), 60) })).id, OWNER, "the Telegram sign-in still works");
});

await test("owner sign-in: the password gives a signed session, and the session is not the password", async () => {
  const e = freshEnv();
  let r = await call(e, "/api/login", { "X-Owner-Key": "wrong" }, "POST");
  assert.equal(r.json.ok, false);
  assert.equal(r.json.token, undefined);
  r = await call(e, "/api/login", { "X-Owner-Key": PW }, "POST");
  assert.equal(r.json.ok, true);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const tok = r.json.token;
  assert.match(tok, /^\d{10}\.[0-9a-f]{64}$/);
  assert.ok(!tok.includes(PW));
  assert.ok(r.json.exp * 1000 > Date.now() + 29 * 86400e3);
  r = await call(e, "/api/quotes?only=stocks", { "X-Owner-Token": tok });
  assert.equal(r.json.tier, "owner");
  assert.equal((await call(e, "/api/me", { "X-Owner-Token": tok })).json.id, OWNER);
  const bad = tok.slice(0, -1) + (tok.endsWith("0") ? "1" : "0");
  assert.equal((await call(e, "/api/me", { "X-Owner-Token": bad })).json.ok, false, "a changed signature is refused");
  const longer = String(Number(tok.split(".")[0]) + 3600) + "." + tok.split(".")[1];
  assert.equal((await call(e, "/api/me", { "X-Owner-Token": longer })).json.ok, false, "the date cannot be moved");
  assert.equal((await call({ ...e, TERMINAL_PASSWORD: PW + "-new" }, "/api/me", { "X-Owner-Token": tok })).json.ok, false,
    "a new password ends the old sessions");
  const { ownerSession } = await import("../worker/src/index.js");
  const old = await ownerSession(e, Date.now() - 31 * 86400e3);
  assert.equal((await call(e, "/api/me", { "X-Owner-Token": old.token })).json.ok, false, "an expired session is refused");
  const pre = await worker.fetch(new Request("https://w.test/api/me", { method: "OPTIONS" }), e, ctx);
  assert.match(pre.headers.get("Access-Control-Allow-Headers"), /X-Owner-Token/);
});

await test("owner sign-in: a short password turns the browser sign-in off", async () => {
  const e = freshEnv({ TERMINAL_PASSWORD: "short-pass" });
  assert.equal((await call(e, "/api/login", { "X-Owner-Key": "short-pass" }, "POST")).json.ok, false);
  assert.equal((await call(e, "/api/me", { "X-Owner-Key": "short-pass" })).json.ok, false);
  assert.equal((await call(e, "/api/me", { "X-Tg-Init": signedInit(Number(OWNER), 60) })).json.id, OWNER, "Telegram still works");
});

function limiter(max) {
  const n = new Map();
  return { keys: n, async limit({ key }) { n.set(key, (n.get(key) || 0) + 1); return { success: n.get(key) <= max }; } };
}

await test("limits: a flood of messages from one person is dropped, the owner is not limited", async () => {
  const e = freshEnv({ BOT_LIMIT: limiter(5) });
  const start = sent.length;
  for (let i = 0; i < 12; i++) await handleUpdate({ message: { chat: { id: 8801, type: "private" }, from: { id: 8801 }, text: "/lang en" } }, e);
  assert.equal(sent.slice(start).filter((m) => String(m.chat_id) === "8801").length, 5, "answers stop at the limit");
  assert.ok(e.SUBS.puts <= 2, "and so do the writes");
  const s2 = sent.length;
  for (let i = 0; i < 12; i++) await handleUpdate({ message: { chat: { id: Number(OWNER), type: "private" }, from: { id: Number(OWNER) }, text: "/menu" } }, e);
  assert.equal(sent.slice(s2).length, 12);
  const s3 = sent.length;
  for (let i = 0; i < 8; i++) await handleUpdate({ callback_query: { id: "x" + i, data: "watch", from: { id: 8802 }, message: { chat: { id: 8802, type: "private" } } } }, e);
  const msgs = sent.slice(s3);
  assert.equal(msgs.filter((m) => m.method === "answerCallbackQuery").length, 8, "every button press is still acknowledged");
  assert.equal(msgs.filter((m) => m.method !== "answerCallbackQuery").length, 5);
});

await test("limits: the web API answers 429 past the limit, heavier calls have a lower one", async () => {
  const e = freshEnv({ API_LIMIT: limiter(4), HEAVY_LIMIT: limiter(2) });
  const ip = { "CF-Connecting-IP": "192.0.2.77" };
  let codes = [];
  for (let i = 0; i < 3; i++) codes.push((await call(e, "/api/company?s=AAPL&parts=des", ip)).status);
  assert.deepEqual(codes, [200, 200, 429]);
  const r = await call(e, "/api/company?s=AAPL&parts=des", ip);
  assert.equal(r.headers.get("Retry-After"), "60");
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "*");
  codes = [];
  for (let i = 0; i < 2; i++) codes.push((await call(e, "/api/live", ip)).status);
  assert.deepEqual(codes, [429, 429], "the general limit counts every call");
  assert.equal((await call(e, "/api/ping", ip)).status, 200, "the health check is never limited");
  assert.equal((await call(e, "/api/live", { "CF-Connecting-IP": "192.0.2.78" })).status, 200, "other addresses are fine");
});

await test("KV: repeating the same setting writes nothing", async () => {
  const e = freshEnv();
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/start" } }, e);
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/lang ru" } }, e);
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/watch AAPL" } }, e);
  let puts = e.SUBS.puts, dels = e.SUBS.dels || 0;
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/lang ru" } }, e);
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/watch AAPL" } }, e);
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/start" } }, e);
  assert.equal(e.SUBS.puts, puts, "same language, same list, already subscribed: no writes");
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/stop" } }, e);
  dels = e.SUBS.dels || 0;
  await handleUpdate({ message: { chat: { id: 8901, type: "private" }, from: { id: 8901 }, text: "/stop" } }, e);
  assert.equal(e.SUBS.dels || 0, dels, "already unsubscribed: no delete");
  puts = e.SUBS.puts;
  await handleUpdate({ message: { chat: { id: Number(OWNER), type: "private" }, from: { id: Number(OWNER) }, text: "/start" } }, e);
  puts = e.SUBS.puts;
  await handleUpdate({ message: { chat: { id: Number(OWNER), type: "private" }, from: { id: Number(OWNER) }, text: "/start" } }, e);
  assert.equal(e.SUBS.puts, puts, "the owner's second /start writes nothing");
});

await test("alerts: each person has their own key; many people cannot fill it for everyone", async () => {
  const U = await import("../worker/src/user.js");
  const e = freshEnv();
  for (let u = 0; u < 25; u++) for (let k = 0; k < U.MAX_ALERTS_USER; k++) await U.addAlert(e, String(9000 + u), { k: "news", kw: "w" + k });
  const mine = await U.addAlert(e, OWNER, { k: "news", kw: "fed" });
  assert.equal(mine.id, 1);
  await U.addAlert(e, "9999", { k: "news", kw: "oil" });
  await assert.rejects(U.addAlert(e, "9000", { k: "news", kw: "one more" }), /no more than 20 alerts per person/);
  assert.equal(JSON.parse(await e.SUBS.get("aidx")).length, 27);
  assert.equal(await U.deleteAlert(e, "9001", mine.id), true, "ids are per person");
  assert.equal((await U.userAlerts(e, OWNER)).length, 1, "another person's delete never touches mine");
});

await test("alerts: people adding at the same moment do not wipe each other out", async () => {
  const U = await import("../worker/src/user.js");
  const slow = new KV();
  const get = slow.get.bind(slow), put = slow.put.bind(slow);
  slow.get = async (k) => { await new Promise((r) => setTimeout(r, 3)); return get(k); };
  slow.put = async (k, v, o) => { await new Promise((r) => setTimeout(r, 3)); return put(k, v, o); };
  const e = freshEnv({ SUBS: slow });
  await Promise.all(Array.from({ length: 10 }, (_, i) => U.addAlert(e, String(7000 + i), { k: "news", kw: "kw" + i })));
  for (let i = 0; i < 10; i++) assert.equal((await U.userAlerts(e, String(7000 + i))).length, 1, "person " + i);
  const now = new Date(Date.UTC(2026, 11, 9, 10, 0, 30));
  await U.checkAlerts(e, now);
  assert.equal(JSON.parse(await e.SUBS.get("aidx")).length, 10, "the hourly check rebuilds the list of people");
});

await test("alerts: the old shared key moves to per-person keys once", async () => {
  const U = await import("../worker/src/user.js");
  const e = freshEnv();
  await e.SUBS.put("alerts", JSON.stringify({ nid: 9, news_ts: "2026-12-01T00:00:00.000Z", list: [
    { id: 3, c: "501", k: "px", s: "AAPL", op: ">", v: 1e9, t: iso(Date.now()) },
    { id: 7, c: "502", k: "news", kw: "ecb", t: iso(Date.now()) },
    { id: 8, c: "501", k: "news", kw: "fed", t: iso(Date.now()) }] }));
  assert.equal((await U.userAlerts(e, "501")).length, 2);
  assert.equal(await e.SUBS.get("alerts"), null);
  assert.deepEqual(JSON.parse(await e.SUBS.get("aidx")).sort(), ["501", "502"]);
  assert.equal(await e.SUBS.get("anews"), "2026-12-01T00:00:00.000Z");
  const next = await U.addAlert(e, "501", { k: "news", kw: "cpi" });
  assert.equal(next.id, 9, "new ids continue after the old ones");
  assert.equal(await U.deleteAlert(e, "502", 7), true);
});

await test("MOEX: only real ticker shapes reach the exchange", async () => {
  assert.equal(parseSymbol("MOEX:../../../securities/X.json?iss.only=a"), null);
  assert.equal(parseSymbol("MOEX:SBER#x"), null);
  assert.equal(parseSymbol("MOEX:SBER").key, "MOEX:SBER");
  assert.equal(parseSymbol("MOEX SU26238RMFS4").key, "MOEX:SU26238RMFS4");
  assert.equal(parseSymbol("MCX:TRNFP").key, "MOEX:TRNFP");
});

await test("buttons: a Moscow Exchange ticker keeps its MOEX: prefix", async () => {
  const { splitCallback } = await import("../worker/src/botcmd.js");
  assert.deepEqual(splitCallback("chart:MOEX:SBER:1y"), ["chart", "MOEX:SBER", "1y"]);
  assert.deepEqual(splitCallback("chart:AAPL:5y"), ["chart", "AAPL", "5y"]);
  assert.deepEqual(splitCallback("w+:MOEX:GAZP"), ["w+", "MOEX:GAZP", undefined]);
  assert.deepEqual(splitCallback("watch"), ["watch", undefined, undefined]);
  assert.deepEqual(splitCallback("adel:12"), ["adel", "12", undefined]);
  await cb("w+:MOEX:GAZP", 8701);
  assert.deepEqual(JSON.parse(await env.SUBS.get("p:8701")).w, ["MOEX:GAZP"]);
  const before = calls.length;
  await cb("chart:MOEX:SBER:1y", 8701);
  const iss = calls.slice(before).filter((u) => u.includes("moex.com"));
  assert.ok(iss.length && iss.every((u) => !/securities\/MOEX\//.test(u)), iss.join("\n"));
  assert.ok(iss.some((u) => /securities\/SBER\/candles/.test(u)), iss.join("\n"));
});

await test("memory: the in-memory cache has a ceiling", async () => {
  const { MEMO_MAX } = await import("../worker/src/lib.js");
  for (let i = 0; i < MEMO_MAX + 50; i++) await cached("t:" + i, 600, async () => i);
  assert.ok(Object.keys(memo).length <= MEMO_MAX, String(Object.keys(memo).length));
  assert.equal(await cached("t:" + (MEMO_MAX + 49), 600, async () => -1), MEMO_MAX + 49, "the newest stay");
});

await test("alternative data: every new command answers in every language, with data and no hints", async () => {
  const hint = /(^|[\s(«:：])\/[a-z]{2,}/m;
  const ids = { en: 9101, ru: 9102, zh: 9103, ar: 9104 };
  const cmds = ["/contracts", "/contracts lockheed", "/contracts LMT", "/contracts zzzqqq", "/odds", "/cot", "/cot GC", "/cot gold", "/cot XYZXYZ",
    "/grid", "/jets", "/shrt", "/shrt AAPL", "/shrt ZZZZQ", "/attn", "/tsa", "/league"];
  for (const [lang, id] of Object.entries(ids)) {
    await msg("/lang " + lang, id);
    for (const c of cmds) {
      const out = await msg(c, id);
      const text = texts(out);
      assert.ok(text.length > 0, lang + " " + c + " answers");
      assert.ok(!/undefined|NaN|\[object/.test(text), lang + " " + c + " → " + text);
      assert.ok(!hint.test(text), lang + " " + c + " → " + text);
    }
  }
  const en = async (c) => texts(await msg(c, ids.en));
  let s = await en("/contracts");
  assert.match(s, /US government contracts/);
  assert.match(s, /Obligated: <b>\$[\d.]+[MB]<\/b> · actions: \d+/);
  s = await en("/contracts csi aviation");
  assert.match(s, /CSI AVIATION, INC\.<\/b> — <b>\$1\.1B<\/b>/);
  assert.match(s, /7 Dec/);
  s = await en("/contracts LMT");
  assert.match(s, /<code>LMT<\/code>/);
  assert.match(await en("/contracts zzzqqq"), /No contract actions found/);
  s = await en("/odds");
  assert.match(s, /Fed decision in Jan 2027\?<\/b> · Kalshi\nHold <b>75%<\/b> \(\+4\)/);
  assert.match(s, /Polymarket/);
  s = await en("/cot");
  assert.match(s, /as of 15 Dec 2026/);
  assert.match(s, /^Gold: <b>[+−]?[\d,]+<\/b> \([+−]?[\d,]+\) · \d+%$/m);
  s = await en("/cot gold");
  assert.match(s, /📋 <b>Gold<\/b> · 15 Dec 2026/);
  assert.match(s, /Managed money net/);
  assert.match(await en("/cot ES"), /Leveraged funds net/);
  assert.match(await en("/cot XYZXYZ"), /Unknown market\. Available: ES NQ/);
  s = await en("/grid");
  assert.match(s, /Now \(18 Dec 22:00 UTC\): <b>\d+ GW<\/b>/);
  assert.match(s, /a week ago: \d+ GW \([+−]\d+\.\d%\)/);
  assert.match(s, /Generation by source<\/b>\nGas \d+%/);
  s = await en("/jets");
  assert.match(s, /within 10 nm, below 10,000 ft/);
  assert.match(s, /^White Plains \(New York\): <b>\d+<\/b> · average [\d.]+$/m);
  assert.match(s, /^Washington Dulles: <b>\d+<\/b>/m, "no city twice");
  s = await en("/shrt AAPL");
  assert.match(s, /AAPL<\/b>: short share of off-exchange volume \(FINRA\) · 18 Dec 2026/);
  assert.match(s, /Today: <b>\d+\.\d%<\/b> · 20-day average: \d+\.\d%/);
  assert.match(await en("/shrt ZZZZQ"), /ZZZZQ: not in today's FINRA file/);
  s = await en("/attn");
  assert.match(s, /^(Recession|Layoff|Tariff|Bank run): <b>[\d,]+<\/b> · \d+\.\d× usual$/m);
  s = await en("/tsa");
  assert.match(s, /17 Dec: <b>[\d,]+<\/b> screened · vs the same weekday a year ago: [+−]\d+\.\d%/);
  assert.match(s, /Since 1 January: [\d.]+[MB] \([+−]\d+\.\d% year on year\)/);
  assert.match(await en("/league"), /No players this week yet/);
  assert.match(texts(await msg("/cot gold", ids.ru)), /📋 <b>Золото<\/b> · 15\.12\.2026/);
  assert.match(texts(await msg("/grid", ids.zh)), /吉瓦/);
  assert.match(texts(await msg("/attn", ids.ar)), /× المعتاد/);
  for (const [lang, id] of Object.entries(ids)) {
    const h = texts(await msg("/help", id));
    for (const c of ["/contracts", "/odds", "/cot", "/shrt", "/grid", "/jets", "/attn", "/tsa", "/league"]) assert.ok(h.includes(c), lang + " help lists " + c);
  }
  await msg("/lang en", ids.ru); await msg("/lang en", ids.zh); await msg("/lang en", ids.ar);
});

await test("alternative data: a terminal button and no crash when a file is missing", async () => {
  const out = await msg("/cot GC", 9105);
  const m = out.find((x) => x.reply_markup);
  assert.ok(m, "has a button");
  const b = m.reply_markup.inline_keyboard[0][0];
  assert.match(b.web_app.url, /terminal\/\?cmd=COT%20GC/);
  flags.noAltPages = true;
  try {
    clearMemo();
    for (const c of ["/contracts", "/odds", "/cot", "/grid", "/jets", "/shrt", "/attn", "/tsa"]) assert.equal(texts(await msg(c, 9105)), "No data yet.", c);
  } finally { flags.noAltPages = false; }
});

await test("league: weeks run Monday to the Friday close in New York", async () => {
  const { weekOf, usOpen, cleanNick, parseAmount } = await import("../worker/src/league.js");
  const at = (s) => Date.parse(s);
  assert.deepEqual(weekOf(at("2026-12-16T15:00:00Z")), { id: "2026-12-14", start: "2026-12-14", end: "2026-12-18" });
  assert.equal(weekOf(at("2026-12-18T20:59:00Z")).id, "2026-12-14", "Friday 15:59 ET");
  assert.equal(weekOf(at("2026-12-18T21:00:00Z")).id, "2026-12-21", "Friday 16:00 ET starts the next week");
  assert.equal(weekOf(at("2026-12-20T12:00:00Z")).id, "2026-12-21", "Sunday");
  assert.equal(weekOf(at("2026-12-21T04:59:00Z")).id, "2026-12-21", "Sunday night in New York");
  assert.equal(weekOf(at("2026-07-10T19:59:00Z")).id, "2026-07-06", "summer time: Friday 15:59 EDT");
  assert.equal(weekOf(at("2026-07-10T20:00:00Z")).id, "2026-07-13", "summer time: Friday 16:00 EDT");
  assert.equal(usOpen(at("2026-12-16T14:29:00Z")), false);
  assert.equal(usOpen(at("2026-12-16T14:30:00Z")), true);
  assert.equal(usOpen(at("2026-12-16T20:59:00Z")), true);
  assert.equal(usOpen(at("2026-12-16T21:00:00Z")), false);
  assert.equal(usOpen(at("2026-12-19T15:00:00Z")), false, "Saturday");
  assert.equal(usOpen(at("2026-12-25T16:00:00Z")), false, "Christmas");
  assert.equal(usOpen(at("2027-01-01T16:00:00Z")), false, "New Year's Day");
  assert.equal(usOpen(at("2026-11-26T16:00:00Z")), false, "Thanksgiving");
  assert.equal(usOpen(at("2026-12-24T17:59:00Z")), true, "Christmas Eve before 13:00 ET");
  assert.equal(usOpen(at("2026-12-24T18:00:00Z")), false, "Christmas Eve closes at 13:00 ET");
  assert.equal(usOpen(at("2026-11-27T18:30:00Z")), false, "the day after Thanksgiving closes at 13:00 ET");
  assert.equal(usOpen(at("2027-12-24T16:00:00Z")), false, "Christmas observed on Friday 24 December 2027");
  assert.equal(usOpen(at("2028-07-03T16:00:00Z")), true, "3 July 2028 morning");
  assert.equal(usOpen(at("2028-07-03T17:00:00Z")), false, "3 July 2028 closes at 13:00 ET");
  const { nyseHolidays, usSession } = await import("../worker/src/league.js");
  const official = {
    2026: ["2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25"],
    2027: ["2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"],
    2028: ["2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19", "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25"]};
  for (const [y, want] of Object.entries(official)) assert.deepEqual([...nyseHolidays(+y)].sort(), want, "NYSE holidays " + y);
  const early = [];
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2029, 0, 1); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10), s = usSession(d); if (s && s.close < 960) early.push(d); }
  assert.deepEqual(early, ["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"], "NYSE early closes");
  assert.equal(cleanNick("  Анна  Б "), "Анна Б");
  assert.equal(cleanNick("<b>x</b>"), null);
  assert.equal(cleanNick("a"), null);
  assert.equal(cleanNick("x".repeat(21)), null);
  assert.deepEqual(parseAmount("$5000"), { n: 5000, usd: true });
  assert.deepEqual(parseAmount("2,5"), { n: 2.5, usd: false });
  assert.equal(parseAmount("-3"), null);
  assert.equal(parseAmount("1e9"), null);
  assert.equal(parseAmount("abc"), null);
});

await test("league: join, trade at server prices, limits, standings, the bot table, weekly results and the season", async () => {
  const { leagueApi, finalize, standings, START } = await import("../worker/src/league.js");
  const e = freshEnv();
  const open = 1792008000 * 1000 - 600e3;
  const who = (id) => ({ id: String(id), owner: false });
  const post = (id, body, lang = "en", now = open) => leagueApi(new Request("https://w.test/api/league", { method: "POST", body: JSON.stringify(body) }), e, who(id), lang, now);
  const get = (id, lang = "en", now = open) => leagueApi(new Request("https://w.test/api/league"), e, who(id), lang, now);
  let d = await leagueApi(new Request("https://w.test/api/league"), e, null, "ru", open);
  assert.deepEqual(d, { ok: false, error: "Откройте терминал из Telegram-бота." });
  d = await get(1);
  assert.equal(d.ok, true);
  assert.equal(d.me.joined, false);
  assert.deepEqual(d.week, { id: "2026-10-12", start: "2026-10-12", end: "2026-10-16" });
  assert.equal((await post(1, { op: "join", nick: "x" })).error, "Nickname: 2–20 letters, digits, spaces, dots, dashes or underscores.");
  d = await post(1, { op: "join", nick: "Alice" });
  assert.equal(d.me.joined, true);
  assert.equal(d.me.cash, START);
  assert.equal((await post(2, { op: "join", nick: "alice" }, "zh")).error, "这个昵称已被占用。");
  await post(2, { op: "join", nick: "Bob" });
  assert.equal((await post(3, { op: "trade", s: "AAPL", amt: "1" })).error, "Join the league first.");
  d = await post(1, { op: "trade", s: "AAPL", amt: "10", side: 1, px: 1 });
  assert.equal(d.ok, true);
  const aapl = d.me.pos.find((p) => p.s === "AAPL");
  assert.equal(aapl.q, 10);
  assert.equal(aapl.c, 342.96, "the server price, not one from the client");
  assert.equal(d.me.cash, START - 3429.6);
  d = await post(1, { op: "trade", s: "BTC", amt: "$8180.05", side: 1 });
  assert.equal(d.me.pos.find((p) => p.s === "BTC").q, 0.1);
  assert.equal((await post(1, { op: "trade", s: "AAPL", amt: "11", side: -1 })).error, "You hold only 10.");
  assert.equal((await post(1, { op: "trade", s: "AAPL", amt: "1000", side: 1 })).error, "Not enough cash: $88390.35 free.");
  assert.equal((await post(1, { op: "trade", s: "MOEX:SBER", amt: "1" })).error, "The league trades US stocks and crypto only.");
  assert.equal((await post(1, { op: "trade", s: "AAPL", amt: "1" }, "ru", open + 3 * 3600e3)).error, "AAPL: рынок США закрыт, торговать не по чему.");
  assert.equal((await post(1, { op: "trade", s: "AAPL", amt: "0.0001" })).error, "The trade is too small.");
  d = await post(1, { op: "trade", s: "AAPL", amt: "4", side: -1 });
  assert.equal(d.me.pos.find((p) => p.s === "AAPL").q, 6);
  assert.equal(d.me.trades, 3);
  assert.equal(d.players, 2);
  assert.deepEqual(d.table.map((x) => x.nick), ["Bob", "Alice"], "the same money: fewer trades ranks higher");
  const al = d.table[1];
  assert.equal(al.me, true);
  assert.equal(al.top, "BTC");
  assert.equal(al.trades, 3);
  assert.ok(Math.abs(al.eq - START) < 0.01, "valued at the same prices it bought at");
  assert.equal(d.me.rank, 2);
  assert.ok(!JSON.stringify(d.table).includes('"id"'), "no Telegram ids in the table");
  const rows = await standings(e, "2026-10-12", true);
  assert.deepEqual(rows.map((r) => r.nick), ["Bob", "Alice"]);
  assert.equal((await finalize(e, open)).done, undefined);
  assert.equal(await e.SUBS.get("lgw:2026-10-05") !== null, true, "the empty week before is closed too");
  const after = Date.parse("2026-10-16T20:30:00Z");
  const r = await finalize(e, after);
  assert.deepEqual(r, { week: "2026-10-12", n: 2 });
  assert.deepEqual(await finalize(e, after + 120e3), { done: true }, "only once");
  const season = JSON.parse(await e.SUBS.get("lgs"));
  assert.equal(season["1"].pts + season["2"].pts, 25 + 18);
  d = await get(1, "en", after + 3600e3);
  assert.equal(d.week.id, "2026-10-19");
  assert.equal(d.me.joined, false);
  assert.equal(d.me.nick, "Alice", "the nickname is remembered");
  assert.equal(d.me.past.length, 1);
  assert.equal(d.me.past[0].n, 2);
  assert.equal(d.season.length, 2);
  assert.ok(!JSON.stringify(d.season).includes('"id"'));
  assert.equal(d.season.filter((x) => x.me).length, 1);
});

await test("league: live prices go to the largest holdings first, the rest use the last trade price", async () => {
  const { biggest, valueOf, MAX_LIVE } = await import("../worker/src/league.js");
  const accts = [{ pos: { AAA: { q: 1, c: 10, lp: 12 }, BBB: { q: 100, c: 5 } } }, { pos: { AAA: { q: 1000, c: 10 }, CCC: { q: 1, c: 1 } } }];
  assert.deepEqual(biggest(accts), ["AAA", "BBB", "CCC"]);
  assert.ok(MAX_LIVE <= 40, "stays well under the Finnhub limit of 60 calls a minute");
  const v = valueOf({ cash: 0, pos: { AAA: { q: 2, c: 10, lp: 12 }, BBB: { q: 1, c: 5 } } }, { BBB: { px: 6, ch: 1 } });
  assert.equal(v.eq, 2 * 12 + 6);
  assert.deepEqual(v.pos.map((p) => [p.s, p.px, p.ch]), [["AAA", 12, null], ["BBB", 6, 1]]);
});

await test("league: the HTTP route, the trade rate limit and the bot table", async () => {
  const H = { "X-Owner-Key": PW, "Content-Type": "application/json" };
  let r = await api("/api/league?lang=ru");
  assert.equal(r.json.error, "Откройте терминал из Telegram-бота.");
  r = await api("/api/league", H, "POST", { op: "join", nick: "Owner" });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.me.nick, "Owner");
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const out = await msg("/league", Number(OWNER));
  assert.match(texts(out), /1\. <b>Owner<\/b> — \$100,000 \(0\.00%\)/);
  const { serial } = await import("../worker/src/index.js");
  const order = [];
  await Promise.all([1, 2, 3].map((i) => serial("k", async () => { order.push("s" + i); await new Promise((res) => setTimeout(res, 5)); order.push("e" + i); })));
  assert.deepEqual(order, ["s1", "e1", "s2", "e2", "s3", "e3"], "trades of one player run one after another");
});

await test("MCP: owner key, auth, origin, protocol and every tool", async () => {
  const { mcpKey, TOOLS, VERSIONS } = await import("../worker/src/mcp.js");
  const key = await mcpKey(env);
  assert.match(key, /^[0-9a-f]{40}$/);
  assert.equal(key, await mcpKey(env), "stable");
  assert.equal(await mcpKey({ ...env, MCP: "off" }), null);
  assert.equal(await mcpKey({ ...env, MCP_KEY: "k".repeat(30) }), "k".repeat(30));
  let r = await api("/api/mcpkey");
  assert.equal(r.status, 403);
  r = await api("/api/mcpkey", { "X-Owner-Key": PW });
  assert.equal(r.json.key, key);
  assert.equal(r.json.url, "https://w.test/mcp");
  assert.equal(r.json.key_url, "https://w.test/mcp/" + key);
  const rpc = async (body, headers = {}, path = "/mcp", method = "POST") => {
    const res = await worker.fetch(new Request("https://w.test" + path, { method, headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
  };
  const auth = { Authorization: "Bearer " + key };
  assert.equal((await rpc({ jsonrpc: "2.0", id: 1, method: "ping" })).status, 401);
  assert.equal((await rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { Authorization: "Bearer " + "0".repeat(40) })).status, 401);
  assert.equal((await rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { ...auth, Origin: "https://evil.test" })).status, 403);
  assert.equal((await rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { ...auth, Origin: "https://pages.test" })).status, 200, "the terminal's own origin");
  assert.equal((await rpc(undefined, auth, "/mcp", "GET")).status, 405);
  assert.equal((await rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { ...auth, "MCP-Protocol-Version": "1999-01-01" })).status, 400);
  assert.equal((await rpc([{ jsonrpc: "2.0", id: 1, method: "ping" }], auth)).status, 400, "no batches");
  r = await rpc({ jsonrpc: "2.0", id: 7, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, auth);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Content-Type"), "application/json");
  assert.equal(r.json.id, 7);
  assert.equal(r.json.result.protocolVersion, "2025-06-18");
  assert.deepEqual(r.json.result.capabilities, { tools: { listChanged: false } });
  assert.equal(r.json.result.serverInfo.name, "econnews");
  r = await rpc({ jsonrpc: "2.0", id: 8, method: "initialize", params: { protocolVersion: "2030-01-01" } }, auth);
  assert.equal(r.json.result.protocolVersion, VERSIONS[0]);
  r = await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, auth);
  assert.equal(r.status, 202);
  assert.equal(r.json, null);
  r = await rpc({ jsonrpc: "2.0", id: 9, method: "ping" }, { Authorization: "" }, "/mcp/" + key);
  assert.deepEqual(r.json, { jsonrpc: "2.0", id: 9, result: {} }, "the key in the address works too");
  r = await rpc({ jsonrpc: "2.0", id: 10, method: "tools/list" }, auth);
  assert.equal(r.json.result.tools.length, TOOLS.length);
  for (const t of r.json.result.tools) {
    assert.match(t.name, /^[a-z_]+$/);
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.description.length > 20, t.name);
  }
  assert.deepEqual((await rpc({ jsonrpc: "2.0", id: 11, method: "nope" }, auth)).json.error.code, -32601);
  assert.deepEqual((await rpc({ jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "nope" } }, auth)).json.error.code, -32602);
  const call = async (name, args = {}) => {
    const x = await rpc({ jsonrpc: "2.0", id: name, method: "tools/call", params: { name, arguments: args } }, auth);
    assert.equal(x.status, 200, name);
    return x.json.result;
  };
  const ok = async (name, args) => {
    const res = await call(name, args);
    assert.equal(res.isError, false, name + ": " + JSON.stringify(res.content));
    assert.deepEqual(JSON.parse(res.content[0].text), res.structuredContent, name);
    return res.structuredContent;
  };
  let x = await ok("news", { limit: 1 });
  assert.equal(x.items.length, 1);
  assert.ok(x.items[0].title && x.items[0].time, JSON.stringify(x.items[0]));
  x = await ok("news", { q: "zzzz-nothing" });
  assert.deepEqual(x.items, []);
  x = await ok("quotes", { symbols: ["AAPL", "BTC"] });
  assert.equal(x.quotes.AAPL.px, 342.96);
  assert.equal(x.quotes.BTC.px, 81800.5);
  assert.equal((await call("quotes", {})).isError, true);
  x = await ok("company", { symbol: "AAPL", parts: ["des"] });
  assert.ok(JSON.stringify(x).includes("Apple"));
  x = await ok("history", { symbol: "BTC", range: "1y" });
  assert.ok(x.points.length > 10);
  await ok("calendar");
  x = await ok("rates");
  assert.equal(x.central_banks[0].name, "Federal Reserve");
  x = await ok("gov_contracts", { q: "csi" });
  assert.equal(x.actions[0].amount, 1070000000);
  assert.equal(x.actions[0].url, "https://www.usaspending.gov/award/CONT_AWD_70CDCR26FR0000017_7012_-NONE-_-NONE-");
  x = await ok("gov_contracts", { days: 3, limit: 5 });
  assert.ok(x.actions.every((a) => a.date >= "2026-12-16"));
  assert.ok(x.actions.length <= 5);
  x = await ok("prediction_markets", { category: "fed" });
  assert.ok(x.events.length && x.events.every((ev) => ev.category === "fed"));
  x = await ok("cot");
  assert.equal(x.markets.length, 42);
  x = await ok("cot", { market: "gold", weeks: 4 });
  assert.equal(x.market, "GC");
  assert.equal(x.history.length, 4);
  assert.equal((await call("cot", { market: "nothing-here" })).isError, true);
  x = await ok("power_grid");
  assert.ok(x.demand > 100000 && x.generation.length > 3 && x.regions.length === 13);
  x = await ok("business_jets");
  assert.equal(x.airfields.length, 16);
  assert.ok(!JSON.stringify(x).match(/N\d{2,5}[A-Z]{0,2}"/), "no registrations");
  x = await ok("short_volume", { symbol: "aapl" });
  assert.equal(x.symbol, "AAPL");
  assert.equal(x.history.length, 30);
  x = await ok("short_volume");
  assert.ok(x.rows.length > 5);
  x = await ok("attention");
  assert.equal(x.topics.length, 32);
  x = await ok("air_travel");
  assert.equal(x.date, "2026-12-17");
  assert.equal(x.last_14_days.length, 14);
  x = await ok("league");
  assert.ok(Array.isArray(x.table));
  flags.noAltPages = true;
  try {
    clearMemo();
    const res = await call("cot");
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /not available yet/);
  } finally { flags.noAltPages = false; }
});

if (process.exitCode) console.log(`\nWORKER TESTS FAILED (passed ${passed})`);
else console.log(`\nWORKER TESTS PASSED (${passed})`);
