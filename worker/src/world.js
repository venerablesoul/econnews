import { esc, pageJSON, send } from "./lib.js";
import { L } from "./i18n.js";
import { terminalBtn } from "./botcmd.js";
import { altCommand } from "./alt.js";

const kb = (rows) => ({ inline_keyboard: rows.map((r) => r.filter(Boolean)).filter((r) => r.length) });
const btn = (env, chat, cmd, label) => kb([[terminalBtn(env, chat, cmd, L(chat.lang).t("btn_terminal_fn", label || cmd.split(" ")[0]))]]);
const localName = (x, X) => (X.lang === "en" ? x.name : x["name_" + X.lang] || x.name);
const rate = (X, v, d = 2) => (v == null || !isFinite(v) ? "—" : X.fmt(v, d) + "%");
const signed = (X, v, d = 2) => (v == null || !isFinite(v) ? "—" : (v > 0 ? "+" : "") + X.fmt(v, d));

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export const PAR = { US: 1, JP: 1, CA: 1, AU: 1 };

export function lin(xs, ys, x) {
  const n = xs.length;
  if (!n || x < xs[0] - 1e-9 || x > xs[n - 1] + 1e-9) return null;
  for (let i = 1; i < n; i++) if (x <= xs[i] + 1e-9) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[0];
}

export function termStructure(code, c) {
  const xs = [], ys = [];
  ((c && c.x) || []).forEach((x, i) => { const y = c.y[i]; if (y != null && isFinite(y) && +x > 0) { xs.push(+x); ys.push(y / 100); } });
  if (xs.length < 2) return null;
  const lo = xs[0], hi = xs[xs.length - 1], m = PAR[code] ? 2 : 1;
  let df;
  if (!PAR[code]) df = (t) => { const z = lin(xs, ys, t); return z == null ? null : Math.pow(1 + z, -t); };
  else {
    const grid = [1];
    let sum = 0;
    for (let k = 1; k <= Math.round(hi * 2); k++) {
      const cp = k / 2 < lo ? ys[0] : lin(xs, ys, k / 2), d = (1 - cp / 2 * sum) / (1 + cp / 2);
      grid.push(d); sum += d;
    }
    df = (t) => {
      if (t < lo - 1e-9 || t > hi + 1e-9) return null;
      if (t < 0.5) { const y = lin(xs, ys, t); return y == null ? null : Math.pow(1 + y / 2, -2 * t); }
      const k = Math.floor(t * 2 + 1e-9), f = t * 2 - k;
      if (k >= grid.length - 1) return grid[grid.length - 1];
      return Math.exp(Math.log(grid[k]) * (1 - f) + Math.log(grid[k + 1]) * f);
    };
  }
  const zero = (t) => { const d = df(t); return d == null || !(t > 0) ? null : m * (Math.pow(1 / d, 1 / (m * t)) - 1) * 100; };
  const fwd = (a, b) => {
    if (!a) return zero(b);
    const da = df(a), db = df(b);
    return da == null || db == null || !(b > a) ? null : m * (Math.pow(da / db, 1 / (m * (b - a))) - 1) * 100;
  };
  return { lo, hi, m, df, zero, fwd };
}

const FW_ORDER = ["US", "DE", "UK", "JP", "RU", "CA", "AU"];

