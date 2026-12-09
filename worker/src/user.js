import { esc, isOwnerChat, send, siteData } from "./lib.js";
import { L, getLang, newsField, sourceName, t } from "./i18n.js";
import { getQuotes, parseSymbol } from "./market.js";

export const MAX_WATCH = 40, MAX_PORT = 40, MAX_ALERTS_USER = 20, MAX_ALERT_USERS = 300;

export async function getUser(env, id) {
  const raw = await env.SUBS.get("p:" + id);
  let u = {};
  try { u = raw ? JSON.parse(raw) : {}; } catch { u = {}; }
  return { w: Array.isArray(u.w) ? u.w : [], p: Array.isArray(u.p) ? u.p : [] };
}

export async function saveUser(env, id, u) {
  const clean = { w: cleanWatch(u.w || []), p: cleanPort(u.p || []) };
  const text = JSON.stringify(clean);
  if ((await env.SUBS.get("p:" + id)) !== text) await env.SUBS.put("p:" + id, text);
  return clean;
}

export function cleanWatch(list) {
  const out = [];
  for (const raw of list) {
    const p = parseSymbol(raw);
    if (p && !out.includes(p.key)) out.push(p.key);
    if (out.length >= MAX_WATCH) break;
  }
  return out;
}

export function cleanPort(list) {
  const by = new Map();
  for (const x of list) {
    const p = parseSymbol(x && x.s);
    const q = Number(x && x.q), c = Number(x && x.c);
    if (!p || !isFinite(q) || q === 0 || !isFinite(c) || c < 0) continue;
    const old = by.get(p.key);
    if (old) {
      const nq = old.q + q;
      by.set(p.key, { s: p.key, q: nq, c: nq ? (old.q * old.c + q * c) / nq : 0 });
    } else by.set(p.key, { s: p.key, q, c });
    if (by.size >= MAX_PORT) break;
  }
  return [...by.values()].map((x) => ({ s: x.s, q: Math.round(x.q * 1e6) / 1e6, c: Math.round(x.c * 1e6) / 1e6 }));
}

export async function portfolioView(env, port) {
  const quotes = port.length ? await getQuotes(env, port.map((x) => x.s)) : {};
  let value = 0, cost = 0, day = 0;
  const rows = port.map((x) => {
    const q = quotes[x.s] || {};
    const px = q.px != null ? q.px : null;
    const val = px != null ? px * x.q : null;
    const pl = val != null ? val - x.c * x.q : null;
    if (val != null) {
      value += val; cost += x.c * x.q;
      if (q.ch != null) day += val - val / (1 + q.ch / 100);
    }
    return { s: x.s, q: x.q, c: x.c, px, ch: q.ch, cur: q.cur || "", name: q.name, val, pl, plp: pl != null && x.c ? (px / x.c - 1) * 100 : null };
  });
  return { rows, value, cost, pl: value - cost, plp: cost ? (value / cost - 1) * 100 : null, day, dayp: value ? day / (value - day) * 100 : null };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const LEGACY = "alerts", INDEX = "aidx", NEWS_TS = "anews";
const akey = (id) => "a:" + id;

function parseList(raw) {
  let a = {};
  try { a = raw ? JSON.parse(raw) : {}; } catch { a = {}; }
  return { list: Array.isArray(a.list) ? a.list : [], nid: Number(a.nid) || 1 };
}

async function writeUserAlerts(env, id, a) {
  if (a.list.length) await env.SUBS.put(akey(id), JSON.stringify({ list: a.list, nid: a.nid }));
  else if ((await env.SUBS.get(akey(id))) !== null) await env.SUBS.delete(akey(id));
}

async function readIndex(env) {
  let ids = [];
  try { ids = JSON.parse((await env.SUBS.get(INDEX)) || "[]"); } catch { ids = []; }
  return Array.isArray(ids) ? [...new Set(ids.map(String))] : [];
}

export async function migrateAlerts(env) {
  const raw = await env.SUBS.get(LEGACY);
  if (raw === null) return false;
  let newsTs = "";
  try { newsTs = JSON.parse(raw).news_ts || ""; } catch {  }
  const by = {};
  for (const x of parseList(raw).list) if (x && x.c != null) (by[String(x.c)] = by[String(x.c)] || []).push(x);
  for (const [id, list] of Object.entries(by)) {
    const cur = parseList(await env.SUBS.get(akey(id)));
    const have = new Set(cur.list.map((x) => String(x.id)));
    const merged = cur.list.concat(list.filter((x) => !have.has(String(x.id))));
    const nid = Math.max(cur.nid, ...merged.map((x) => (Number(x.id) || 0) + 1));
    await writeUserAlerts(env, id, { list: merged, nid });
  }
  const idx = await readIndex(env);
  const ids = [...new Set(idx.concat(Object.keys(by)))];
  if (ids.length !== idx.length) await env.SUBS.put(INDEX, JSON.stringify(ids));
  if (newsTs && !(await env.SUBS.get(NEWS_TS))) await env.SUBS.put(NEWS_TS, newsTs);
  await env.SUBS.delete(LEGACY);
  return true;
}

async function loadUserAlerts(env, id) {
  await migrateAlerts(env);
  return parseList(await env.SUBS.get(akey(id)));
}

async function reconcileIndex(env, idx) {
  const ids = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "a:", cursor });
    for (const k of page.keys) ids.push(k.name.slice(2));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  const same = ids.length === idx.length && ids.every((id) => idx.includes(id));
  if (!same) await env.SUBS.put(INDEX, JSON.stringify(ids));
  return ids;
}

