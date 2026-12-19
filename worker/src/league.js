import { cached, memo } from "./lib.js";
import { t } from "./i18n.js";
import { getQuotes, parseSymbol } from "./market.js";

export const START = 100000, MAX_POS = 20, MAX_TRADES = 100, POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const NICK = /^[\p{L}\p{N}][\p{L}\p{N} _.\-]{1,19}$/u;
const STALE = 15 * 60;
const acct = (w, id) => `lg:${w}:${id}`;

export function etParts(now) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, wd: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday), min: +p.hour * 60 + +p.minute };
}

const shift = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const span = (mon) => ({ id: mon, start: mon, end: shift(mon, 4) });

export function weekOf(now = Date.now()) {
  const { date, wd, min } = etParts(now);
  const next = wd >= 5 || (wd === 4 && min >= 16 * 60);
  return span(next ? shift(date, 7 - wd) : shift(date, -wd));
}

export const prevWeek = (w) => span(shift(w, -7));

const day = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const iso = (dt) => dt.toISOString().slice(0, 10);
const nth = (y, m, wd, n) => { const d = day(y, m, 1); d.setUTCDate(1 + ((wd - d.getUTCDay() + 7) % 7) + 7 * (n - 1)); return d; };
const lastWd = (y, m, wd) => { const d = day(y, m + 1, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() - wd + 7) % 7)); return d; };
const observed = (y, m, d) => { const x = day(y, m, d), w = x.getUTCDay(); if (w === 6) x.setUTCDate(d - 1); if (w === 0) x.setUTCDate(d + 1); return x; };

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return day(y, Math.floor(n / 31), (n % 31) + 1);
}

const HOLS = {};
export function nyseHolidays(y) {
  if (HOLS[y]) return HOLS[y];
  const gf = easter(y); gf.setUTCDate(gf.getUTCDate() - 2);
  const list = [nth(y, 1, 1, 3), nth(y, 2, 1, 3), gf, lastWd(y, 5, 1), observed(y, 6, 19), observed(y, 7, 4), nth(y, 9, 1, 1), nth(y, 11, 4, 4), observed(y, 12, 25)];
  if (day(y, 1, 1).getUTCDay() !== 6) list.push(observed(y, 1, 1));
  return (HOLS[y] = new Set(list.map(iso)));
}

export function usSession(date) {
  const y = +date.slice(0, 4), w = day(y, +date.slice(5, 7), +date.slice(8, 10)).getUTCDay();
  if (w === 0 || w === 6 || nyseHolidays(y).has(date)) return null;
  const thanks = nth(y, 11, 4, 4); thanks.setUTCDate(thanks.getUTCDate() + 1);
  const early = date === iso(thanks) || ((date.slice(5) === "07-03" || date.slice(5) === "12-24") && w >= 1 && w <= 4);
  return { open: 9 * 60 + 30, close: early ? 13 * 60 : 16 * 60 };
}

export function usOpen(now = Date.now()) {
  const { date, min } = etParts(now), s = usSession(date);
  return !!s && min >= s.open && min < s.close;
}

export function cleanNick(raw) {
  const n = String(raw || "").replace(/\s+/g, " ").trim();
  return NICK.test(n) ? n : null;
}

export function parseAmount(raw) {
  const s = String(raw || "").trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\$?\d+(\.\d+)?\$?$/.test(s)) return null;
  const n = parseFloat(s.replace(/\$/g, ""));
  return n > 0 ? { n, usd: s.includes("$") } : null;
}

async function readJSON(env, key) {
  const raw = await env.SUBS.get(key);
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

async function listIds(env, w) {
  const out = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: `lg:${w}:`, cursor });
    for (const k of page.keys) out.push(k.name.slice(`lg:${w}:`.length));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

async function ids(env, w, full) {
  const idx = (await readJSON(env, "lgp:" + w)) || [];
  if (!full) return idx;
  return [...new Set([...idx, ...(await listIds(env, w))])];
}

export const MAX_LIVE = 40;

async function pricesFor(env, syms) {
  const out = {};
  const us = syms.filter((s) => (parseSymbol(s) || {}).kind === "us").slice(0, MAX_LIVE), cr = syms.filter((s) => (parseSymbol(s) || {}).kind === "crypto");
  for (let i = 0; i < us.length; i += 20) Object.assign(out, await getQuotes(env, us.slice(i, i + 20)).catch(() => ({})));
  if (cr.length) Object.assign(out, await getQuotes(env, cr.slice(0, 40)).catch(() => ({})));
  return out;
}

