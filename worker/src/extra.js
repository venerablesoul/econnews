import { cached, getJSON, swr, trimMemo } from "./lib.js";
import { COINS, MKT, fh, getHistory, parseSymbol } from "./market.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
export const GEO_HOSTS = {
  "earthquake.usgs.gov": 120, "eonet.gsfc.nasa.gov": 600, "www.gdacs.org": 600, "gdacs.org": 600,
  "services9.arcgis.com": 1800, "api.open-meteo.com": 900, "date.nager.at": 86400, "www.treasurydirect.gov": 1800,
  "markets.newyorkfed.org": 1800, "data-api.ecb.europa.eu": 1800, "www.nhc.noaa.gov": 600, "meri.digitraffic.fi": 60,
};

const GEO_MAX_BYTES = 12 * 1024 * 1024;
const GEO_KEEP = 24;

export async function geoProxy(raw) {
  let u;
  try { u = new URL(String(raw || "")); } catch (e) { throw new Error("bad address"); }
  const ttl = GEO_HOSTS[u.hostname];
  if (u.protocol !== "https:" || !ttl) throw new Error("this source is not allowed: " + u.hostname);
  const text = await cached("geo:" + u.href, ttl, async () => {
    const init = { headers: { "User-Agent": UA, Accept: "application/json,*/*" }, cf: { cacheTtl: ttl, cacheEverything: true }, redirect: "manual" };
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) init.signal = AbortSignal.timeout(20000);
    let target = u, r;
    for (let hop = 0; ; hop++) {
      r = await fetch(target.href, init);
      const loc = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (!loc) break;
      if (hop >= 3) throw new Error(u.hostname + ": too many redirects");
      const next = new URL(loc, target);
      if (next.protocol !== "https:" || !GEO_HOSTS[next.hostname]) throw new Error("this source is not allowed: " + next.hostname);
      target = next;
    }
    if (!r.ok) throw new Error(u.hostname + ": HTTP " + r.status);
    if (Number(r.headers.get("content-length") || 0) > GEO_MAX_BYTES) throw new Error(u.hostname + ": answer too big");
    const t = await r.text();
    if (t.length > GEO_MAX_BYTES) throw new Error(u.hostname + ": answer too big");
    JSON.parse(t);
    return t;
  });
  trimMemo("geo:", GEO_KEEP);
  return new Response(text, { status: 200, headers: { "content-type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=" + Math.min(ttl, 600) } });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const YEAR = 365.25 * 86400;
function at(series, ts) {
  let i = 0;
  while (i < series.t.length - 1 && series.t[i + 1] <= ts) i++;
  return series.t[i] <= ts ? series.c[i] : null;
}
export function returnsFrom(daily, weekly) {
  const out = {}, n = daily.t.length;
  if (n < 2) return out;
  const last = daily.c[n - 1], tl = daily.t[n - 1], now = new Date(tl * 1000);
  out["1d"] = (last / daily.c[n - 2] - 1) * 100;
  for (const [k, days] of [["1w", 7], ["1m", 30.4], ["3m", 91.3], ["6m", 182.6], ["1y", 365.25]]) {
    const v = at(daily, tl - days * 86400);
    out[k] = v ? (last / v - 1) * 100 : null;
  }
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  for (const [k, start] of [["mtd", Date.UTC(y, m, 1)], ["qtd", Date.UTC(y, Math.floor(m / 3) * 3, 1)], ["ytd", Date.UTC(y, 0, 1)]]) {
    const v = at(daily, start / 1000 - 1);
    out[k] = v ? (last / v - 1) * 100 : null;
  }
  if (out["1y"] == null && weekly && weekly.t && weekly.t.length) { const v = at(weekly, tl - YEAR); out["1y"] = v ? (last / v - 1) * 100 : null; }
  if (weekly && weekly.t && weekly.t.length) {
    for (const [k, yrs] of [["2y", 2], ["3y", 3], ["5y", 5]]) {
      const ts = tl - yrs * YEAR;
      if (weekly.t[0] > ts + 14 * 86400) { out[k] = null; continue; }
      const v = at(weekly, ts);
      out[k] = v ? (Math.pow(last / v, 1 / yrs) - 1) * 100 : null;
    }
  }
  for (const k of Object.keys(out)) if (out[k] != null) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}

