import {
  LOGIN_MAX, LOGIN_MAX_ALL, PASS_MIN, SESSION_TTL, TG_INIT_TTL,
  arrow, cached, cors, esc, hex, hmac, hookKey, ipKey, isOwnerChat, json, newsWorkflowUrl, overLimit, pagesUrl, safeEqual, send, sha256hex,
  memo, siteData, swr, syncKey, tg, within,
} from "./lib.js";
import { COMPANY_PARTS, getCompany, getCorr, getHistory, getIpos, getQuotes, mktName, parseSymbol, worldQuotes } from "./market.js";
import { isNewCallback, newCallback, newCommand, watchReminders } from "./botcmd.js";
import { L, aiSum, getLang, langButtons, langFromWord, newsField, norm, setLang, sourceName, t, tagName, tradeLabel, TRADE_TYPE } from "./i18n.js";
import { checkAlerts, meApi } from "./user.js";
import { geoProxy, getPerf, getSearch } from "./extra.js";
import { finalize, leagueApi } from "./league.js";
import { handleMcp, mcpKey } from "./mcp.js";

const STOCKS = ["SPY", "QQQ", "DIA", "IWM", "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA"];

const EOD = {
  "S&P": "GSPC.INDX", "Nasdaq": "IXIC.INDX", "DJI": "DJI.INDX", "RTY": "RUT.INDX", "VIX": "VIX.INDX",
  "SX5E": "STOXX50E.INDX", "DAX": "GDAXI.INDX", "UKX": "FTSE.INDX", "CAC": "FCHI.INDX", "NKY": "N225.INDX",
  "HSI": "HSI.INDX", "SHCOMP": "SSEC.INDX", "SENSEX": "BSESN.INDX", "EUR/USD": "EURUSD.FOREX",
  "USDJPY": "USDJPY.FOREX", "GBPUSD": "GBPUSD.FOREX", "USDCNY": "USDCNY.FOREX", "USDCHF": "USDCHF.FOREX",
  "USD/RUB": "USDRUB.FOREX", "CNY/RUB": "CNYRUB.FOREX", "Золото": "XAUUSD.FOREX", "Серебро": "XAGUSD.FOREX",
  "Платина": "XPTUSD.FOREX", "UST3M": "US3M.GBOND", "UST5": "US5Y.GBOND", "UST10": "US10Y.GBOND", "UST30": "US30Y.GBOND",
};

const FH_FX = {
  "OANDA:EUR_USD": "EUR/USD", "OANDA:USD_JPY": "USDJPY", "OANDA:GBP_USD": "GBPUSD", "OANDA:USD_CHF": "USDCHF",
  "OANDA:USD_CNH": "USDCNY", "OANDA:XAU_USD": "Золото", "OANDA:XAG_USD": "Серебро", "OANDA:XPT_USD": "Платина",
  "OANDA:BCO_USD": "Brent", "OANDA:WTICO_USD": "WTI", "OANDA:NATGAS_USD": "Газ", "OANDA:XCU_USD": "Медь",
};

const FREE_TTL = 30;
const OWNER_TTL = 15;
const QUOTES_WAIT = 1500;
const QUOTES_MAX_AGE = 900;
const UPSTREAM_TIMEOUT = 6000;
const HEAVY = new Set(["/api/company", "/api/corr", "/api/perf", "/api/login"]);