export function biggest(accts) {
  const v = {};
  for (const a of accts) for (const [s, x] of Object.entries(a.pos || {})) v[s] = (v[s] || 0) + x.q * (x.lp || x.c);
  return Object.keys(v).sort((x, y) => v[y] - v[x]);
}

export function valueOf(a, quotes) {
  let eq = a.cash, top = null, topV = 0;
  const pos = Object.entries(a.pos || {}).map(([s, x]) => {
    const q = quotes[s] || {};
    const px = q.px > 0 ? q.px : x.lp || x.c;
    const val = px * x.q;
    eq += val;
    if (val > topV) { topV = val; top = s; }
    return { s, q: x.q, c: x.c, px, ch: q.px > 0 ? q.ch ?? null : null, val, pl: (px - x.c) * x.q };
  });
  return { eq, ret: (eq / START - 1) * 100, pos, top };
}

export async function standings(env, w, fresh = false, full = false) {
  const load = async () => {
    const list = await ids(env, w, full);
    const accts = (await Promise.all(list.map((id) => readJSON(env, acct(w, id))))).map((a, i) => (a ? { id: list[i], ...a } : null)).filter(Boolean);
    const syms = biggest(accts);
    const quotes = syms.length ? await pricesFor(env, syms) : {};
    const rows = accts.map((a) => ({ id: a.id, nick: a.nick, trades: a.tr || 0, cash: a.cash, ...valueOf(a, quotes) }));
    rows.sort((x, y) => y.eq - x.eq || x.trades - y.trades || (x.nick < y.nick ? -1 : 1));
    rows.forEach((r, i) => { r.rank = i + 1; });
    return rows;
  };
  if (fresh) delete memo["league:" + w];
  return cached("league:" + w, 120, load);
}

export async function finalize(env, now = Date.now()) {
  if (!env.SUBS) return { skipped: true };
  const last = prevWeek(weekOf(now).id);
  if (await env.SUBS.get("lgw:" + last.id)) return { done: true };
  const rows = await standings(env, last.id, true, true);
  const n = rows.length;
  const table = rows.map((r) => ({ id: r.id, nick: r.nick, rank: r.rank, eq: Math.round(r.eq * 100) / 100, ret: Math.round(r.ret * 100) / 100, pts: POINTS[r.rank - 1] || 0 }));
  if (n) {
    const season = (await readJSON(env, "lgs")) || {};
    for (const r of table) {
      const s = season[r.id] || { nick: r.nick, pts: 0, weeks: 0, wins: 0, best: null };
      s.nick = r.nick; s.pts += r.pts; s.weeks += 1; s.wins += r.rank === 1 ? 1 : 0; s.best = s.best == null ? r.ret : Math.max(s.best, r.ret);
      season[r.id] = s;
      const hist = (await readJSON(env, "lgh:" + r.id)) || [];
      if (!hist.some((x) => x.start === last.start)) hist.unshift({ start: last.start, end: last.end, rank: r.rank, n, ret: r.ret, pts: r.pts });
      await env.SUBS.put("lgh:" + r.id, JSON.stringify(hist.slice(0, 52)));
    }
    await env.SUBS.put("lgs", JSON.stringify(season));
    delete memo["league:season"];
  }
  await env.SUBS.put("lgw:" + last.id, JSON.stringify({ week: last, n, table }));
  return { week: last.id, n };
}

async function season(env) {
  return cached("league:season", 300, async () => (await readJSON(env, "lgs")) || {});
}

async function view(env, id, w) {
  const [rows, s, a, hist, nick] = await Promise.all([standings(env, w.id), season(env), readJSON(env, acct(w.id, id)), readJSON(env, "lgh:" + id), env.SUBS.get("lgn:" + id)]);
  const mine = rows.find((r) => r.id === id);
  let me = { joined: !!a, nick: (a && a.nick) || nick || "", past: hist || [] };
  if (a) {
    const v = mine || { ...valueOf(a, await pricesFor(env, Object.keys(a.pos || {}))), rank: null };
    me = { ...me, cash: a.cash, trades: a.tr || 0, eq: v.eq, ret: v.ret, rank: v.rank, pos: v.pos };
  }
  const seasonRows = Object.entries(s).map(([pid, x]) => ({ nick: x.nick, pts: x.pts, weeks: x.weeks, wins: x.wins, best: x.best, me: pid === id }))
    .sort((x, y) => y.pts - x.pts || y.wins - x.wins).slice(0, 30);
  return { ok: true, week: w, start: START, players: rows.length + (a && !mine ? 1 : 0), me,
    table: rows.slice(0, 50).map((r) => ({ rank: r.rank, nick: r.nick, eq: r.eq, ret: r.ret, trades: r.trades, top: r.top, me: r.id === id })),
    season: seasonRows };
}