export function parseAlert(text) {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  let m = /^(?:news|n|word|новост[иь]|слово)\s+(.{2,60})$/i.exec(t);
  if (m) return { k: "news", kw: m[1].trim().replace(/^["«]|["»]$/g, "") };
  m = /^(.+?)\s*(>=|<=|>|<|выше|ниже|above|below)\s*([\d\s.,]+)$/i.exec(t);
  if (m) {
    const p = parseSymbol(m[1]);
    const v = Number(m[3].replace(/\s/g, "").replace(",", "."));
    if (!p || !isFinite(v)) return null;
    const op = /[>]|выше|above/i.test(m[2]) ? ">" : "<";
    return { k: "px", s: p.key, op, v };
  }
  m = /^(.+?)\s+(?:±|\+-|chg\s*|change\s*|изм(?:енение)?\s*)?([\d.,]+)\s*%$/i.exec(t);
  if (m) {
    const p = parseSymbol(m[1]);
    const v = Number(m[2].replace(",", "."));
    if (!p || !isFinite(v) || v <= 0) return null;
    return { k: "chg", s: p.key, v };
  }
  m = /^(.+?)\s+([\d\s.,]+)$/.exec(t);
  if (m) {
    const p = parseSymbol(m[1]);
    const v = Number(m[2].replace(/\s/g, "").replace(",", "."));
    if (p && isFinite(v)) return { k: "px", s: p.key, op: "?", v };
  }
  return null;
}

export function alertText(a, lang = "en") {
  const X = L(lang);
  if (a.k === "news") return X.t("a_news", esc(a.kw));
  if (a.k === "chg") return X.t("a_chg", esc(a.s), X.fmt(a.v, a.v % 1 ? 1 : 0));
  return X.t("a_px", esc(a.s), a.op, X.price(a.v));
}

export async function addAlert(env, chatId, spec, lang = "en") {
  const id = String(chatId);
  const a = await loadUserAlerts(env, id);
  if (a.list.length >= MAX_ALERTS_USER) throw new Error(t(lang, "a_max_user", MAX_ALERTS_USER));
  const item = { id: a.nid++, c: id, t: new Date().toISOString(), ...spec };
  if (item.k === "px" && item.op === "?") {
    const q = (await getQuotes(env, [item.s]))[item.s];
    if (!q || q.px == null) throw new Error(t(lang, "a_no_price", item.s));
    item.op = item.v >= q.px ? ">" : "<";
  }
  const idx = await readIndex(env);
  const fresh = !idx.includes(id);
  if (fresh && idx.length >= MAX_ALERT_USERS && !isOwnerChat(env, id)) throw new Error(t(lang, "a_max_total"));
  a.list.push(item);
  await writeUserAlerts(env, id, a);
  if (fresh) await env.SUBS.put(INDEX, JSON.stringify(idx.concat(id)));
  return item;
}

export async function deleteAlert(env, chatId, id) {
  const a = await loadUserAlerts(env, String(chatId));
  const before = a.list.length;
  a.list = a.list.filter((x) => String(x.id) !== String(id));
  if (a.list.length === before) return false;
  await writeUserAlerts(env, String(chatId), a);
  return true;
}

export async function userAlerts(env, chatId) {
  return (await loadUserAlerts(env, String(chatId))).list;
}

const NEWS_FIELDS = ["title", "title_en", "title_ru", "original", "lead", "lead_en", "lead_ru"];

function newsHaystack(n) {
  const ai = n.ai || {};
  return NEWS_FIELDS.map((k) => n[k] || "").concat([ai.sum || "", ai.sum_ru || ""]).join(" ").toLowerCase();
}

