import { hex, hmac, pageJSON, pagesUrl, safeEqual, siteData } from "./lib.js";
import { newsField } from "./i18n.js";
import { COMPANY_PARTS, getCompany, getHistory, getQuotes, normRange } from "./market.js";
import { cotMarket, gridNow, tsaStats } from "./alt.js";
import { standings, weekOf } from "./league.js";

export const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const INFO = { name: "econnews", title: "EconNews terminal", version: "1.0.0" };

export async function mcpKey(env) {
  if (String(env.MCP || "").toLowerCase() === "off" || !env.TELEGRAM_BOT_TOKEN) return null;
  if (env.MCP_KEY && String(env.MCP_KEY).length >= 24) return String(env.MCP_KEY);
  return hex(await hmac(env.TELEGRAM_BOT_TOKEN, "econnews-mcp")).slice(0, 40);
}

const obj = (props, req = []) => ({ type: "object", properties: props, required: req, additionalProperties: false });
const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const int = (description, minimum, maximum) => ({ type: "integer", description, minimum, maximum });
const RO = { readOnlyHint: true, openWorldHint: true };

export const TOOLS = [
  { name: "news", title: "Key economic news", description: "Latest economy- and market-moving headlines collected by the bot, newest first.",
    inputSchema: obj({ limit: int("How many items, 1-50", 1, 50), q: str("Only items whose title or tags contain this text") }) },
  { name: "quotes", title: "Quotes", description: "Live quotes for US stocks (AAPL), crypto (BTC), Moscow Exchange (MOEX:SBER) and market ids (S&P, Brent, Gold, EURUSD).",
    inputSchema: obj({ symbols: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 40, description: "Tickers" } }, ["symbols"]) },
  { name: "company", title: "Company data", description: "Company profile, financials, earnings, analyst ratings, holders, dividends, filings, options and peers.",
    inputSchema: obj({ symbol: str("US ticker, e.g. AAPL"), parts: { type: "array", items: { type: "string", enum: COMPANY_PARTS }, description: "Sections to include; all if omitted" } }, ["symbol"]) },
  { name: "history", title: "Price history", description: "Daily or intraday closing prices.",
    inputSchema: obj({ symbol: str("Ticker or market id"), range: str("Range", { enum: ["1d", "5d", "1m", "3m", "6m", "ytd", "1y", "2y", "5y"] }) }, ["symbol"]) },
  { name: "calendar", title: "Economic calendar", description: "Scheduled macro releases and central bank events for the next days with forecast, previous and actual values.",
    inputSchema: obj({}) },
  { name: "rates", title: "Rates", description: "Central bank policy rates, government bond yield curves, money market rates and Fed rate expectations by meeting.",
    inputSchema: obj({}) },
  { name: "gov_contracts", title: "US government contracts", description: "US federal contract actions of $10M and more over the last 45 days (USAspending.gov), with listed-company tickers where known.",
    inputSchema: obj({ q: str("Recipient name or ticker filter"), days: int("Only the last N days, 1-45", 1, 45), limit: int("Max rows, 1-100", 1, 100) }) },
  { name: "prediction_markets", title: "Prediction markets", description: "Kalshi and Polymarket probabilities for Fed decisions, inflation, growth, jobs and recession.",
    inputSchema: obj({ category: str("Category", { enum: ["fed", "prices", "growth", "jobs", "economy"] }) }) },
  { name: "cot", title: "Futures positioning (CFTC COT)", description: "Speculators' net futures positions with weekly change, share of open interest and 3-year percentile. Without a market, a summary of all 42 markets.",
    inputSchema: obj({ market: str("Market code (ES, NQ, ZN, 6E, GC, CL, BTC...) or name"), weeks: int("Weeks of history for one market, 0-156", 0, 156) }) },
  { name: "power_grid", title: "US electricity demand", description: "Hourly US Lower-48 power demand vs forecast, a week and a year ago, generation by fuel and regional demand (EIA-930).",
    inputSchema: obj({}) },
  { name: "business_jets", title: "Business jets", description: "Business jets at 16 major business airfields now, with daily and 7-day averages (ADS-B, adsb.lol).",
    inputSchema: obj({}) },
  { name: "short_volume", title: "Off-exchange short volume", description: "FINRA daily short share of off-exchange volume vs its 20-day average. Without a symbol, the biggest moves among watched symbols.",
    inputSchema: obj({ symbol: str("Ticker") }) },
  { name: "attention", title: "Attention", description: "English Wikipedia daily views for economic topics (recession, inflation, layoffs, bank run...) vs a usual day.",
    inputSchema: obj({}) },
  { name: "air_travel", title: "US air travel", description: "TSA checkpoint numbers: latest day, vs a year ago, 7-day average and year to date.",
    inputSchema: obj({}) },
  { name: "league", title: "Practice league", description: "This week's standings in the bot's practice-account league.",
    inputSchema: obj({}) },
].map((t) => ({ ...t, annotations: RO }));

