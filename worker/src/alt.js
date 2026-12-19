import { esc, pageJSON, send } from "./lib.js";
import { L } from "./i18n.js";
import { terminalBtn } from "./botcmd.js";
import { START, standings, weekOf } from "./league.js";

const IDX = { en: 0, ru: 1, zh: 2, ar: 3 };
const kb = (rows) => ({ inline_keyboard: rows.map((r) => r.filter(Boolean)).filter((r) => r.length) });
const btn = (env, chat, cmd, label) => kb([[terminalBtn(env, chat, cmd, L(chat.lang).t("btn_terminal_fn", label || cmd.split(" ")[0]))]]);
const nm = (n, X) => (Array.isArray(n) ? n[IDX[X.lang]] || n[0] : String(n || ""));
const num = (v) => v != null && isFinite(v);
const signed = (X, v, d = 0) => (num(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + X.fmt(Math.abs(v), d) : "—");
const share = (X, v, d = 1) => (num(v) ? X.fmt(v, d) + "%" : "—");
const big = (X, v) => (!num(v) ? "—" : Math.abs(v) >= 1e6 ? X.money(v, "") : X.fmt(v, 0));
const ymd = (d) => (/^\d{8}$/.test(d || "") ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) : d);
const load = (env, name, ttl) => pageJSON(env, name, ttl).catch(() => null);

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdGovc(env, chat, args) {
  const X = L(chat.lang);
  const d = await load(env, "govc.json", 900);
  const acts = (d && d.actions) || [];
  if (!acts.length) return send(env, chat, X.t("rates_none"));
  const q = args.join(" ").trim().toUpperCase();
  let list = acts.filter((a) => a.a > 0);
  let head;
  if (q) {
    list = list.filter((a) => (a.tk || "") === q || String(a.r || "").toUpperCase().includes(q));
    head = X.t("alt_govc_for", esc(q), d.days || 45);
  } else {
    const cut = new Date(Date.parse((d.to || d.updated.slice(0, 10)) + "T00:00:00Z") - 6 * 864e5).toISOString().slice(0, 10);
    list = list.filter((a) => a.d >= cut);
    head = X.t("alt_govc_head", 7);
  }
  if (!list.length) return send(env, chat, head + "\n\n" + X.t("alt_govc_none"), btn(env, chat, q ? "GOVC " + q : "GOVC"));
  const sum = list.reduce((s, a) => s + a.a, 0), listed = list.filter((a) => a.tk).reduce((s, a) => s + a.a, 0);
  const rows = list.slice().sort((x, y) => y.a - x.a).slice(0, 8).map((a, i) =>
    `${i + 1}. ${X.dm(a.d)} · <b>${esc(a.r)}</b>${a.tk ? ` <code>${esc(a.tk)}</code>` : ""} — <b>${X.money(a.a)}</b>\n    <i>${esc(a.sub || a.ag || "")}</i>`);
  return send(env, chat, head + "\n" + X.t("alt_govc_sum", X.money(sum), list.length, X.money(listed)) + "\n\n" + rows.join("\n"),
    btn(env, chat, q ? "GOVC " + q : "GOVC"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdPred(env, chat) {
  const X = L(chat.lang);
  const d = await load(env, "pred.json", 600);
  const ev = ((d && d.events) || []).filter((e) => (e.o || []).length);
  if (!ev.length) return send(env, chat, X.t("rates_none"));
  const pick = ev.slice().sort((a, b) => (b.v24 || 0) - (a.v24 || 0)).slice(0, 8);
  const pp = (v) => (num(v) && Math.round(v * 100) ? ` (${signed(X, v * 100, 0)})` : "");
  const three = (e) => e.lad ? e.o.map((o, i) => [Math.abs(o.p - 0.5), i]).sort((a, b) => a[0] - b[0]).slice(0, 3).map((x) => x[1]).sort((a, b) => a - b).map((i) => e.o[i]) : e.o.slice(0, 3);
  const rows = pick.map((e) => `<b>${esc(e.t)}</b> · ${esc(e.src)}\n` +
    three(e).map((o, i) => { const b = !e.lad && !i; return `${esc(o.n)} ${b ? "<b>" : ""}${X.fmt(o.p * 100, 0)}%${b ? "</b>" : ""}${pp(o.ch)}`; }).join(" · "));
  return send(env, chat, X.t("alt_pred_head") + "\n\n" + rows.join("\n\n"), btn(env, chat, "PRED"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const COT_LIST = ["ES", "NQ", "RTY", "ZN", "ZB", "6E", "6J", "DX", "BTC", "CL", "NG", "GC", "SI", "HG", "ZC", "ZS"];

export function cotMarket(d, raw) {
  const q = String(raw || "").trim().toUpperCase();
  if (!q) return null;
  const ms = (d && d.markets) || [];
  return ms.find((m) => m.k === q || m.code === q) || ms.find((m) => (m.n || []).some((n) => String(n).toUpperCase() === q)) ||
    ms.find((m) => (m.n || []).some((n) => String(n).toUpperCase().includes(q))) || null;
}

export async function cmdCot(env, chat, args) {
  const X = L(chat.lang);
  const d = await load(env, "cot.json", 3600);
  const ms = (d && d.markets) || [];
  if (!ms.length) return send(env, chat, X.t("rates_none"));
  if (args.length) {
    const m = cotMarket(d, args.join(" "));
    if (!m) return send(env, chat, X.t("alt_cot_unknown", ms.map((x) => x.k).join(" ")));
    const tff = m.ds === "tff";
    const lines = [`📋 <b>${esc(nm(m.n, X))}</b> · ${X.dmy(m.d)}`,
      `${X.t("alt_cot_spec", tff)}: <b>${signed(X, m.net)}</b> (${X.t("alt_cot_week", signed(X, m.ch))})`,
      X.t("alt_cot_share", share(X, m.pct_oi, 1)),
      X.t("alt_cot_pct", share(X, m.p3, 0), share(X, m.p1, 0), num(m.idx) ? X.fmt(m.idx, 0) : "—"),
      `${X.t("alt_cot_other", tff)}: ${signed(X, m.oth)}`,
      X.t("alt_cot_oi", X.fmt(m.oi, 0), signed(X, m.oich))];
    return send(env, chat, lines.join("\n"), btn(env, chat, "COT " + m.k));
  }
  const by = Object.fromEntries(ms.map((m) => [m.k, m]));
  const rows = COT_LIST.filter((k) => by[k]).map((k) => {
    const m = by[k];
    return `${esc(nm(m.n, X))}: <b>${signed(X, m.net)}</b> (${signed(X, m.ch)}) · ${share(X, m.p3, 0)}`;
  });
  return send(env, chat, X.t("alt_cot_head", X.dmy(d.asof || ms[0].d)) + "\n\n" + rows.join("\n"), btn(env, chat, "COT"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export function gridNow(d) {
  const h = ((d && d.us48 && d.us48.h) || []).filter((r) => num(r[1]));
  if (!h.length) return null;
  const [t, v, fc] = h[h.length - 1];
  const at = (rows, ts) => { const r = (rows || []).find((x) => x[0] === ts); return r && num(r[1]) ? r[1] : null; };
  const wk = at(h, t - 7 * 86400);
  const ly = at(d.us48.ly, t);
  const pk = Math.max(...h.filter((r) => r[0] > t - 86400).map((r) => r[1]));
  return { t, v, fc: num(fc) ? fc : null, wk, ly, pk };
}

export async function cmdGrid(env, chat) {
  const X = L(chat.lang);
  const d = await load(env, "grid.json", 900);
  const g = gridNow(d);
  if (!g) return send(env, chat, X.t("rates_none"));
  const gw = (v) => (num(v) ? X.fmt(v / 1000, 0) + " " + X.t("alt_gw") : "—");
  const vs = (v) => (num(v) ? `${gw(v)} (${X.pct((g.v / v - 1) * 100, 1)})` : "—");
  const time = new Date(g.t * 1000).toISOString();
  const lines = [X.t("alt_grid_head"), X.t("alt_grid_now", X.dm(time.slice(0, 10)) + " " + time.slice(11, 16), gw(g.v)),
    X.t("alt_grid_vs", g.fc != null ? gw(g.fc) : "—", vs(g.wk), vs(g.ly)), X.t("alt_grid_peak", gw(g.pk))];
  const fuels = ((d.mix && d.mix.fuels) || []).filter((f) => f.sh > 0.5).sort((a, b) => b.v - a.v);
  if (fuels.length) lines.push("", X.t("alt_grid_mix"), fuels.map((f) => `${esc(nm(f.n, X))} ${X.fmt(f.sh, 0)}%`).join(" · "));
  return send(env, chat, lines.join("\n"), btn(env, chat, "GRDM"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdJets(env, chat) {
  const X = L(chat.lang);
  const d = await load(env, "jets.json", 900);
  const fs = ((d && d.fields) || []).filter((f) => num(f.now));
  if (!fs.length) return send(env, chat, X.t("rates_none"));
  const tot = (d.total || []).map((x) => x[1]);
  const last = tot.length ? tot[tot.length - 1] : fs.reduce((s, f) => s + f.now, 0);
  const wk = tot.slice(-7 * 24);
  const avg = wk.length ? X.fmt(wk.reduce((s, v) => s + v, 0) / wk.length, 0) : "—";
  const rows = fs.slice().sort((a, b) => b.now - a.now || (b.d7 || 0) - (a.d7 || 0)).slice(0, 8)
    .map((f) => X.t("alt_jets_row", esc(f.name) + (f.city && !f.name.includes(f.city) ? ` (${esc(f.city)})` : ""), f.now, num(f.d7) ? X.fmt(f.d7, 1) : "—"));
  return send(env, chat, X.t("alt_jets_head", d.radius_nm || 10, X.fmt(d.ceiling_ft || 10000, 0)) + "\n" + X.t("alt_jets_now", last, avg) + "\n\n" + rows.join("\n"),
    btn(env, chat, "BIZJ"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdShrt(env, chat, args) {
  const X = L(chat.lang);
  const d = await load(env, "shortvol.json", 1800);
  const rows = (d && d.rows) || [];
  if (!rows.length) return send(env, chat, X.t("rates_none"));
  const day = X.dmy(ymd(d.date));
  const pp = (v) => (num(v) ? signed(X, v, 1) : "—");
  if (args.length) {
    const s = String(args[0]).toUpperCase().replace(/^\$/, "");
    const r = rows.find((x) => x.s === s);
    if (!r) return send(env, chat, X.t("alt_shrt_none", esc(s)));
    return send(env, chat, X.t("alt_shrt_one", esc(s), day) + "\n" + X.t("alt_shrt_detail", share(X, r.r, 1), share(X, r.r20, 1), pp(r.dz), big(X, r.sv), big(X, r.tv)),
      btn(env, chat, "SHRT " + s));
  }
  const pick = rows.filter((r) => r.w && num(r.dz)).sort((a, b) => b.dz - a.dz).slice(0, 10);
  const list = (pick.length ? pick : rows.slice(0, 10)).map((r) => X.t("alt_shrt_row", esc(r.s), share(X, r.r, 1), pp(r.dz), big(X, r.tv)));
  return send(env, chat, X.t("alt_shrt_head", day) + "\n\n" + list.join("\n"), btn(env, chat, "SHRT"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdAttn(env, chat) {
  const X = L(chat.lang);
  const d = await load(env, "attention.json", 3600);
  const ts = ((d && d.topics) || []).filter((t) => num(t.x) && num(t.v));
  if (!ts.length) return send(env, chat, X.t("rates_none"));
  const rows = ts.slice().sort((a, b) => b.x - a.x).slice(0, 10).map((t) => X.t("alt_attn_row", esc(nm(t.n, X)), X.fmt(t.v, 0), X.fmt(t.x, 1)));
  return send(env, chat, X.t("alt_attn_head") + "\n\n" + rows.join("\n"), btn(env, chat, "ATTN"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export function tsaStats(days) {
  const m = new Map((days || []).map((r) => [r[0], r[1]]));
  if (!days || !days.length) return null;
  const [d, n] = days[days.length - 1];
  const back = (day, k) => new Date(Date.parse(day + "T00:00:00Z") - k * 864e5).toISOString().slice(0, 10);
  const ly = m.get(back(d, 364));
  const sum = (end, k) => { let s = 0, c = 0; for (let i = 0; i < k; i++) { const v = m.get(back(end, i)); if (v) { s += v; c++; } } return c === k ? s / k : null; };
  const w7 = sum(d, 7), w7ly = sum(back(d, 364), 7);
  const y0 = d.slice(0, 4) + "-01-01", y1 = (+d.slice(0, 4) - 1) + d.slice(4);
  let ytd = 0, ytdLy = 0, gap = false;
  for (const [day, v] of days) {
    if (day >= y0 && day <= d) ytd += v;
    if (day >= (+d.slice(0, 4) - 1) + "-01-01" && day <= y1) ytdLy += v;
  }
  if (!days.some((r) => r[0] <= (+d.slice(0, 4) - 1) + "-01-05")) gap = true;
  return { d, n, ly, w7, w7ly, ytd, ytdLy: gap ? null : ytdLy };
}

export async function cmdTsa(env, chat) {
  const X = L(chat.lang);
  const d = await load(env, "tsa.json", 3600);
  const s = tsaStats(d && d.days);
  if (!s) return send(env, chat, X.t("rates_none"));
  const ch = (a, b) => (num(a) && num(b) && b ? X.pct((a / b - 1) * 100, 1) : "—");
  const lines = [X.t("alt_tsa_head"), X.t("alt_tsa_day", X.dm(s.d), X.fmt(s.n, 0), ch(s.n, s.ly))];
  if (s.w7) lines.push(X.t("alt_tsa_7d", X.money(s.w7, ""), ch(s.w7, s.w7ly)));
  if (s.ytd) lines.push(X.t("alt_tsa_ytd", X.money(s.ytd, ""), ch(s.ytd, s.ytdLy)));
  return send(env, chat, lines.join("\n"), btn(env, chat, "TSA"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdLeague(env, chat) {
  const X = L(chat.lang);
  if (!env.SUBS) return send(env, chat, X.t("rates_none"));
  const w = weekOf();
  const rows = await standings(env, w.id);
  const head = X.t("alt_lg_head", X.dm(w.start), X.dm(w.end)) + "\n" + X.t("alt_lg_sub", rows.length, X.money(START));
  const me = String(chat.id);
  const list = rows.slice(0, 10).map((r) => `${r.rank}. ${r.id === me ? "<b>" : ""}${esc(r.nick)}${r.id === me ? "</b>" : ""} — ${X.money(r.eq)} (${X.pct(r.ret, 2)})`);
  const mine = rows.find((r) => r.id === me);
  if (mine && mine.rank > 10) list.push("…", `${mine.rank}. <b>${esc(mine.nick)}</b> — ${X.money(mine.eq)} (${X.pct(mine.ret, 2)})`);
  return send(env, chat, head + "\n\n" + (list.join("\n") || X.t("alt_lg_empty")), btn(env, chat, "LEAG"));
}

export function altCommand(cmd, args) {
  switch (cmd) {
    case "contracts": case "govc": case "контракты": case "госконтракты": return (env, chat) => cmdGovc(env, chat, args);
    case "odds": case "pred": case "prediction": case "вероятности": return (env, chat) => cmdPred(env, chat);
    case "cot": case "позиции": return (env, chat) => cmdCot(env, chat, args);
    case "grid": case "grdm": case "power": case "электричество": return (env, chat) => cmdGrid(env, chat);
    case "jets": case "bizj": case "джеты": return (env, chat) => cmdJets(env, chat);
    case "shrt": case "shortvol": return (env, chat) => cmdShrt(env, chat, args);
    case "attn": case "attention": case "интерес": return (env, chat) => cmdAttn(env, chat);
    case "tsa": case "flights": case "перелёты": case "перелеты": return (env, chat) => cmdTsa(env, chat);
    case "league": case "leag": case "лига": return (env, chat) => cmdLeague(env, chat);
    default: return null;
  }
}