export function sparkSeries(d) {
  const out = {};
  if (d && d.spark && Array.isArray(d.spark.result)) {
    for (const r of d.spark.result) {
      const x = r && r.response && r.response[0];
      const c = x && x.indicators && x.indicators.quote && x.indicators.quote[0] && x.indicators.quote[0].close;
      if (x && x.timestamp && c) out[r.symbol] = pairs(x.timestamp, c);
    }
  } else if (d && typeof d === "object") {
    for (const [sym, r] of Object.entries(d)) if (r && r.timestamp && r.close) out[sym] = pairs(r.timestamp, r.close);
  }
  return out;
}
function pairs(t, c) {
  const o = { t: [], c: [] };
  t.forEach((x, i) => { if (c[i] != null) { o.t.push(x); o.c.push(c[i]); } });
  return o;
}
const SPARK_HOSTS = ["https://query1.finance.yahoo.com/v7/finance/spark", "https://query2.finance.yahoo.com/v8/finance/spark"];
async function spark(symbols, range, interval) {
  const parts = [];
  for (let i = 0; i < symbols.length; i += 20) parts.push(symbols.slice(i, i + 20).map(encodeURIComponent).join(","));
  const got = await Promise.allSettled(parts.map((part) => Promise.any(SPARK_HOSTS.map((base) =>
    getJSON(base + "?range=" + range + "&interval=" + interval + "&symbols=" + part, { ttl: 1800, timeout: 7000 }).then((d) => {
      const s = sparkSeries(d);
      if (!Object.keys(s).length) throw Object.assign(new Error("Yahoo: no data"), { empty: true });
      return s;
    })))));
  const out = {};
  let err = null;
  for (const g of got) {
    if (g.status === "fulfilled") Object.assign(out, g.value);
    else err = ((g.reason && g.reason.errors) || [g.reason]).find((e) => e && !e.empty) || err;
  }
  if (!Object.keys(out).length && err) throw err;
  return out;
}

export const PERF_TTL = 120;
const PERF_KEEP = 6 * 3600;

export async function getPerf(env, raws, ctx) {
  const list = [...new Set(raws.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 40);
  const d = await swr("perf:" + list.join(","), PERF_TTL, () => loadPerf(env, list), { ctx, maxAge: PERF_KEEP });
  return Date.now() - Date.parse(d.updated) > PERF_TTL * 1000 + 5000 ? { ...d, stale: true } : d;
}

async function loadPerf(env, list) {
  const items = list.map((s) => {
    const p = parseSymbol(s);
    if (!p) return { s, error: "unknown instrument" };
    let y = null, name = null, name_ru = null;
    if (p.kind === "mkt") { y = MKT[p.s][0]; name = MKT[p.s][1]; name_ru = MKT[p.s][2]; }
    else if (p.kind === "us") y = p.s.replace(".", "-");
    else if (p.kind === "yf") y = p.s;
    else if (p.kind === "crypto") { y = p.s + "-USD"; name = p.s + "/USD"; }
    return { s, p, y, name, name_ru };
  });
  const ys = items.filter((x) => x.y).map((x) => x.y);
  const [daily, weekly] = ys.length ? await Promise.all([spark(ys, "1y", "1d"), spark(ys, "5y", "1wk").catch(() => ({}))]) : [{}, {}];
  const rows = await Promise.all(items.map(async (x) => {
    if (x.error) return { s: x.s, error: x.error, r: null };
    try {
      let d = x.y && daily[x.y], w = x.y && weekly[x.y];
      if (!d || d.c.length < 2) {
        const [h1, h5] = await Promise.all([getHistory(env, x.s, "1y"), getHistory(env, x.s, "5y").catch(() => null)]);
        d = h1; w = h5; x.name = x.name || h1.name; x.name_ru = x.name_ru || h1.name_ru;
      }
      return { s: x.s, key: x.p.key, name: x.name, name_ru: x.name_ru, px: d.c[d.c.length - 1], r: returnsFrom(d, w) };
    } catch (e) {
      return { s: x.s, error: String(e.message || e), r: null };
    }
  }));
  return { ok: true, rows, updated: new Date().toISOString() };
}

export async function getSearch(env, raw) {
  const q = String(raw || "").trim().slice(0, 40);
  if (q.length < 1) return { ok: true, q, rows: [] };
  const Q = q.toUpperCase(), rows = [], seen = new Set();
  const add = (r) => { if (!seen.has(r.s)) { seen.add(r.s); rows.push(r); } };
  for (const [id, v] of Object.entries(MKT)) {
    if (id.toUpperCase().startsWith(Q) || String(v[1]).toUpperCase().includes(Q) || String(v[2]).toUpperCase().includes(Q)) add({ s: id, n: v[1], n_ru: v[2], type: "market" });
  }
  for (const c of Object.keys(COINS)) if (c.startsWith(Q)) add({ s: c, n: c + "/USD", type: "crypto" });
  if (env.FINNHUB_API_KEY && /^[\p{L}\p{N} .&'-]+$/u.test(q)) {
    try {
      const x = await fh(env, "/search?q=" + encodeURIComponent(q), 6 * 3600);
      for (const r of ((x && x.result) || []).slice(0, 30)) {
        const s = String(r.symbol || "");
        if (!s || /\s/.test(s)) continue;
        add({ s, n: r.description || s, type: String(r.type || "").toLowerCase() || "stock" });
      }
    } catch (e) {
      if (!rows.length) return { ok: false, q, error: String(e.message || e), rows };
    }
  }
  return { ok: true, q, rows: rows.slice(0, 25) };
}