export async function checkAlerts(env, now = new Date()) {
  await migrateAlerts(env);
  let idx = await readIndex(env);
  if (now.getUTCMinutes() < 2) idx = await reconcileIndex(env, idx);
  if (!idx.length) return { checked: 0, fired: 0 };
  const users = (await Promise.all(idx.map(async (id) => ({ id, list: parseList(await env.SUBS.get(akey(id))).list }))))
    .filter((u) => u.list.length);
  if (!users.length) return { checked: 0, fired: 0 };
  const owner = String(env.OWNER_ID || "").trim();
  const others = users.filter((u) => u.id !== owner);
  const turn = others.length ? Math.floor(now.getTime() / 120000) % others.length : 0;
  const order = users.filter((u) => u.id === owner).concat(others.slice(turn), others.slice(0, turn));
  const today = now.toISOString().slice(0, 10);
  const syms = [...new Set(order.flatMap((u) => u.list.filter((x) => x.k !== "news").map((x) => x.s)))];
  const quotes = syms.length ? await getQuotes(env, syms).catch(() => ({})) : {};
  const changes = new Map();
  const change = (id) => { if (!changes.has(id)) changes.set(id, { drop: new Set(), day: new Set() }); return changes.get(id); };
  let fired = 0, checked = 0;
  for (const u of order) {
    for (const x of u.list) {
      checked++;
      if (x.k === "news") continue;
      const q = quotes[x.s];
      if (!q || q.px == null) continue;
      const hit = x.k === "px" ? (x.op === ">" ? q.px >= x.v : q.px <= x.v)
        : x.k === "chg" ? q.ch != null && Math.abs(q.ch) >= x.v && x.day !== today : false;
      if (!hit) continue;
      const X = L(await getLang(env, u.id));
      const text = x.k === "px"
        ? X.t("fire_px", esc(x.s), x.op, X.price(x.v), X.price(q.px), X.pct(q.ch)) + X.t("fire_px_note")
        : X.t("fire_chg", esc(x.s), q.ch > 0, X.pct(q.ch), X.price(q.px)) + X.t("fire_chg_note", X.fmt(x.v, x.v % 1 ? 1 : 0));
      const r = await send(env, u.id, text);
      fired++;
      const gone = r && r.ok === false && /blocked|not found|deactivated/i.test(r.description || "");
      if (x.k === "chg" && !gone) change(u.id).day.add(String(x.id));
      else change(u.id).drop.add(String(x.id));
    }
  }
  const newsUsers = order.filter((u) => u.list.some((x) => x.k === "news"));
  if (newsUsers.length) {
    const d = await siteData(env).catch(() => null);
    const prev = (await env.SUBS.get(NEWS_TS)) || "";
    const since = Date.parse(prev) || 0;
    const items = ((d && d.news) || []).filter((n) => Date.parse(n.ts) > since);
    if (items.length) {
      const latest = items.reduce((m, n) => Math.max(m, Date.parse(n.ts) || 0), since);
      let hits = 0;
      if (prev) {
        for (const u of newsUsers) {
          for (const x of u.list.filter((y) => y.k === "news")) {
            const kw = String(x.kw || "").toLowerCase();
            const created = Date.parse(x.t) || 0;
            const found = items.filter((n) => Date.parse(n.ts) > created && newsHaystack(n).includes(kw)).slice(0, 3);
            if (!kw || !found.length) continue;
            const X = L(await getLang(env, u.id));
            for (const n of found) {
              const link = /^https?:\/\//.test(n.link || "") ? ` · <a href="${esc(n.link)}">${X.t("read")}</a>` : "";
              const lead = newsField(n, "lead", X.lang);
              await send(env, u.id, X.t("fire_news", esc(x.kw)) + `\n${n.level === "high" ? "🔴" : "🟡"} <b>${esc(newsField(n, "title", X.lang))}</b>` +
                (lead ? "\n" + esc(lead.slice(0, 220)) : "") + `\n<i>${esc((n.sources || []).map((s) => sourceName(s, X.lang)).join(", "))}</i>${link}`);
              fired++;
              hits++;
            }
          }
        }
      }
      if (!prev || hits || latest - since > 6 * 3600e3) await env.SUBS.put(NEWS_TS, new Date(latest).toISOString());
    }
  }
  for (const [id, ch] of changes) {
    const cur = parseList(await env.SUBS.get(akey(id)));
    cur.list = cur.list.filter((x) => !ch.drop.has(String(x.id))).map((x) => (ch.day.has(String(x.id)) ? { ...x, day: today } : x));
    await writeUserAlerts(env, id, cur);
  }
  return { checked, fired };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function meApi(req, env, who, lang = "en") {
  if (!who) return { ok: false, error: t(lang, "me_login") };
  const id = String(who.id);
  if (req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    if (body.op === "alert_add") {
      const spec = parseAlert(body.text);
      if (!spec) return { ok: false, error: t(lang, "me_bad_alert") };
      try {
        const item = await addAlert(env, id, spec, lang);
        return { ok: true, added: item, alerts: await userAlerts(env, id) };
      } catch (e) {
        return { ok: false, error: String(e.message || e) };
      }
    }
    if (body.op === "alert_del") {
      await deleteAlert(env, id, body.id);
      return { ok: true, alerts: await userAlerts(env, id) };
    }
    const u = await getUser(env, id);
    if (Array.isArray(body.w)) u.w = body.w;
    if (Array.isArray(body.p)) u.p = body.p;
    const saved = await saveUser(env, id, u);
    return { ok: true, id, ...saved };
  }
  const [u, alerts] = await Promise.all([getUser(env, id), userAlerts(env, id)]);
  return { ok: true, id, name: who.name || "", ...u, alerts };
}