export async function cmdFwcv(env, chat) {
  const X = L(chat.lang);
  const d = await pageJSON(env, "rates.json", 600);
  const lines = [];
  for (const k of FW_ORDER) {
    const c = (d.curves || {})[k], ts = c && termStructure(k, c);
    if (!ts) continue;
    const parts = [["2Y", ts.zero(2)], ["10Y", ts.zero(10)], ["1Y1Y", ts.fwd(1, 2)], ["2Y1Y", ts.fwd(2, 3)], ["5Y5Y", ts.fwd(5, 10)], ["10Y10Y", ts.fwd(10, 20)]]
      .filter(([, v]) => v != null).map(([l, v]) => `${l} <b>${rate(X, v)}</b>`);
    if (parts.length) lines.push(`${c.flag || ""} <b>${esc(localName(c, X))}</b> · ${X.dm(c.date)}\n${parts.join(" · ")}`);
  }
  return send(env, chat, X.t("fwcv_head") + "\n\n" + (lines.join("\n\n") || X.t("rates_none")) + "\n\n" + X.t("fwcv_note"), btn(env, chat, "FWCV"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export const FRD_CUR = ["USD", "EUR", "GBP", "JPY", "CHF", "CNY", "RUB", "CAD", "AUD", "INR", "BRL", "TRY", "KRW", "MXN", "ZAR"];
const CB_OF = { USD: "US", EUR: "XM", GBP: "GB", JPY: "JP", CHF: "CH", CNY: "CN", RUB: "RU", CAD: "CA", AUD: "AU", INR: "IN", BRL: "BR", TRY: "TR", KRW: "KR", MXN: "MX", ZAR: "ZA" };
const CURVE_OF = { USD: "US", EUR: "DE", GBP: "UK", JPY: "JP", RUB: "RU", CAD: "CA", AUD: "AU" };
const ON_OF = { USD: "SOFR", EUR: "ESTR", GBP: "SONIA", RUB: "RUONIA" };
const FX_SYM = { EUR: ["EURUSD=X", 1], GBP: ["GBPUSD=X", 1], AUD: ["AUDUSD=X", 1], JPY: ["JPY=X"], CHF: ["CHF=X"], CAD: ["CAD=X"], CNY: ["CNY=X"], INR: ["INR=X"],
  BRL: ["BRL=X"], TRY: ["TRY=X"], KRW: ["KRW=X"], MXN: ["MXN=X"], ZAR: ["ZAR=X"], RUB: ["RUB=X"] };
const FRD_TENORS = [["1M", 1 / 12], ["3M", 0.25], ["6M", 0.5], ["1Y", 1], ["2Y", 2], ["5Y", 5]];

export function rateCurve(cur, rates) {
  const mm = (rates.mm || []).find((x) => x.k === ON_OF[cur] && x.v != null);
  const cb = (rates.cb || []).find((x) => x.c === CB_OF[cur] && x.rate != null);
  const r0 = mm ? mm.v : cb ? cb.rate : null;
  if (r0 == null) return null;
  const pts = [[0, r0]], c = (rates.curves || {})[CURVE_OF[cur]];
  if (c) c.x.forEach((x, i) => { if (c.y[i] != null && +x > 0) pts.push([+x, c.y[i]]); });
  return { pts, on: mm ? mm.k : null, curve: c ? CURVE_OF[cur] : null };
}

export function rateAt(rc, t) {
  const p = rc.pts;
  if (t <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) if (t <= p[i][0]) return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (t - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
  return p[p.length - 1][1];
}

export const fxForward = (s, rb, rq, t) => (t <= 1 ? s * (1 + rq / 100 * t) / (1 + rb / 100 * t) : s * Math.pow((1 + rq / 100) / (1 + rb / 100), t));

export function pairFrom(args) {
  const s = args.join("").toUpperCase().replace(/[^A-Z]/g, "");
  if (s.length === 6 && FRD_CUR.includes(s.slice(0, 3)) && FRD_CUR.includes(s.slice(3)) && s.slice(0, 3) !== s.slice(3)) return [s.slice(0, 3), s.slice(3)];
  if (s.length === 3 && FRD_CUR.includes(s) && s !== "USD") return ["EUR", "GBP", "AUD"].includes(s) ? [s, "USD"] : ["USD", s];
  return s ? null : ["EUR", "USD"];
}

const fxp = (X, v) => X.fmt(v, v < 10 ? 4 : v < 1000 ? 3 : 2);

export async function cmdFrd(env, chat, args) {
  const X = L(chat.lang);
  const pair = pairFrom(args);
  if (!pair) return send(env, chat, X.t("frd_usage", FRD_CUR.join(" ")));
  const [b, q] = pair;
  const [rates, perf] = await Promise.all([pageJSON(env, "rates.json", 600), pageJSON(env, "perf.json", 120)]);
  const by = {};
  for (const r of perf.rows || []) by[r.s] = r;
  const per = (c) => { if (c === "USD") return 1; const f = FX_SYM[c], r = f && by[f[0]]; return r && r.px > 0 ? (f[1] ? 1 / r.px : r.px) : null; };
  const pb = per(b), pq = per(q), rb = rateCurve(b, rates), rq = rateCurve(q, rates);
  if (!pb || !pq || !rb || !rq) return send(env, chat, X.t("frd_none", b + "/" + q));
  const s = pq / pb, pip = /JPY|KRW/.test(q) ? 100 : 1e4;
  const rows = FRD_TENORS.map(([l, t]) => {
    const fw = fxForward(s, rateAt(rb, t), rateAt(rq, t), t), pts = (fw - s) * pip;
    return `${l}: <b>${fxp(X, fw)}</b> (${signed(X, pts, Math.abs(pts) >= 100 ? 0 : 1)})`;
  });
  const src = (c, rc) => `${c} ${rc.on ? rc.on.replace("ESTR", "€STR") : X.t("frd_policy")} ${rate(X, rc.pts[0][1])}`;
  return send(env, chat, X.t("frd_head", b + "/" + q, fxp(X, s)) + "\n" + rows.join("\n") + "\n\n" + X.t("frd_note", src(b, rb), src(q, rq)),
    btn(env, chat, "FRD " + b + q, "FRD"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const CC_ALIAS = { OIL: "CL", WTI: "CL", "НЕФТЬ": "CL", GAS: "NG", "ГАЗ": "NG", GOLD: "GC", "ЗОЛОТО": "GC", SILVER: "SI", "СЕРЕБРО": "SI", COPPER: "HG", "МЕДЬ": "HG",
  WHEAT: "ZW", "ПШЕНИЦА": "ZW", CORN: "ZC", SOY: "ZS", COFFEE: "KC", SUGAR: "SB", COCOA: "CC", PLATINUM: "PL" };
const CC_XL = { zh: { CL: "WTI原油", NG: "天然气", HO: "超低硫柴油", RB: "汽油", GC: "黄金", SI: "白银", HG: "铜", PL: "铂金", ZC: "玉米", ZW: "小麦", ZS: "大豆", KC: "咖啡", SB: "糖", CC: "可可", LE: "活牛", HE: "瘦肉猪" },
  ar: { CL: "خام غرب تكساس", NG: "الغاز الطبيعي", HO: "الديزل", RB: "البنزين", GC: "الذهب", SI: "الفضة", HG: "النحاس", PL: "البلاتين", ZC: "الذرة", ZW: "القمح", ZS: "فول الصويا",
    KC: "القهوة", SB: "السكر", CC: "الكاكاو", LE: "الماشية الحية", HE: "الخنازير" } };
const ccName = (c, X) => (CC_XL[X.lang] || {})[c.k] || (X.ru ? c.name_ru : c.name);

export async function cmdCcrv(env, chat, args) {
  const X = L(chat.lang);
  const d = await pageJSON(env, "ccrv.json", 600);
  const list = d.curves || [];
  if (!list.length) return send(env, chat, X.t("rates_none"));
  const a = String(args[0] || "").toUpperCase(), k = CC_ALIAS[a] || a;
  const one = list.find((c) => c.k === k);
  if (one) {
    const r = one.rows, sl = (r[r.length - 1].px / r[0].px - 1) * 100;
    const rows = r.map((x) => `${x.m.slice(0, 7)} <b>${X.price(x.px)}</b>` + (x.w ? ` (${X.pct((x.px / x.w - 1) * 100, 1)})` : ""));
    return send(env, chat, X.t("ccrv_one", esc(ccName(one, X)), esc(one.unit)) + "\n" + rows.join("\n") + "\n\n" + X.t(sl >= 0 ? "ccrv_contango" : "ccrv_backw", X.fmt(Math.abs(sl), 1) + "%"),
      btn(env, chat, "CCRV " + one.k, "CCRV"));
  }
  const rows = list.map((c) => {
    const r = c.rows, sl = (r[r.length - 1].px / r[0].px - 1) * 100;
    return `${sl >= 0 ? "📈" : "📉"} ${esc(ccName(c, X))}: <b>${X.price(r[0].px)}</b> → ${X.price(r[r.length - 1].px)} (${X.pct(sl, 1)})`;
  });
  return send(env, chat, X.t("ccrv_head") + "\n\n" + rows.join("\n") + "\n\n" + X.t("ccrv_note"), btn(env, chat, "CCRV"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const HV_ARG = { SPX: "VIX", "S&P": "VIX", SPY: "VIX", NDX: "VXN", QQQ: "VXN", AAPL: "VXAPL", TLT: "VXTLT", OIL: "OVX", GOLD: "GVZ", SILVER: "VXSLV", BTC: "DVOL", ETH: "ETHDVOL" };

export async function cmdHivg(env, chat, args) {
  const X = L(chat.lang);
  const d = await pageJSON(env, "hivg.json", 900);
  const rows = d.rows || [];
  if (!rows.length) return send(env, chat, X.t("rates_none"));
  const a = String(args[0] || "").toUpperCase().replace(/^\^/, ""), k = HV_ARG[a] || a;
  const pick = rows.filter((r) => !k || r.k === k);
  const out = (pick.length ? pick : rows).map((r) => `<b>${r.k}</b> ${X.fmt(r.last, 2)} (${signed(X, r.chg, 2)})` + (r.pct != null ? ` · ${X.t("hivg_pct", r.pct)}` : "") +
    (r.rv_last != null ? ` · ${X.t("hivg_rv", X.fmt(r.rv_last, 1))}` : ""));
  return send(env, chat, X.t("hivg_head") + "\n\n" + out.join("\n") + "\n\n" + X.t("hivg_note"), btn(env, chat, "HIVG" + (pick.length === 1 ? " " + pick[0].k : ""), "HIVG"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const OECD_MAIN = ["USA", "CHN", "DEU", "JPN", "GBR", "FRA", "ITA", "IND", "BRA", "CAN", "KOR", "MEX", "TUR", "G20", "G7"];

export async function cmdOecd(env, chat) {
  const X = L(chat.lang);
  const d = await pageJSON(env, "oecd.json", 3600);
  const by = {};
  for (const r of d.rows || []) by[r.c] = r;
  const lines = OECD_MAIN.filter((c) => by[c] && by[c].cli).map((c) => {
    const r = by[c], v = r.cli.v, i = v.length - 1, d1 = i > 0 && v[i - 1] != null ? v[i] - v[i - 1] : null;
    return `${X.t("oecd_ph_icon")[r.ph] || "⚪"} ${esc(X.t("oecd_names")[c] || r.n)}: <b>${X.fmt(v[i], 2)}</b> (${signed(X, d1, 2)})`;
  });
  const last = by.USA && by.USA.cli ? by.USA.cli : null;
  const when = last ? addMonths(last.d0, last.v.length - 1) : "";
  return send(env, chat, X.t("oecd_head", when) + "\n\n" + (lines.join("\n") || X.t("rates_none")) + "\n\n" + X.t("oecd_legend"), btn(env, chat, "OECD"));
}

function addMonths(ym, k) {
  let y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + k;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  return y + "-" + String(m + 1).padStart(2, "0");
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdDdis(env, chat) {
  const X = L(chat.lang);
  const d = await pageJSON(env, "ddis.json", 3600);
  const tot = (d.official || {}).all || d.total, by = d.by || {}, m = (v) => X.money(v * 1e6);
  const kinds = X.t("ddis_kinds");
  const parts = ["bills", "notes", "bonds", "tips", "frn"].map((k, i) => `${kinds[i]} ${m(by[k] || 0)} (${X.fmt((by[k] || 0) / d.total * 100, 1)}%)`);
  const buckets = (d.buckets || []).map((b) => `${X.t("ddis_b")[b.b] || b.b}: ${m(b.v)}`);
  return send(env, chat, X.t("ddis_head", X.dmy(d.date)) + "\n\n" + X.t("ddis_body", m(tot), X.fmt(d.wam, 1), X.fmt(d.wam_nb, 1), X.fmt(d.y1, 1), X.fmt(d.cpn, 2)) +
    "\n\n" + parts.join("\n") + "\n\n" + buckets.join("\n"), btn(env, chat, "DDIS"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export async function cmdWbi(env, chat) {
  const X = L(chat.lang);
  const d = await pageJSON(env, "wbi.json", 900);
  const out = [];
  const bp = (a, b) => (a == null || b == null ? "" : ` (${signed(X, Math.round((a - b) * 100), 0)})`);
  if (d.us) {
    const u = d.us;
    out.push(X.t("wbi_us", X.dm(u.date)) + "\n" + u.tenors.map((l) => `${l}: ${X.t("wbi_real")} <b>${rate(X, u.now["r" + l])}</b>${bp(u.now["r" + l], u.w && u.w["r" + l])} · ` +
      `${X.t("wbi_be")} <b>${rate(X, u.now["b" + l])}</b>${bp(u.now["b" + l], u.w && u.w["b" + l])}`).join("\n"));
  }
  if (d.uk) {
    const k = d.uk;
    out.push(X.t("wbi_uk", X.dm(k.date)) + "\n" + k.tenors.map((l) => `${l}: ${X.t("wbi_real")} <b>${rate(X, k.now["r" + l])}</b> · ${X.t("wbi_rpi")} <b>${rate(X, k.now["b" + l])}</b>`).join("\n"));
  }
  if (d.ru && d.ru.length) out.push(X.t("wbi_ru") + "\n" + d.ru.map((r) => `${esc(r.n)} (${X.dmy(r.mat)}): <b>${rate(X, r.y)}</b>`).join("\n"));
  return send(env, chat, X.t("wbi_head") + "\n\n" + (out.join("\n\n") || X.t("rates_none")) + "\n\n" + X.t("wbi_note"), btn(env, chat, "WBI"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const CBQ = { US: ["USA", "US", "US"], DE: ["DEU", "XM", "DE"], GB: ["GBR", "GB", "UK"], UK: ["GBR", "GB", "UK"], FR: ["FRA", "XM", null], JP: ["JPN", "JP", "JP"],
  CN: ["CHN", "CN", null], IN: ["IND", "IN", null], RU: ["RUS", "RU", "RU"], BR: ["BRA", "BR", null], CA: ["CAN", "CA", "CA"], AU: ["AUS", "AU", "AU"],
  KR: ["KOR", "KR", null], MX: ["MEX", "MX", null], TR: ["TUR", "TR", null], ZA: ["ZAF", "ZA", null], CH: ["CHE", "CH", null] };
const CBQ_IND = [["NGDP_RPCH", 1], ["PCPIPCH", 1], ["LUR", 1], ["GGXCNL_NGDP", 1], ["GGXWDG_NGDP", 0], ["BCA_NGDPD", 1]];

export async function cmdCbq(env, chat, args) {
  const X = L(chat.lang);
  const code = String(args[0] || "US").toUpperCase();
  const c = CBQ[code];
  if (!c) return send(env, chat, X.t("cbq_usage", Object.keys(CBQ).filter((k) => k !== "UK").join(" ")));
  const [mac, rates, res] = await Promise.all([pageJSON(env, "macro.json", 3600).catch(() => null), pageJSON(env, "rates.json", 600).catch(() => null),
    pageJSON(env, "reserves.json", 3600).catch(() => null)]);
  const out = [];
  const m = mac && (mac.rows || []).find((r) => r.c === c[0]), y = new Date().getUTCFullYear(), iy = mac ? (mac.years || []).indexOf(y) : -1;
  const name = (m && (X.ru ? m.ru : m.en)) || code;
  if (m && iy >= 0) {
    const names = X.t("cbq_ind");
    out.push(X.t("cbq_eco", y) + "\n" + CBQ_IND.filter(([k]) => m.v && m.v[k] && m.v[k][iy] != null).map(([k, dd]) => `${names[k]}: <b>${X.fmt(m.v[k][iy], dd)}%</b>`).join("\n"));
  }
  const cb = rates && (rates.cb || []).find((x) => x.c === c[1]);
  const curve = rates && c[2] && (rates.curves || {})[c[2]];
  const at = (l) => { const i = curve ? curve.t.indexOf(l) : -1; return i < 0 ? null : curve.y[i]; };
  const r = [cb && `${esc(localName(cb, X))}: <b>${cb.lo != null ? X.fmt(cb.lo, 2) + "–" + X.fmt(cb.hi, 2) : X.fmt(cb.rate, 2)}%</b>`,
    at("2Y") != null && `2Y <b>${rate(X, at("2Y"))}</b>`, at("10Y") != null && `10Y <b>${rate(X, at("10Y"))}</b>`].filter(Boolean);
  if (r.length) out.push(X.t("cbq_rates") + "\n" + r.join(" · "));
  const rs = res && (res.rows || []).find((x) => x.c === c[0]);
  if (rs) out.push(X.t("cbq_res", rs.y, X.fmt(rs.tot, rs.tot >= 10 ? 0 : 1), rs.gold != null ? X.fmt(rs.gold, rs.gold >= 10 ? 0 : 1) : "—"));
  return send(env, chat, `🌐 <b>${esc(name)}</b>\n\n` + (out.join("\n\n") || X.t("rates_none")), btn(env, chat, "CBQ " + (code === "UK" ? "GB" : code), "CBQ"));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const EMI_NAME = { "US-NYSE": "NYSE", "US-NASDAQ": "Nasdaq", "US-AMEX": "NYSE American" };

export async function cmdEmi(env, chat) {
  const X = L(chat.lang);
  const d = await pageJSON(env, "emi.json", 300);
  const rows = (d.markets || []).map((m) => `${m.up >= m.dn ? "🟢" : "🔴"} ${esc(EMI_NAME[m.k] || (m.k === "MOEX" ? X.t("emi_moex") : m.k === "CRYPTO" ? X.t("emi_crypto") : m.n))}: ` +
    X.t("emi_row", m.up, m.dn, m.cnt, X.pct(m.med, 2)));
  const mx = d.moex && (d.moex.today || d.moex.prev), tot = mx && mx.find((x) => x.k === "TOTALS");
  const v = d.venues && d.venues.val, trf = v && v.find((x) => /^TRF/.test(x.n));
  const tail = [tot && X.t("emi_mx", X.money(tot.rub, "₽"), X.money(tot.usd)), trf && X.t("emi_trf", X.fmt(trf.sh, 1))].filter(Boolean);
  return send(env, chat, X.t("emi_head") + "\n\n" + (rows.join("\n") || X.t("rates_none")) + (tail.length ? "\n\n" + tail.join("\n") : ""), btn(env, chat, "EMI"));
}

export function worldCommand(cmd, args) {
  switch (cmd) {
    case "fwcv": case "curv": case "forwards": case "форварды": return (env, chat) => cmdFwcv(env, chat);
    case "frd": case "fxip": case "fxfwd": return (env, chat) => cmdFrd(env, chat, args);
    case "ccrv": case "futcurve": return (env, chat) => cmdCcrv(env, chat, args);
    case "hivg": case "vol": case "волатильность": return (env, chat) => cmdHivg(env, chat, args);
    case "oecd": case "cli": case "оэср": return (env, chat) => cmdOecd(env, chat);
    case "ddis": case "ustdebt": case "госдолг": return (env, chat) => cmdDdis(env, chat);
    case "wbi": case "tips": case "linkers": return (env, chat) => cmdWbi(env, chat);
    case "cbq": case "country": case "страна": return (env, chat) => cmdCbq(env, chat, args);
    case "emi": case "breadth": return (env, chat) => cmdEmi(env, chat);
    default: return altCommand(cmd, args);
  }
}