function tooMany() {
  return cors(json({ ok: false, error: "too many requests" }, 429, { "Retry-After": "60", "Cache-Control": "no-store" }));
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const m = /^\/api\/(history|quote|company)\/([^/]+)(?:\/([^/]+))?\/?$/.exec(url.pathname);
    if (m) {
      url.searchParams.set("s", decodeURIComponent(m[2]));
      if (m[3]) url.searchParams.set(m[1] === "history" ? "r" : "parts", decodeURIComponent(m[3]));
      url.pathname = "/api/" + m[1];
    }
    try {
      if (req.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
      if (url.pathname === "/tg" && req.method === "POST") return await webhook(req, env, ctx);
      if (url.pathname.startsWith("/api/") && url.pathname !== "/api/ping") {
        const ip = clientIp(req);
        const heavy = HEAVY.has(url.pathname);
        if (await overLimit(env.API_LIMIT, "ip:" + ip) || (heavy && await overLimit(env.HEAVY_LIMIT, "ip:" + ip))) return tooMany();
      }
      if (url.pathname === "/api/login" && req.method === "POST") return cors(await loginApi(req, env));
      if (url.pathname === "/api/quotes") return cors(await quotesApi(req, env, url.searchParams.get("only") || "", ctx));
      if (url.pathname === "/api/quote") return cors(await quoteApi(env, url));
      if (url.pathname === "/api/company") return cors(await companyApi(env, url));
      if (url.pathname === "/api/ipo") return cors(await ipoApi(env));
      if (url.pathname === "/api/history") return cors(await historyApi(env, url));
      if (url.pathname === "/api/corr") return cors(await corrApi(env, url));
      if (url.pathname === "/api/live") return cors(await liveApi(env, url.searchParams.get("since")));
      if (url.pathname === "/api/geo") return cors(await geoProxy(url.searchParams.get("u")));
      if (url.pathname === "/api/search") return cors(json(await getSearch(env, url.searchParams.get("q")), 200, { "Cache-Control": "public, max-age=3600" }));
      if (url.pathname === "/api/perf") return cors(json(await getPerf(env, (url.searchParams.get("s") || "").split(","), ctx), 200, { "Cache-Control": "public, max-age=120" }));
      if (url.pathname === "/api/me") {
        const who = await whoIs(req, env);
        if (req.method === "POST" && who && !who.owner && await overLimit(env.BOT_LIMIT, "me:" + who.id)) return tooMany();
        return cors(json(await meApi(req, env, who, norm(url.searchParams.get("lang"))), 200, { "Cache-Control": "no-store" }));
      }
      if (url.pathname === "/api/league") {
        const who = await whoIs(req, env);
        if (req.method === "POST" && who && await overLimit(env.BOT_LIMIT, "lg:" + who.id)) return tooMany();
        const lang = norm(url.searchParams.get("lang"));
        const run = () => leagueApi(req, env, who, lang);
        const res = req.method === "POST" && who ? await serial("lg:" + who.id, run) : await run();
        return cors(json(res, 200, { "Cache-Control": "no-store" }));
      }
      if (url.pathname === "/api/mcpkey") {
        const who = await whoIs(req, env);
        if (!who || !who.owner) return cors(json({ ok: false, error: "owner only" }, 403, { "Cache-Control": "no-store" }));
        const key = await mcpKey(env);
        return cors(json(key ? { ok: true, key, url: url.origin + "/mcp", key_url: url.origin + "/mcp/" + key } : { ok: false, error: "off" }, 200, { "Cache-Control": "no-store" }));
      }
      if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
        if (await overLimit(env.API_LIMIT, "mcp:" + clientIp(req))) return tooMany();
        return await handleMcp(req, env, url);
      }
      if (url.pathname === "/sync/live" && req.method === "POST") return await syncLive(req, env);
      if (url.pathname === "/subs" && req.method === "GET") return await subsList(req, env);
      if (url.pathname === "/subs/remove" && req.method === "POST") return await subsRemove(req, env);
      if (url.pathname.startsWith("/eia/") && req.method === "GET") return await eiaRelay(req, env, url);
      if (url.pathname === "/" || url.pathname === "/api/ping") return cors(json({ ok: true, service: "econnews-bot", version: 3 }, 200, { "Cache-Control": "no-store" }));
      return new Response("not found", { status: 404 });
    } catch (e) {
      console.log("error", e && e.stack || e);
      return cors(json({ ok: false, error: String(e && e.message || e) }, 200));
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(checkAlerts(env).then((r) => console.log("alerts", JSON.stringify(r)))
      .catch((e) => console.log("alerts error", e && e.stack || e)));
    ctx.waitUntil(watchReminders(env).then((r) => r.skipped || console.log("reminders", JSON.stringify(r)))
      .catch((e) => console.log("reminders error", e && e.stack || e)));
    ctx.waitUntil(watchBot(env).then((r) => (r.down || r.back) && console.log("news bot", JSON.stringify(r)))
      .catch((e) => console.log("watchdog error", e && e.stack || e)));
    ctx.waitUntil(finalize(env).then((r) => r.week && console.log("league", JSON.stringify(r)))
      .catch((e) => console.log("league error", e && e.stack || e)));
  },
};