class ToolError extends Error {}
const page = (env, name, ttl) => pageJSON(env, name, ttl).catch(() => { throw new ToolError(name.replace(".json", "") + " data is not available yet"); });
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const clamp = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);

const RUN = {
  async news(env, a) {
    const d = await siteData(env);
    const q = String(a.q || "").toLowerCase();
    const items = (d.news || []).map((n) => ({ title: newsField(n, "title", "en"), lead: newsField(n, "lead", "en") || undefined, time: n.ts,
      sources: n.sources, tags: n.tags, level: n.level, tickers: n.tk, link: n.link, summary: n.ai ? newsField(n.ai, "sum", "en") || undefined : undefined }))
      .filter((n) => !q || (n.title || "").toLowerCase().includes(q) || (n.tags || []).some((x) => String(x).toLowerCase().includes(q)));
    return { updated: d.updated, items: items.slice(0, clamp(a.limit, 1, 50, 20)) };
  },
  async quotes(env, a) {
    const s = (Array.isArray(a.symbols) ? a.symbols : []).map(String).filter(Boolean).slice(0, 40);
    if (!s.length) throw new ToolError("symbols is required");
    return { ts: new Date().toISOString(), quotes: await getQuotes(env, s) };
  },
  async company(env, a) {
    if (!a.symbol) throw new ToolError("symbol is required");
    const parts = (Array.isArray(a.parts) ? a.parts : []).filter((p) => COMPANY_PARTS.includes(p));
    return getCompany(env, String(a.symbol), parts.length ? parts : COMPANY_PARTS, "en");
  },
  async history(env, a) {
    if (!a.symbol) throw new ToolError("symbol is required");
    const h = await getHistory(env, String(a.symbol), normRange(a.range || "1y"));
    const n = Math.min((h.t || []).length, 400), off = (h.t || []).length - n;
    return { name: h.name, cur: h.cur, range: a.range || "1y", points: (h.t || []).slice(off).map((t, i) => [new Date(t * 1000).toISOString().slice(0, 16), h.c[off + i]]) };
  },
  async calendar(env) {
    const d = await siteData(env);
    return { updated: d.updated, events: (d.calendar || []).map((e) => pick(e, ["ts", "country", "flag", "title", "impact", "actual", "forecast", "previous"])) };
  },
  async rates(env) {
    const d = await page(env, "rates.json", 600);
    return { updated: d.updated, central_banks: (d.cb || []).map((c) => pick(c, ["c", "name", "rate", "lo", "hi", "prev", "since"])),
      money_market: d.mm, curves: Object.fromEntries(Object.entries(d.curves || {}).map(([k, c]) => [k, pick(c, ["name", "date", "t", "y", "w"])])), fed_expectations: d.wirp };
  },
  async gov_contracts(env, a) {
    const d = await page(env, "govc.json", 900);
    const q = String(a.q || "").toUpperCase();
    const days = clamp(a.days, 1, 45, 45);
    const cut = new Date(Date.parse((d.to || d.updated.slice(0, 10)) + "T00:00:00Z") - (days - 1) * 864e5).toISOString().slice(0, 10);
    const rows = (d.actions || []).filter((x) => x.d >= cut && (!q || x.tk === q || String(x.r || "").toUpperCase().includes(q)));
    return { updated: d.updated, source: d.source, from: cut, to: d.to, total: rows.reduce((s, x) => s + x.a, 0), count: rows.length,
      actions: rows.slice(0, clamp(a.limit, 1, 100, 40)).map((x) => ({ date: x.d, amount: x.a, recipient: x.r, ticker: x.tk, agency: x.ag, sub_agency: x.sub,
        award_id: x.id, mod: x.mod, type: x.type, description: x.desc, naics: x.naics, psc: x.psc, url: x.u ? "https://www.usaspending.gov/award/" + x.u : undefined })) };
  },
  async prediction_markets(env, a) {
    const d = await page(env, "pred.json", 600);
    const ev = (d.events || []).filter((e) => !a.category || e.cat === a.category);
    return { updated: d.updated, events: ev.map((e) => ({ source: e.src, category: e.cat, title: e.t, ends: e.end, volume_24h: e.v24, url: e.u,
      outcomes: (e.o || []).map((o) => ({ name: o.n, probability: o.p, change_24h: o.ch })) })) };
  },
  async cot(env, a) {
    const d = await page(env, "cot.json", 3600);
    const view = (m) => ({ market: m.k, name: m.n[0], group: m.g, report_date: m.d, speculators: m.ds === "tff" ? "leveraged funds" : "managed money",
      net: m.net, change: m.ch, pct_open_interest: m.pct_oi, pctile_3y: m.p3, pctile_1y: m.p1, cot_index: m.idx, other_net: m.oth, dealer_or_swap_net: m.dlr,
      open_interest: m.oi, open_interest_change: m.oich });
    if (a.market) {
      const m = cotMarket(d, a.market);
      if (!m) throw new ToolError("unknown market; known: " + (d.markets || []).map((x) => x.k).join(", "));
      const w = clamp(a.weeks, 0, 156, 12);
      return { ...view(m), history: w ? (m.h || []).slice(-w).map(([dd, net, oi]) => ({ date: dd, net, open_interest: oi })) : undefined };
    }
    return { asof: d.asof, markets: (d.markets || []).map(view) };
  },
  async power_grid(env) {
    const d = await page(env, "grid.json", 900);
    const g = gridNow(d);
    if (!g) throw new ToolError("grid data is not available yet");
    return { updated: d.updated, unit: "MW (hourly average)", hour_utc: new Date(g.t * 1000).toISOString().slice(0, 13) + ":00", demand: g.v, forecast: g.fc,
      week_ago: g.wk, year_ago: g.ly, peak_24h: g.pk,
      generation: ((d.mix && d.mix.fuels) || []).map((f) => ({ fuel: f.n[0], mw: f.v, share_pct: f.sh })),
      regions: (d.regions || []).map((r) => ({ region: r.n[0], demand: r.d, forecast: r.df, week_ago: r.wk, peak_24h: r.pk })) };
  },
  async business_jets(env) {
    const d = await page(env, "jets.json", 900);
    const tot = d.total || [];
    return { updated: d.updated, radius_nm: d.radius_nm, below_ft: d.ceiling_ft, total_now: tot.length ? tot[tot.length - 1][1] : null,
      airfields: (d.fields || []).map((f) => ({ icao: f.id, name: f.name, city: f.city, now: f.now, avg_24h: f.d1, avg_7d: f.d7, max_14d: f.mx, makers: f.mk, checked: f.t ? new Date(f.t * 1000).toISOString() : undefined })) };
  },
  async short_volume(env, a) {
    const d = await page(env, "shortvol.json", 1800);
    const row = (r) => ({ symbol: r.s, short_volume: r.sv, total_volume: r.tv, short_pct: r.r, avg_20d_pct: r.r20, change_pp: r.dz });
    if (a.symbol) {
      const s = String(a.symbol).toUpperCase();
      const r = (d.rows || []).find((x) => x.s === s);
      if (!r) throw new ToolError(s + " is not in today's FINRA file");
      return { date: d.date, ...row(r), history: (d.dates || []).map((dd, i) => [dd, r.h[i]]) };
    }
    return { date: d.date, note: "off-exchange volume only (TRF, ADF, ORF); not short interest", rows: (d.rows || []).filter((r) => r.w).map(row) };
  },
  async attention(env) {
    const d = await page(env, "attention.json", 3600);
    return { updated: d.updated, source: d.source, topics: (d.topics || []).map((t) => ({ topic: t.n[0], article: t.k, group: t.g, date: t.d, views: t.v, avg_7d: t.w7,
      usual: t.med, vs_usual: t.x, avg_7d_vs_usual: t.x7, peak: t.pk, peak_date: t.pkd })) };
  },
  async air_travel(env) {
    const d = await page(env, "tsa.json", 3600);
    const s = tsaStats(d.days);
    if (!s) throw new ToolError("TSA data is not available yet");
    return { updated: d.updated, via: d.via, date: s.d, screened: s.n, same_weekday_year_ago: s.ly, avg_7d: s.w7, avg_7d_year_ago: s.w7ly, ytd: s.ytd, ytd_year_ago: s.ytdLy,
      last_14_days: (d.days || []).slice(-14) };
  },
  async league(env) {
    if (!env.SUBS) throw new ToolError("no storage");
    const w = weekOf();
    const rows = await standings(env, w.id);
    return { week: w, players: rows.length, table: rows.slice(0, 20).map((r) => ({ rank: r.rank, nick: r.nick, equity: Math.round(r.eq * 100) / 100, return_pct: Math.round(r.ret * 100) / 100, trades: r.trades })) };
  },
};