async function join(env, id, raw, w, lang) {
  const nick = cleanNick(raw);
  if (!nick) return t(lang, "lg_e_nick");
  const key = "lgnick:" + nick.toLowerCase();
  const owner = await env.SUBS.get(key);
  if (owner && owner !== id) return t(lang, "lg_e_taken");
  const old = await env.SUBS.get("lgn:" + id);
  if (old && old.toLowerCase() !== nick.toLowerCase()) await env.SUBS.delete("lgnick:" + old.toLowerCase());
  if (!owner) await env.SUBS.put(key, id);
  if (old !== nick) await env.SUBS.put("lgn:" + id, nick);
  const a = await readJSON(env, acct(w.id, id));
  if (!a) {
    await env.SUBS.put(acct(w.id, id), JSON.stringify({ nick, cash: START, pos: {}, tr: 0, at: Date.now() }));
    const idx = (await readJSON(env, "lgp:" + w.id)) || [];
    if (!idx.includes(id)) await env.SUBS.put("lgp:" + w.id, JSON.stringify([...idx, id]));
  } else if (a.nick !== nick) await env.SUBS.put(acct(w.id, id), JSON.stringify({ ...a, nick }));
  delete memo["league:" + w.id];
  return null;
}

async function trade(env, id, body, w, lang, now) {
  const a = await readJSON(env, acct(w.id, id));
  if (!a) return t(lang, "lg_e_join");
  const p = parseSymbol(body.s);
  const amt = parseAmount(body.amt);
  const side = Number(body.side) === -1 ? -1 : 1;
  if (!p || !amt) return t(lang, "lg_e_args");
  if (p.kind !== "us" && p.kind !== "crypto") return t(lang, "lg_e_usd");
  if ((a.tr || 0) >= MAX_TRADES) return t(lang, "lg_e_limit");
  if (p.kind === "us" && !usOpen(now)) return t(lang, "lg_e_closed", p.key);
  const q = (await getQuotes(env, [p.key]))[p.key];
  if (!q || !(q.px > 0)) return t(lang, "lg_e_price", p.key);
  if (q.cur !== "$") return t(lang, "lg_e_usd");
  if (p.kind === "us" && !(q.t > 0 && now / 1000 - q.t < STALE)) return t(lang, "lg_e_closed", p.key);
  const qty = Math.round((amt.usd ? amt.n / q.px : amt.n) * 1e6) / 1e6, cost = qty * q.px;
  const pos = a.pos || {}, have = pos[p.key];
  if (!(qty > 0) || cost < 1) return t(lang, "lg_e_small");
  if (side > 0) {
    if (cost > a.cash + 1e-6) return t(lang, "lg_e_cash", "$" + a.cash.toFixed(2));
    if (!have && Object.keys(pos).length >= MAX_POS) return t(lang, "lg_e_maxpos", MAX_POS);
    const nq = Math.round(((have ? have.q : 0) + qty) * 1e6) / 1e6;
    pos[p.key] = { q: nq, c: have ? (have.q * have.c + cost) / nq : q.px, lp: q.px };
    a.cash -= cost;
  } else {
    if (!have || qty > have.q + 1e-9) return t(lang, "lg_e_hold", String(have ? have.q : 0));
    have.q = Math.round((have.q - qty) * 1e6) / 1e6; have.lp = q.px; a.cash += cost;
    if (have.q < 1e-6) delete pos[p.key];
  }
  a.pos = pos; a.tr = (a.tr || 0) + 1; a.cash = Math.round(a.cash * 100) / 100; a.at = now;
  await env.SUBS.put(acct(w.id, id), JSON.stringify(a));
  delete memo["league:" + w.id];
  return null;
}

export async function leagueApi(req, env, who, lang = "en", now = Date.now()) {
  if (!env.SUBS) return { ok: false, error: t(lang, "rates_none") };
  if (!who) return { ok: false, error: t(lang, "lg_e_tg") };
  const id = String(who.id), w = weekOf(now);
  if (req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const err = body.op === "join" ? await join(env, id, body.nick, w, lang) : body.op === "trade" ? await trade(env, id, body, w, lang, now) : t(lang, "lg_e_args");
    if (err) return { ok: false, error: err };
  }
  return view(env, id, w);
}