const LOCKS = new Map();
export function serial(key, fn) {
  const prev = LOCKS.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tail = next.catch(() => {}).then(() => { if (LOCKS.get(key) === tail) LOCKS.delete(key); });
  LOCKS.set(key, tail);
  return next;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const BOT_DOWN = "bot_down";

export async function watchBot(env, now = Date.now()) {
  if (!env.SUBS || !env.OWNER_ID) return { skipped: true };
  const raw = await env.SUBS.get("live");
  let updated = NaN;
  try { updated = Date.parse(JSON.parse(raw || "null").updated); } catch {  }
  if (!updated) return { skipped: true };
  const mins = Math.max(0, Math.round((now - updated) / 60000));
  const stale = mins > (Number(env.BOT_STALE_MINUTES) || 60);
  const downSince = await env.SUBS.get(BOT_DOWN);
  if (stale === (downSince !== null)) return { ok: !stale, mins };
  const owner = String(env.OWNER_ID).trim();
  const lang = await getLang(env, owner);
  if (stale) {
    await env.SUBS.put(BOT_DOWN, String(updated));
    await send(env, owner, t(lang, "bot_down", mins, newsWorkflowUrl(env)));
    return { down: true, mins };
  }
  await env.SUBS.delete(BOT_DOWN);
  const gap = Math.max(0, Math.round((updated - (Number(downSince) || updated)) / 60000));
  await send(env, owner, t(lang, "bot_back", gap));
  return { back: true, gap };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const EIA_RTO = /^\/eia\/(region-data|fuel-type-data)\/data\/?$/;
async function eiaRelay(req, env, url) {
  if (!(await authorized(req, env))) return json({ ok: false, error: "forbidden" }, 403);
  const m = EIA_RTO.exec(url.pathname);
  if (!m) return json({ ok: false, error: "not found" }, 404);
  const r = await fetch("https://api.eia.gov/v2/electricity/rto/" + m[1] + "/data/" + url.search,
    { headers: { Accept: "application/json", "User-Agent": "econnews-bot/1.0" }, signal: deadline(45000) });
  return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

async function authorized(req, env) {
  const h = req.headers.get("Authorization") || "";
  return safeEqual(h, "Bearer " + await syncKey(env));
}

async function allSubs(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "u:", cursor });
    for (const k of page.keys) out.push({ id: k.name.slice(2), ...(k.metadata || {}) });
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

async function subsList(req, env) {
  if (!(await authorized(req, env))) return json({ ok: false, error: "forbidden" }, 403);
  const subs = await allSubs(env);
  const langs = {};
  for (const s of subs) if (s.l && s.l !== "en") langs[s.id] = s.l;
  if (env.OWNER_ID) {
    const id = String(env.OWNER_ID).trim();
    if (!langs[id]) { const l = await getLang(env, id); if (l !== "en") langs[id] = l; }
  }
  const ownerOff = env.OWNER_ID ? (await env.SUBS.get(OWNER_OFF)) !== null : false;
  return json({ ok: true, ids: subs.map((s) => s.id), langs, owner_off: ownerOff });
}

async function subsRemove(req, env) {
  if (!(await authorized(req, env))) return json({ ok: false, error: "forbidden" }, 403);
  const body = await req.json().catch(() => ({}));
  const ids = (body.ids || []).map(String).filter((x) => /^-?\d+$/.test(x)).slice(0, 100);
  await Promise.all(ids.map((id) => env.SUBS.delete("u:" + id)));
  return json({ ok: true, removed: ids.length });
}

const OWNER_OFF = "owner_off";

async function newsOn(env, chat) {
  if (isOwnerChat(env, chat.id)) return (await env.SUBS.get(OWNER_OFF)) === null;
  return (await env.SUBS.get("u:" + chat.id)) !== null;
}

async function ownerOff(env, off) {
  const now = (await env.SUBS.get(OWNER_OFF)) !== null;
  if (now === off) return;
  if (off) await env.SUBS.put(OWNER_OFF, "1");
  else await env.SUBS.delete(OWNER_OFF);
}

async function setNews(env, chat, from, on) {
  if (isOwnerChat(env, chat.id)) await ownerOff(env, !on);
  if (on) await subscribe(env, chat, from);
  else if ((await env.SUBS.get("u:" + chat.id)) !== null) await env.SUBS.delete("u:" + chat.id);
  return on;
}

async function subscribe(env, chat, from) {
  const key = "u:" + chat.id;
  if (await env.SUBS.get(key) !== null) return false;
  const name = chat.title || [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || "";
  const meta = { n: name.slice(0, 40), t: new Date().toISOString().slice(0, 10) };
  if (chat.lang && chat.lang !== "en") meta.l = chat.lang;
  await env.SUBS.put(key, "1", { metadata: meta });
  return true;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
async function syncLive(req, env) {
  if (!(await authorized(req, env))) return json({ ok: false, error: "forbidden" }, 403);
  const body = await req.json().catch(() => null);
  if (!body || !Array.isArray(body.news)) return json({ ok: false, error: "bad body" }, 400);
  const data = { updated: String(body.updated || new Date().toISOString()), news: body.news.slice(0, 80),
    market: Array.isArray(body.market) ? body.market.slice(0, 60) : [] };
  await env.SUBS.put("live", JSON.stringify(data));
  return json({ ok: true, news: data.news.length });
}

async function liveApi(env, since) {
  const raw = await cached("live-api", 20, () => env.SUBS.get("live"));
  const d = raw ? JSON.parse(raw) : { updated: null, news: [], market: [] };
  const from = since ? Date.parse(since) : NaN;
  if (!isNaN(from)) {
    const news = (d.news || []).filter((n) => Date.parse(n.ts) > from).slice(0, 30);
    return json({ ok: true, updated: d.updated, news, part: true }, 200, { "Cache-Control": "public, max-age=20" });
  }
  return json({ ok: true, ...d }, 200, { "Cache-Control": "public, max-age=20" });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
function keyboard(env, chat, extra = true) {
  const X = L(chat.lang);
  const base = pagesUrl(env);
  const q = X.q ? "?" + X.q : "";
  const rows = [];
  if (base.startsWith("https://")) {
    const btn = (text, url) => chat.type === "private" ? { text, web_app: { url } } : { text, url };
    rows.push([btn(X.t("btn_market"), base + q), btn(X.t("btn_terminal"), base + "terminal/" + q)]);
  }
  if (extra) {
    rows.push([{ text: X.t("btn_news"), callback_data: "news" }, { text: X.t("btn_markets"), callback_data: "markets" }]);
    rows.push([{ text: X.t("btn_calendar"), callback_data: "calendar" }, { text: X.t("btn_trades"), callback_data: "trades" }]);
    rows.push([{ text: X.t("btn_watch"), callback_data: "watch" }, { text: X.t("btn_port"), callback_data: "port" }]);
    rows.push([{ text: X.t("btn_map"), callback_data: "map" }, { text: X.t("btn_eqs"), callback_data: "eqs" }]);
    const news = chat.newsOn === undefined ? null : chat.newsOn ? { text: X.t("btn_news_off"), callback_data: "news:off" }
      : { text: X.t("btn_news_on"), callback_data: "news:on" };
    rows.push(news ? [news, { text: X.t("btn_lang"), callback_data: "lang" }] : [{ text: X.t("btn_lang"), callback_data: "lang" }]);
  } else {
    rows.push([{ text: X.t("btn_menu"), callback_data: "menu" }]);
  }
  return { inline_keyboard: rows };
}

async function webhook(req, env, ctx) {
  if (!(await safeEqual(req.headers.get("X-Telegram-Bot-Api-Secret-Token") || "", await hookKey(env)))) {
    return new Response("forbidden", { status: 403 });
  }
  const update = await req.json().catch(() => null);
  if (update) ctx.waitUntil(handleUpdate(update, env).catch((e) => console.log("update error", e && e.stack || e)));
  return new Response("ok");
}

const OLD_CALLBACKS = ["news", "markets", "calendar", "trades", "map"];

async function flooding(env, from, chat) {
  const id = (from && from.id) || (chat && chat.id);
  if (!id || isOwnerChat(env, id)) return false;
  return overLimit(env.BOT_LIMIT, "tg:" + id);
}

export async function handleUpdate(update, env) {
  if (update.callback_query) {
    const cq = update.callback_query;
    await tg(env, "answerCallbackQuery", { callback_query_id: cq.id });
    const raw = cq.message && cq.message.chat;
    if (!raw) return;
    if (await flooding(env, cq.from, raw)) return;
    const chat = { ...raw, lang: await getLang(env, raw.id) };
    chat.newsOn = await newsOn(env, chat);
    if (cq.data === "menu") return command("menu", [], "", chat, cq.from || {}, env);
    if (cq.data === "news:on" || cq.data === "news:off") {
      chat.newsOn = await setNews(env, chat, cq.from || {}, cq.data === "news:on");
      if (cq.message.message_id) {
        await tg(env, "editMessageReplyMarkup", { chat_id: chat.id, message_id: cq.message.message_id,
          reply_markup: keyboard(env, chat) }).catch(() => {});
      }
      await send(env, chat, t(chat.lang, chat.newsOn ? "news_on" : "news_off"));
      return;
    }
    if (cq.data === "lang") return command("lang", [], "", chat, cq.from || {}, env);
    if (/^lang:(en|ru|zh|ar)$/.test(cq.data || "")) return command("lang", [cq.data.slice(5)], cq.data.slice(5), chat, cq.from || {}, env);
    if (OLD_CALLBACKS.includes(cq.data)) return command(cq.data, [], "", chat, cq.from || {}, env);
    if (isNewCallback(cq.data)) {
      try { await newCallback(cq.data, chat, env); } catch (e) { await send(env, chat, esc(t(chat.lang, "failed_short", e.message || e))); }
    }
    return;
  }
  const msg = update.message;
  if (!msg || !msg.chat || typeof msg.text !== "string") return;
  if (await flooding(env, msg.from, msg.chat)) return;
  const chat = { ...msg.chat, lang: await getLang(env, msg.chat.id) };
  chat.newsOn = await newsOn(env, chat);
  const text = msg.text.trim();
  if (!text.startsWith("/")) {
    if (chat.type !== "private") return;
    if (/^[A-Za-zА-Яа-яЁё&.:/\-]{1,20}$/.test(text)) {
      try {
        const p = parseSymbol(text);
        const q = p && (p.kind !== "us" || text === text.toUpperCase()) ? await getQuotes(env, [text]) : {};
        const x = Object.values(q)[0];
        if (x && x.px != null) {
          return void await newCommand(x.kind === "us" ? "des" : "q", [x.key], x.key)(env, chat);
        }
      } catch (e) {  }
    }
    await send(env, chat, t(chat.lang, "plain_text"), keyboard(env, chat));
    return;
  }
  const parts = text.split(/\s+/);
  const cmd = parts[0].split("@")[0].slice(1).toLowerCase();
  const rest = text.slice(parts[0].length).trim();
  await command(cmd, parts.slice(1), rest, chat, msg.from || {}, env);
}

async function command(cmd, args, rest, chat, from, env) {
  const owner = isOwnerChat(env, chat.id);
  const X = L(chat.lang);
  if (cmd === "start") {
    const fresh = await subscribe(env, chat, from);
    if (owner) await ownerOff(env, false);
    chat.newsOn = true;
    const hello = X.t("hello", { fresh, owner })
      .filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n").trim();
    await send(env, chat, hello, keyboard(env, chat));
    await command("news", [], "", chat, from, env);
    return;
  }
  if (cmd === "lang" || cmd === "language" || cmd === "язык" || cmd === "语言" || cmd === "اللغة") {
    const want = langFromWord(args[0]);
    if (!want) return void await send(env, chat, X.t("lang_usage"), langButtons);
    const lang = await setLang(env, chat.id, want);
    const c2 = { ...chat, lang };
    await send(env, c2, t(lang, "lang_set"), keyboard(env, c2));
    return;
  }
  if (cmd === "stop") {
    chat.newsOn = await setNews(env, chat, from, false);
    await send(env, chat, X.t("news_off"), keyboard(env, chat));
    return;
  }
  if (cmd === "menu" || cmd === "меню") return void await send(env, chat, X.t("help_short"), keyboard(env, chat));
  if (cmd === "help" || cmd === "commands" || cmd === "помощь") return void await send(env, chat, X.t("help"), keyboard(env, chat));
  if (cmd === "stats" && owner) {
    const subs = await allSubs(env);
    const lines = subs.slice(0, 60).map((s) => `• ${esc(s.n || X.t("no_name"))} <i>${X.t("stats_since")} ${esc(s.t || "?")}${s.l ? " · " + esc(s.l) : ""}</i>`);
    return void await send(env, chat, X.t("stats", subs.length) + "\n" + lines.join("\n"));
  }
  if (["news", "markets", "calendar", "trades"].includes(cmd)) {
    let data;
    try {
      data = await siteData(env);
    } catch (e) {
      return void await send(env, chat, X.t("no_data"));
    }
    const text = cmd === "news" ? newsText(data, X.lang) : cmd === "markets" ? marketsText(data, X.lang)
      : cmd === "calendar" ? calendarText(data, X.lang) : tradesText(data, X.lang);
    await send(env, chat, text, keyboard(env, chat, false));
    return;
  }
  const handler = newCommand(cmd, args, rest);
  if (handler) {
    try {
      await handler(env, chat);
    } catch (e) {
      console.log("command error", cmd, e && e.stack || e);
      await send(env, chat, esc(X.t("failed", e.message || e)));
    }
    return;
  }
  await send(env, chat, X.t("unknown"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
function updated(data, X) {
  return data.updated ? X.t("updated", X.date(data.updated, { hour: "2-digit", minute: "2-digit" })) : "";
}

export function newsText(data, lang = "en") {
  const X = L(lang);
  const since = Date.now() - 24 * 3600e3;
  const items = (data.news || []).filter((n) => Date.parse(n.ts) >= since);
  items.sort((a, b) => (a.level === "high" ? 0 : 1) - (b.level === "high" ? 0 : 1) || Date.parse(b.ts) - Date.parse(a.ts));
  if (!items.length) return X.t("news_none") + updated(data, X);
  let total = 0;
  const blocks = items.slice(0, 8).map((n) => {
    let s = `${n.level === "high" ? "🔴" : "🟡"} <b>${esc(newsField(n, "title", X.lang))}</b>`;
    const sum = aiSum(n, X.lang);
    const lead = newsField(n, "lead", X.lang);
    if (sum) s += `\n💡 ${esc(sum)}`;
    else if (lead) s += `\n${esc(lead.length > 220 ? lead.slice(0, 219) + "…" : lead)}`;
    const tk = (n.tk || []).map((x) => "$" + x.replace("MOEX:", "")).join(" ");
    const tags = (n.tags || []).slice(0, 3).map((x) => "#" + tagName(x, X.lang)).join(" ");
    s += `\n<i>${esc((n.sources || []).map((x) => sourceName(x, X.lang)).join(", "))} · ${X.date(n.ts, { hour: "2-digit", minute: "2-digit" })}` +
      `${tk ? " · " + esc(tk) : ""}${tags ? " · " + esc(tags) : ""}</i>`;
    if (/^https?:\/\//.test(n.link || "")) s += ` · <a href="${esc(n.link)}">${X.t("read")}</a>`;
    return s;
  }).filter((b) => (total += b.length + 2) < 3800);
  return X.t("news_head") + "\n\n" + blocks.join("\n\n") + updated(data, X);
}

const MARKET_ROWS = ["S&P", "Nasdaq", "DAX", "NKY", "IMOEX", "Brent", "Золото", "EUR/USD", "USD/RUB", "CNY/RUB", "UST10", "BTC"];
const ROW_NAME = { en: { "USD/RUB": "USD/RUB (CBR)", "CNY/RUB": "CNY/RUB (CBR)", BTC: "Bitcoin" },
  ru: { "USD/RUB": "USD/RUB (ЦБ)", "CNY/RUB": "CNY/RUB (ЦБ)", BTC: "Биткоин", IMOEX: "Мосбиржа" },
  zh: { "USD/RUB": "美元/卢布（俄央行）", "CNY/RUB": "人民币/卢布（俄央行）" },
  ar: { "USD/RUB": "الدولار/الروبل (المركزي الروسي)", "CNY/RUB": "اليوان/الروبل (المركزي الروسي)" } };

export function marketsText(data, lang = "en") {
  const X = L(lang);
  const by = {};
  for (const q of data.market || []) by[q.id] = q;
  const lines = MARKET_ROWS.filter((id) => by[id]).map((id) => {
    const q = by[id], c = q.change;
    const name = ROW_NAME[X.lang][id] || mktName(id, X.lang) || id;
    const px = q.value != null ? (q.prefix || "") + X.fmt(q.value, q.digits != null ? q.digits : 2) + (q.suffix || "") : q.price;
    return `${arrow(c)} ${esc(name)}: <b>${esc(px)}</b> ${c != null ? X.pct(c, 1) : ""}`;
  });
  if (!lines.length) return X.t("markets_none") + updated(data, X);
  return X.t("markets_head") + "\n\n" + lines.join("\n") + updated(data, X);
}

export function calendarText(data, lang = "en") {
  const X = L(lang);
  const now = Date.now(), until = now + 48 * 3600e3;
  const ev = (data.calendar || []).filter((e) => {
    const ts = Date.parse(e.ts);
    return ts >= now - 3600e3 && ts <= until;
  });
  if (!ev.length) return X.t("cal_none");
  let last = "", out = X.t("cal_head");
  for (const e of ev.slice(0, 20)) {
    const day = X.date(e.ts, { weekday: "long", day: "numeric", month: "long" });
    if (day !== last) { out += `\n\n<b>${esc(day)}</b>`; last = day; }
    const extra = [e.actual ? `${X.t("actual")} <b>${esc(e.actual)}</b>` : "", e.forecast ? `${X.t("fcst")} ${esc(e.forecast)}` : "",
      e.previous ? `${X.t("prev")} ${esc(e.previous)}` : ""].filter(Boolean).join(", ");
    const title = X.lang === "en" ? e.title : e["title_" + X.lang] || e.title;
    out += `\n${e.impact === "High" ? "🔴" : "🟡"} ${X.date(e.ts, { hour: "2-digit", minute: "2-digit" })} ${e.flag || ""} ${esc(title)}`
      + (extra ? ` <i>(${extra})</i>` : "");
    if (out.length > 3800) break;
  }
  return out + "\n\n" + X.t("cal_legend");
}

function usd(v, X) {
  if (!v) return "$0";
  return X.money(v);
}

function usdRange(a, b, X) {
  const no = { en: "amount not stated", ru: "сумма не указана", zh: "未注明金额", ar: "المبلغ غير مذكور" };
  const over = { en: "over ", ru: "более ", zh: "超过 ", ar: "أكثر من " };
  if (!a) return no[X.lang];
  if (b == null) return over[X.lang] + usd(a - 1, X);
  if (a === b) return usd(a, X);
  return usd(a, X) + "–" + usd(b, X);
}

export function tradesText(data, lang = "en") {
  const X = L(lang);
  const tr = data.trades || {};
  const icon = (x) => x === "buy" ? "🟢" : x === "exchange" ? "⚪" : "🔴";
  const type = (x) => TRADE_TYPE[X.lang][x] || { en: "trade", ru: "сделка", zh: "交易", ar: "صفقة" }[X.lang];
  const c = (tr.congress || []).slice(0, 6).map((x) =>
    `${icon(x.type)} <b>${esc(x.ticker)}</b> ${type(x.type)} · ${usdRange(x.amin, x.amax, X)}\n` +
    `<i>${esc(x.who)} (${esc(tradeLabel(x.where, X.lang))}) · ${X.t("trd_traded", X.dm(x.date), X.dm(x.disclosed))}</i>`);
  const i = (tr.insiders || []).slice(0, 6).map((x) =>
    `${icon(x.type)} <b>${esc(x.ticker)}</b> ${type(x.type)} ${usd(x.value, X)} — ${esc(x.company)}\n` +
    `<i>${esc(x.who)}${x.role ? ", " + esc(tradeLabel(x.role, X.lang)) : ""} · ${X.dm(x.date)}</i>`);
  if (!c.length && !i.length) return X.t("trd_none");
  let out = "";
  if (c.length) out += X.t("trd_congress") + "\n\n" + c.join("\n\n");
  if (i.length) out += (out ? "\n\n" : "") + X.t("trd_insiders") + "\n\n" + i.join("\n\n");
  return out;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
async function telegramUser(initData, env) {
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const check = [...p.entries()].map(([k, v]) => k + "=" + v).sort().join("\n");
  const secret = await hmac("WebAppData", env.TELEGRAM_BOT_TOKEN);
  if (!(await safeEqual(hex(await hmac(secret, check)), hash))) return null;
  if (Date.now() / 1000 - Number(p.get("auth_date") || 0) > TG_INIT_TTL) return null;
  try { return JSON.parse(p.get("user") || "null"); } catch { return null; }
}

const LOGIN_WINDOW = 15 * 60 * 1000;
const LOGIN_LOCK = 30 * 60;
const ALL = "all";
const misses = new Map();
const locks = new Map();

function clientIp(req) {
  return ipKey(req.headers.get("CF-Connecting-IP"));
}

function remember(map, key, value) {
  if (map.size > 2000) map.clear();
  map.set(key, value);
}

export function passwordOn(env) {
  return !!env.OWNER_ID && String(env.TERMINAL_PASSWORD || "").length >= PASS_MIN;
}

async function lockedOut(env, who) {
  const now = Date.now();
  const l = locks.get(who);
  if (l && now - l.checked < 60000) return l.until > now;
  const v = env.SUBS ? await env.SUBS.get("lock:" + who) : null;
  const until = v ? Number(v) || now + LOGIN_LOCK * 1000 : 0;
  remember(locks, who, { until, checked: now });
  return until > now;
}

async function lock(env, who, now) {
  const until = now + LOGIN_LOCK * 1000;
  remember(locks, who, { until, checked: now });
  console.log("owner password: too many wrong guesses, locked", who);
  if (env.SUBS) await env.SUBS.put("lock:" + who, String(until), { expirationTtl: LOGIN_LOCK });
}

async function miss(env, who, hash, max, now) {
  const m = misses.get(who);
  const cur = m && now - m.at < LOGIN_WINDOW ? m : { at: now, seen: new Set() };
  cur.seen.add(hash);
  if (cur.seen.size < max) {
    remember(misses, who, cur);
    return;
  }
  misses.delete(who);
  await lock(env, who, now);
}

async function ownerPassword(req, env, pass) {
  if (!passwordOn(env) || pass.length > 256) return false;
  const ip = clientIp(req);
  if (await lockedOut(env, ALL) || await lockedOut(env, ip)) return false;
  if (await safeEqual(pass, env.TERMINAL_PASSWORD)) {
    misses.delete(ip);
    return true;
  }
  const now = Date.now(), hash = await sha256hex(pass);
  await miss(env, ip, hash, LOGIN_MAX, now);
  await miss(env, ALL, hash, LOGIN_MAX_ALL, now);
  return false;
}

async function sessionKey(env) {
  return hmac("econnews-owner-session", env.TELEGRAM_BOT_TOKEN + "\n" + env.TERMINAL_PASSWORD);
}

async function sessionSig(env, exp) {
  return hex(await hmac(await sessionKey(env), "owner:" + String(env.OWNER_ID).trim() + ":" + exp));
}

export async function ownerSession(env, now = Date.now()) {
  const exp = Math.floor(now / 1000) + SESSION_TTL;
  return { token: exp + "." + await sessionSig(env, exp), exp };
}

async function sessionOk(env, token) {
  if (!passwordOn(env) || !env.TELEGRAM_BOT_TOKEN) return false;
  const m = /^(\d{9,11})\.([0-9a-f]{64})$/.exec(String(token || ""));
  if (!m) return false;
  const exp = Number(m[1]), now = Date.now() / 1000;
  if (exp < now || exp > now + SESSION_TTL + 300) return false;
  return safeEqual(await sessionSig(env, m[1]), m[2]);
}

async function loginApi(req, env) {
  const pass = req.headers.get("X-Owner-Key") || "";
  if (!pass || !(await ownerPassword(req, env, pass))) {
    return json({ ok: false, error: "wrong password" }, 200, { "Cache-Control": "no-store" });
  }
  const s = await ownerSession(env);
  return json({ ok: true, tier: "owner", token: s.token, exp: s.exp }, 200, { "Cache-Control": "no-store" });
}

async function whoIs(req, env) {
  const owner = () => ({ id: String(env.OWNER_ID).trim(), owner: true, name: "owner" });
  const token = req.headers.get("X-Owner-Token");
  if (token && await sessionOk(env, token)) return owner();
  const pass = req.headers.get("X-Owner-Key");
  if (pass && await ownerPassword(req, env, pass)) return owner();
  const init = req.headers.get("X-Tg-Init");
  if (init && env.TELEGRAM_BOT_TOKEN) {
    const u = await telegramUser(init, env);
    if (u && u.id) return { id: String(u.id), owner: isOwnerChat(env, u.id), name: [u.first_name, u.last_name].filter(Boolean).join(" ") };
  }
  return null;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
async function quoteApi(env, url) {
  const syms = (url.searchParams.get("s") || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 40);
  if (!syms.length) return json({ ok: false, error: "add s=AAPL,BTC" }, 400);
  const q = await getQuotes(env, syms);
  return json({ ok: true, ts: new Date().toISOString(), quotes: q }, 200, { "Cache-Control": "no-store" });
}

async function companyApi(env, url) {
  const s = url.searchParams.get("s") || "";
  if (!s) return json({ ok: false, error: "add s=AAPL" }, 400);
  const parts = (url.searchParams.get("parts") || COMPANY_PARTS.join(",")).split(",").filter((p) => COMPANY_PARTS.includes(p));
  const c = await getCompany(env, s, parts.length ? parts : COMPANY_PARTS, norm(url.searchParams.get("lang")));
  return json(c, 200, { "Cache-Control": "public, max-age=60" });
}

async function ipoApi(env) {
  return json(await getIpos(env), 200, { "Cache-Control": "public, max-age=900" });
}

async function corrApi(env, url) {
  const syms = (url.searchParams.get("s") || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (syms.length < 2) return json({ ok: false, error: "add at least two instruments: s=S%26P,GOLD" }, 400);
  return json(await getCorr(env, syms, url.searchParams.get("r") || "1y"), 200, { "Cache-Control": "public, max-age=600" });
}

async function historyApi(env, url) {
  const s = url.searchParams.get("s") || "";
  if (!s) return json({ ok: false, error: "add s=AAPL" }, 400);
  const h = await getHistory(env, s, url.searchParams.get("r") || "1y");
  return json(h, 200, { "Cache-Control": "public, max-age=600" });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
function deadline(ms = UPSTREAM_TIMEOUT) {
  return typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

async function finnhub(env) {
  const out = {};
  let err = "";
  await Promise.all(STOCKS.map(async (s) => {
    try {
      const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${s}&token=${encodeURIComponent(env.FINNHUB_API_KEY)}`,
        { cf: { cacheTtl: FREE_TTL - 5, cacheEverything: true }, signal: deadline() });
      if (!r.ok) throw new Error("Finnhub HTTP " + r.status);
      const x = await r.json();
      if (x && x.c) out[s] = { value: x.c, change: x.dp, base: x.pc };
    } catch (e) { err = String(e.message || e); }
  }));
  if (!Object.keys(out).length && err) throw new Error(err);
  return out;
}

let fxLast = {};

async function finnhubFx(env) {
  const resp = await within(fetch("https://ws.finnhub.io/?token=" + encodeURIComponent(env.FINNHUB_API_KEY), { headers: { Upgrade: "websocket" } }),
    UPSTREAM_TIMEOUT, null);
  if (!resp) throw new Error("Finnhub stream: no answer");
  const ws = resp.webSocket;
  if (!ws) throw new Error("Finnhub stream: HTTP " + resp.status);
  ws.accept();
  const got = {};
  const want = Object.keys(FH_FX).length;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 3000);
    let msgs = 0;
    const finish = () => { clearTimeout(timer); resolve(); };
    ws.addEventListener("message", (ev) => {
      if (++msgs > 300) return finish();
      if (typeof ev.data !== "string" || ev.data.indexOf('"trade"') < 0) return;
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type !== "trade") return;
      for (const x of m.data || []) {
        const id = FH_FX[x.s];
        if (id && x.p > 0) got[id] = { value: x.p, t: x.t };
      }
      if (Object.keys(got).length >= want) finish();
    });
    ws.addEventListener("close", finish);
    ws.addEventListener("error", finish);
    for (const s of Object.keys(FH_FX)) ws.send(JSON.stringify({ type: "subscribe", symbol: s }));
  });
  try { ws.close(1000, "done"); } catch {}
  fxLast = { ...fxLast, ...got };
  return { ...fxLast };
}

async function eodhd(env) {
  const ids = Object.keys(EOD), codes = ids.map((i) => EOD[i]);
  const url = `https://eodhd.com/api/real-time/${codes[0]}?s=${codes.slice(1).join(",")}&api_token=${encodeURIComponent(env.EODHD_API_KEY)}&fmt=json`;
  const r = await fetch(url, { signal: deadline() });
  if (!r.ok) throw new Error("EODHD HTTP " + r.status);
  let arr = await r.json();
  if (!Array.isArray(arr)) arr = [arr];
  const byCode = {};
  for (const x of arr) if (x && x.code) byCode[x.code] = x;
  const out = {};
  for (const id of ids) {
    const x = byCode[EOD[id]];
    if (!x || x.close == null || x.close === "NA") continue;
    out[id] = { value: +x.close, change: x.change_p != null && x.change_p !== "NA" ? +x.change_p : null };
  }
  return out;
}

export function trimQuotes(map, withBase = false) {
  const sig = (v) => Number(Number(v).toPrecision(7));
  const out = {};
  for (const [k, x] of Object.entries(map || {})) {
    if (!x || x.value == null || isNaN(x.value)) continue;
    const y = { value: sig(x.value) };
    if (x.change != null && !isNaN(x.change)) y.change = Math.round(x.change * 1000) / 1000;
    if (withBase && x.base != null && !isNaN(x.base)) y.base = sig(x.base);
    out[k] = y;
  }
  return out;
}

async function quotesApi(req, env, only, ctx) {
  const w = await whoIs(req, env);
  const owner = !!(w && w.owner);
  const paid = owner && !!env.EODHD_API_KEY;
  const res = { ok: true, tier: owner ? "owner" : "free", paid, refresh: paid ? OWNER_TTL : FREE_TTL,
    ts: new Date().toISOString(), stocks: {}, fx: {}, world: {}, errors: [] };
  const opts = { ctx, maxAge: QUOTES_MAX_AGE };
  const wait = [];
  const part = (name, load, put) => within(load.then(put, (e) => { res.errors.push(String(e && e.message || e)); })
    .then(() => true), QUOTES_WAIT, false).then((done) => { if (!done) wait.push(name); });
  const jobs = [];
  if (env.FINNHUB_API_KEY) {
    if (only !== "fx" && only !== "world") {
      jobs.push(part("stocks", swr("fh", paid ? OWNER_TTL : FREE_TTL, () => finnhub(env), opts), (q) => { res.stocks = q; }));
    }
    if (only !== "stocks" && only !== "world") jobs.push(part("fx", swr("fx", FREE_TTL, () => finnhubFx(env), opts), (q) => { res.fx = q; }));
  } else res.errors.push("no Finnhub key");
  if (only !== "stocks" && only !== "fx") {
    jobs.push(part("world", worldQuotes(FREE_TTL, opts), (a) => { res.world = { ...a, ...res.world }; }));
    if (paid) jobs.push(part("eod", swr("eod", OWNER_TTL, () => eodhd(env), opts), (b) => { res.world = { ...res.world, ...b }; }));
  }
  await Promise.all(jobs);
  if (wait.length) res.wait = wait;
  res.stocks = trimQuotes(res.stocks, true);
  res.fx = trimQuotes(res.fx);
  res.world = trimQuotes(res.world);
  for (const [name, key] of [["stocks", "fh"], ["fx", "fx"], ["world", "world"], ["eod", "eod"]]) {
    const m = memo[key];
    if (m && m.err && "value" in m && Date.now() - m.at > 60e3) {
      res.errors.push(`${name}: ${Math.round((Date.now() - m.at) / 60e3)} min old — ${m.err}`);
    }
  }
  return json(res, 200, { "Cache-Control": "no-store" });
}