const rpc = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcErr = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const out = (body, status = 200, headers = {}) => new Response(body == null ? null : JSON.stringify(body), { status,
  headers: { ...(body == null ? {} : { "Content-Type": "application/json" }), "Cache-Control": "no-store", ...headers } });

async function authorized(req, env, url) {
  const key = await mcpKey(env);
  if (!key) return false;
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") || "");
  const given = m ? m[1] : (/^\/mcp\/([A-Za-z0-9_-]{24,128})\/?$/.exec(url.pathname) || [])[1];
  return !!given && safeEqual(given, key);
}

function originOk(req, env) {
  const o = req.headers.get("Origin");
  if (!o) return true;
  try { return o === new URL(pagesUrl(env)).origin; } catch { return false; }
}

export async function handleMcp(req, env, url) {
  if (!originOk(req, env)) return out(rpcErr(null, -32600, "origin not allowed"), 403);
  if (!(await authorized(req, env, url))) return out(rpcErr(null, -32001, "unauthorized"), 401, { "WWW-Authenticate": 'Bearer realm="econnews"' });
  if (req.method === "GET" || req.method === "DELETE") return out(null, 405, { Allow: "POST" });
  if (req.method !== "POST") return out(null, 405, { Allow: "POST" });
  const pv = req.headers.get("MCP-Protocol-Version");
  if (pv && !VERSIONS.includes(pv)) return out(rpcErr(null, -32600, "unsupported protocol version " + pv), 400);
  let msg;
  try { msg = await req.json(); } catch { return out(rpcErr(null, -32700, "parse error"), 400); }
  if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0") return out(rpcErr(null, -32600, "invalid request"), 400);
  if (msg.method === undefined) return out(null, 202);
  if (msg.id === undefined || msg.id === null) return out(null, 202);
  const id = msg.id, p = msg.params || {};
  switch (msg.method) {
    case "initialize": {
      const v = VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0];
      return out(rpc(id, { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: INFO,
        instructions: "Read-only market data from the EconNews bot and terminal: news, quotes, company data, rates, and alternative data (government contracts, prediction markets, COT positioning, power demand, business jets, short volume, Wikipedia attention, TSA air travel)." }));
    }
    case "ping": return out(rpc(id, {}));
    case "tools/list": return out(rpc(id, { tools: TOOLS }));
    case "tools/call": {
      const fn = RUN[p.name];
      if (!fn) return out(rpcErr(id, -32602, "unknown tool: " + p.name));
      try {
        const res = await fn(env, p.arguments && typeof p.arguments === "object" ? p.arguments : {});
        return out(rpc(id, { content: [{ type: "text", text: JSON.stringify(res) }], structuredContent: res, isError: false }));
      } catch (e) {
        const text = e instanceof ToolError ? e.message : "failed: " + String(e && e.message || e).slice(0, 200);
        return out(rpc(id, { content: [{ type: "text", text }], isError: true }));
      }
    }
    default: return out(rpcErr(id, -32601, "method not found: " + msg.method));
  }
}
