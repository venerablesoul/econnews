(function(){
'use strict';
var T = window.TERM, F = window.FN;
if (!T || !F) return;
var $ = T.$, el = T.el, TX = T.TX, I = T.I, fmt = T.fmt, pct = T.pct, cls = T.cls, store = T.store, clear = F.clear;

var MAIN = ['SPX', 'NDX', 'SPY', 'QQQ', 'IWM', 'BTC', 'ETH'];
var STOCKS = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'AMD', 'NFLX', 'JPM', 'BAC', 'XOM', 'WMT', 'COST', 'LLY', 'UNH', 'V', 'MA', 'ORCL', 'INTC', 'PLTR'];
var ALL = MAIN.concat(STOCKS);
var SYN = {'S&P': 'SPX', 'SP500': 'SPX', 'SPX500': 'SPX', 'ES': 'SPX', 'NASDAQ': 'NDX', 'NQ': 'NDX', 'NDX100': 'NDX', 'RTY': 'IWM', 'RUSSELL': 'IWM',
  'BINANCE:BTCUSDT': 'BTC', 'BTCUSDT': 'BTC', 'BTCUSD': 'BTC', 'XBT': 'BTC', 'BINANCE:ETHUSDT': 'ETH', 'ETHUSDT': 'ETH', 'ETHUSD': 'ETH', 'БИТКОИН': 'BTC', 'ЭФИР': 'ETH'};
function norm(s){ s = F.upSym(s).replace(/^\^/, ''); return SYN[s] || s }

var ox = {tab: 'GEX', sym: store('gex_sym') || 'SPX', measure: store('gex_meas') || 'cp', vmode: '3d', grk: 'g', gmode: 'table', exp: null, day: null, seq: 0};
if (ALL.indexOf(ox.sym) < 0) ox.sym = 'SPX';
F.tabs($('gex-tabs'), 't', function(t){ ox.tab = t; render() });

/* ---------- colors from the page theme (index.html :root) ---------- */
function css(name, fb){ try { var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v || fb } catch(e){ return fb } }
function C(){ return {up: css('--up', '#3fb68b'), down: css('--down', '#e5534b'), acc: css('--accent', '#d9a441'), text: css('--text', '#e6e9ef'),
  muted: css('--muted', '#8b94a3'), faint: css('--faint', '#5c6573'), line: css('--line', '#1f2630'), blue: css('--blue', '#5b9bf0'),
  violet: css('--violet', '#a78bfa'), cyan: css('--cyan', '#56c1d6'), panel: css('--panel', '#12161d'), bg: css('--bg', '#0e1116')} }
function alpha(hex, a){
  var m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); if (!m) return hex;
  var n = parseInt(m[1], 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}
var SEQ = [[30, 41, 66], [37, 88, 120], [41, 135, 140], [96, 170, 128], [190, 190, 120], [232, 196, 120]];
function seq(t){
  t = Math.max(0, Math.min(1, t)) * (SEQ.length - 1); var i = Math.min(SEQ.length - 2, Math.floor(t)), f = t - i, a = SEQ[i], b = SEQ[i + 1];
  return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * f) + ',' + Math.round(a[1] + (b[1] - a[1]) * f) + ',' + Math.round(a[2] + (b[2] - a[2]) * f) + ')';
}
function div(t){
  t = Math.max(-1, Math.min(1, t || 0)); var g = [70, 76, 86], e = t > 0 ? [52, 160, 115] : [205, 80, 72], f = Math.abs(t);
  return 'rgb(' + Math.round(g[0] + (e[0] - g[0]) * f) + ',' + Math.round(g[1] + (e[1] - g[1]) * f) + ',' + Math.round(g[2] + (e[2] - g[2]) * f) + ')';
}

/* ---------- numbers ---------- */
function usd(v){ return v == null ? '—' : F.money(v) }
function dgt(p){ return p >= 1000 ? 0 : p >= 100 ? 1 : 2 }
function px(v, ref){ return v == null ? '—' : fmt(v, dgt(ref || v)) }
function ivp(v){ return v == null ? '—' : fmt(v * 100, 1) + '%' }
function dist(v, S){ return v == null || !S ? '' : pct((v / S - 1) * 100, 1) }
function ago(iso){
  if (!iso) return '';
  var m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? TX('ago_now') : m < 90 ? TX('ago_min', m) : m < 48 * 60 ? TX('ago_h', Math.round(m / 60)) : T.dmy ? T.dmy(iso.slice(0, 10)) : iso.slice(0, 10);
}
function ticks(lo, hi, n){
  var span = hi - lo; if (!(span > 0)) return [lo];
  var step = Math.pow(10, Math.floor(Math.log10(span / n))), err = span / n / step;
  step *= err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
  var out = []; for (var v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/* ---------- canvas ---------- */
function canvasIn(wrap){
  clear(wrap);
  var W = wrap.clientWidth, H = wrap.clientHeight; if (!W || !H) return null;
  var cv = el('canvas'), dpr = window.devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr; wrap.appendChild(cv);
  var g = cv.getContext('2d'); g.scale(dpr, dpr);
  g.font = '11px ' + getComputedStyle(document.body).fontFamily; g.textBaseline = 'middle';
  return {cv: cv, g: g, W: W, H: H};
}
function keep(wrap, draw){ wrap.__draw = draw; if (F.canvases().indexOf(wrap) < 0) F.canvases().push(wrap); draw() }
function tip(lines, e){
  var t = $('tm-tip'); clear(t);
  lines.forEach(function(l, i){ var n = el(i ? 'div' : 'b', l[1] || null, l[0]); t.appendChild(n) });
  t.style.display = 'block';
  var x = e.clientX + 14, y = e.clientY + 14;
  if (x + t.offsetWidth > window.innerWidth - 6) x = e.clientX - t.offsetWidth - 14;
  if (y + t.offsetHeight > window.innerHeight - 6) y = e.clientY - t.offsetHeight - 10;
  t.style.left = x + 'px'; t.style.top = y + 'px';
}
function untip(){ $('tm-tip').style.display = 'none' }

function plot(wrap, spec){
  var K = C(), time = !!spec.time, ms = function(a){ return time ? a.map(function(x){ return x == null ? null : x / 1000 }) : a };
  var ser = [];
  (spec.bars || []).forEach(function(s){
    ser.push({name: s.name, type: 'bar', x: ms(s.x), y: s.y, color: s.fill || K.up, fmt: s.tfmt, axis: s.axis,
      colorFn: typeof s.color === 'function' ? s.color : function(v){ return v >= 0 ? K.up : K.down }});
  });
  (spec.lines || []).forEach(function(s){ ser.push({name: s.name, x: ms(s.x), y: s.y, color: s.color, width: s.width || 1.7, dash: s.dash, fmt: s.tfmt, axis: s.axis, fill: s.fill, type: s.type, tag: s.tag, dots: s.dots}) });
  var xf = spec.xfmt && time ? function(v){ return spec.xfmt(v * 1000) } : spec.xfmt;
  var vl = (spec.vl || []).map(function(v){ return v && v.x != null ? {x: time ? v.x / 1000 : v.x, color: v.color, label: v.label, dash: v.dash} : null });
  window.CH.draw(wrap, {title: spec.title, series: ser, x: time ? 'time' : null, intraday: !!spec.intraday, yfmt: spec.yfmt, y2fmt: spec.y2fmt, xfmt: xf, xfull: spec.xfull,
    zero: spec.zero, hl: spec.hl, vl: vl, xmin: spec.xmin, xmax: spec.xmax, extremes: spec.extremes, notes: spec.notes, xbands: spec.xbands, bands: spec.bands, fill: spec.fill, deltas: spec.deltas,
    hlScale: spec.hlScale});
}

/* ======================= loading ======================= */
function load(sym, hist){
  var name = 'gex/' + (hist ? 'hist/' : '') + sym + '.json';
  return F.page(name, 120).catch(function(e){ throw /404/.test(e.message) ? new Error(TX('gex_none', sym)) : e });
}
function open(tab, arg){
  var a = String(arg || '').trim().split(/\s+/).filter(Boolean);
  a.forEach(function(w){
    var u = w.toUpperCase();
    if (/^(NET|CP|FRONT|0DTE|VANNA|CHARM|OI)$/.test(u)) ox.measure = u === '0DTE' ? 'front' : u.toLowerCase();
    else ox.sym = norm(w);
  });
  store('gex_sym', ox.sym); store('gex_meas', ox.measure);
  ox.tab = tab || ox.tab; F.setTab($('gex-tabs'), 't', ox.tab);
  T.show('p-gex'); render();
}
function render(){ return F.within ? F.within('p-gex', render, render0) : render0() }
function render0(){
  if (!F.visible('p-gex')) return;
  var host = $('gex-body'); clear(host);
  var box = el('div', 'mon-in'); host.appendChild(box);
  $('gex-code').textContent = ox.tab;
  $('gex-title').textContent = TX('gex_t_' + ox.tab, ox.sym);
  $('gex-sub').textContent = '';
  symBar(box);
  if (ALL.indexOf(ox.sym) < 0) return;
  var seq = ++ox.seq;
  F.loading(box);
  var want = ox.tab === 'GEXH' ? Promise.all([load(ox.sym), load(ox.sym, true)]) : load(ox.sym).then(function(d){ return [d, null] });
  want.then(function(r){
    if (seq !== ox.seq) return;
    var d = r[0];
    var ld = box.querySelector('.loading'); if (ld) ld.remove();
    $('gex-sub').textContent = (d.n || d.s) + ' · ' + srcName(d.src) + ' · ' + ago(d.updated);
    ({GEX: drawGex, LVL: drawLvl, VOLS: drawVols, GRK: drawGrk, GEXH: drawHist}[ox.tab] || drawGex)(box, d, r[1]);
  }).catch(function(e){ if (seq !== ox.seq) return; var ld = box.querySelector('.loading'); if (ld) ld.remove(); box.appendChild(el('div', 'empty', e.message || String(e))) });
}
F.RENDER['p-gex'] = function(){ if (!$('gex-body').querySelector('canvas,table,.empty')) render() };
function srcName(s){ return {cboe: 'Cboe', yahoo: 'Yahoo Finance', deribit: 'Deribit'}[s] || s || '' }

function chip(text, on, onclick, title){ var b = el('button', 'chipbtn' + (on ? ' on' : ''), text); b.type = 'button'; if (title) b.title = title; b.onclick = onclick; return b }
function symBar(box){
  var f = el('form', 'frm'); f.autocomplete = 'off';
  MAIN.forEach(function(s){ f.appendChild(chip(s, s === ox.sym, function(){ ox.sym = s; store('gex_sym', s); render() })) });
  var i = el('input', 't'); i.placeholder = TX('gex_other'); i.style.width = '90px'; i.value = MAIN.indexOf(ox.sym) < 0 ? ox.sym : '';
  f.appendChild(i);
  f.onsubmit = function(e){ e.preventDefault(); if (i.value.trim()) { ox.sym = norm(i.value); store('gex_sym', ox.sym); render() } };
  box.appendChild(f);
  return f;
}
function stat(box, pairs){
  var st = el('div', 'stat');
  pairs.forEach(function(x){ if (!x) return; var s = el('span', null, x[0] + ': '); s.appendChild(el('b', x[2] || null, x[1])); if (x[3]) s.title = x[3]; st.appendChild(s) });
  box.appendChild(st); return st;
}

/* ======================= GEX: exposure by strike ======================= */
var MEAS = [['cp', 'gex_m_cp'], ['net', 'gex_m_net'], ['front', 'gex_m_front'], ['vanna', 'gex_m_vanna'], ['charm', 'gex_m_charm'], ['oi', 'gex_m_oi']];
function drawGex(box, d){
  var S = d.px, lv = d.levels || {}, tot = d.tot || {};
  stat(box, [[TX('gex_spot'), px(S)], [TX('gex_total'), usd(tot.gex), tot.gex >= 0 ? 'up' : 'down'], [TX('gex_flip'), px(lv.zero, S) + ' ' + dist(lv.zero, S)],
    [TX('gex_cwall'), px(lv.cwall, S), 'up'], [TX('gex_pwall'), px(lv.pwall, S), 'down'], [TX('gex_pcr'), tot.pcr_oi == null ? '—' : fmt(tot.pcr_oi, 2)]]);
  var f = el('div', 'frm');
  MEAS.forEach(function(m){ f.appendChild(chip(TX(m[1]), ox.measure === m[0], function(){ ox.measure = m[0]; store('gex_meas', m[0]); clear(box); symBar(box); drawGex(box, d) })) });
  box.appendChild(f);
  var wrap = el('div', 'cv gx-cv'); box.appendChild(wrap);
  bars(wrap, d);
}
function series(d){
  var m = ox.measure, k = d.k || [];
  if (m === 'cp') return {a: d.gc, b: d.gp, fmt: usd};
  if (m === 'net') return {n: k.map(function(_, i){ return (d.gc[i] || 0) + (d.gp[i] || 0) }), fmt: usd};
  if (m === 'front') return {n: d.gf, fmt: usd};
  if (m === 'vanna') return {n: d.vx, fmt: usd};
  if (m === 'charm') return {n: d.cx, fmt: usd};
  return {a: d.oc, b: (d.op || []).map(function(v){ return -v }), fmt: function(v){ return fmt(Math.abs(v), 0) }};
}
function bars(wrap, d){
  keep(wrap, function(){
    var c = canvasIn(wrap); if (!c) return;
    var g = c.g, W = c.W, H = c.H, K = C(), ks = (d.k || []).slice(), n = ks.length, S = d.px, lv = d.levels || {};
    if (!n) return;
    var s = series(d), LBL = 62, R = 12, TOP = 26, B = 36, rowH = (H - TOP - B) / n;
    var mags = ks.map(function(_, i){ return s.n ? Math.abs(s.n[i] || 0) : Math.max(Math.abs(s.a[i] || 0), Math.abs(s.b[i] || 0)) }).sort(function(p, q){ return q - p }), mx = mags[0] || 1;
    if (mags.length > 4 && mags[1] > 0 && mags[0] > 2 * mags[1]) mx = mags[1] * 1.3;
    var len = function(v){ return Math.min(Math.abs(v || 0) / mx, 1) * half }, cut = function(v){ return Math.abs(v || 0) > mx * 1.0001 };
    var x0 = LBL + (W - LBL - R) / 2, half = (W - LBL - R) / 2 - 4;
    var Yk = function(i){ return TOP + (n - 1 - i + 0.5) * rowH };
    var Yp = function(p){
      if (p == null) return null;
      if (p <= ks[0]) return Yk(0) + (ks[0] - p) / ((ks[1] - ks[0]) || 1) * rowH;
      for (var i = 1; i < n; i++) if (p <= ks[i]) return Yk(i - 1) - (p - ks[i - 1]) / (ks[i] - ks[i - 1]) * rowH;
      return Yk(n - 1) - (p - ks[n - 1]) / ((ks[n - 1] - ks[n - 2]) || 1) * rowH;
    };
    var vt = ticks(0, mx, Math.max(2, Math.floor(half / (g.measureText(usd(mx)).width + 28)))).filter(function(v){ return v <= mx });
    g.fillStyle = alpha(K.text, 0.012); g.fillRect(LBL, TOP, W - LBL - R, H - TOP - B);
    vt.forEach(function(v){ [1, -1].forEach(function(sg){ if (!v && sg < 0) return; var x = Math.round(x0 + sg * v / mx * half) + 0.5; g.strokeStyle = alpha(K.text, v ? 0.05 : 0.2); g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, H - B); g.stroke();
      g.fillStyle = K.faint; g.textAlign = 'center'; g.fillText((sg < 0 && v ? '−' : '') + (ox.measure === 'oi' ? F.num(v, 0).replace(/\s/g, ' ') : usd(v).replace(/^-/, '')), x, H - B + 9) }) });
    g.textAlign = 'left';
    var em = d.em || {};
    if (em.d1 && S) { var ya = Yp(S + em.d1), yb = Yp(S - em.d1); if (ya != null && yb != null) { g.fillStyle = alpha(K.blue, 0.07); g.fillRect(LBL, Math.min(ya, yb), W - LBL - R, Math.abs(yb - ya)); g.fillStyle = alpha(K.blue, 0.8); g.fillText('±1d ' + px(em.d1, S), LBL + 4, Math.min(ya, yb) + 8) } }
    var marks = [[lv.zero, K.acc, TX('gex_flip'), [5, 4]], [S, K.text, TX('gex_spot'), [2, 3]]]
      .map(function(m){ var y = Yp(m[0]); return y == null || y < TOP - 2 || y > H - B + 2 ? null : {y: y, col: m[1], name: m[2], text: px(m[0], S), dash: m[3]} }).filter(Boolean);
    marks.sort(function(p, q){ return p.y - q.y });
    marks.forEach(function(m, i){ m.ty = Math.max(TOP + 8, Math.min(H - B - 8, m.y)); if (i && m.ty - marks[i - 1].ty < 17) m.ty = marks[i - 1].ty + 17 });
    for (var q = marks.length - 1; q > 0; q--) if (marks[q].ty > H - B - 8) { marks[q].ty = H - B - 8; marks[q - 1].ty = Math.min(marks[q - 1].ty, marks[q].ty - 17) }
    var every = Math.max(1, Math.ceil(13 / rowH)), wall = function(k){ return k === lv.cwall || k === lv.pwall }, lastY = -99;
    var free = function(y){ return marks.every(function(m){ return Math.abs(m.ty - y) >= 14 }) };
    g.strokeStyle = alpha(K.text, 0.18); g.beginPath(); g.moveTo(x0, TOP); g.lineTo(x0, H - B); g.stroke();
    for (var i = 0; i < n; i++) {
      var y = Yk(i), bh = Math.max(1, Math.min(rowH * 0.72, 14));
      var nearWall = !wall(ks[i]) && ks.some(function(k, j){ return wall(k) && Math.abs(j - i) * rowH < 12 });
      if (((i % every === 0 && !nearWall && Math.abs(y - lastY) >= 12) || wall(ks[i])) && free(y)) { g.fillStyle = ks[i] === lv.cwall ? K.up : ks[i] === lv.pwall ? K.down : K.muted; g.textAlign = 'right'; g.fillText(fmt(ks[i], ks[i] % 1 ? 1 : 0), LBL - 8, y); g.textAlign = 'left'; lastY = y }
      if (wall(ks[i])) { g.fillStyle = alpha(ks[i] === lv.cwall ? K.up : K.down, 0.07); g.fillRect(LBL, y - rowH / 2, W - LBL - R, rowH) }
      var brk = function(v, sg){ if (!cut(v)) return; var xe = x0 + sg * (half - 7); g.strokeStyle = K.panel; g.lineWidth = 2.5; g.beginPath(); g.moveTo(xe - 3, y + bh / 2 + 1); g.lineTo(xe + 1, y - bh / 2 - 1); g.moveTo(xe + 2, y + bh / 2 + 1); g.lineTo(xe + 6, y - bh / 2 - 1); g.stroke(); g.lineWidth = 1 };
      if (s.n) { var v = s.n[i] || 0, w = len(v); g.fillStyle = v >= 0 ? alpha(K.up, 0.8) : alpha(K.down, 0.8); g.fillRect(v >= 0 ? x0 : x0 - w, y - bh / 2, Math.max(w, v ? 1 : 0), bh); brk(v, v >= 0 ? 1 : -1) }
      else {
        var a = s.a[i] || 0, b = s.b[i] || 0;
        g.fillStyle = alpha(K.up, 0.8); g.fillRect(x0, y - bh / 2, len(a), bh); brk(a, 1);
        g.fillStyle = alpha(K.down, 0.8); var wb = len(b); g.fillRect(x0 - wb, y - bh / 2, wb, bh); brk(b, -1);
      }
    }
    var top = function(arr, sg){ return arr.map(function(v, i){ return [Math.abs(v || 0), i, v || 0] }).filter(function(x){ return x[0] > 0 && (sg == null || Math.sign(x[2]) === sg) }).sort(function(p, q){ return q[0] - p[0] }).slice(0, 3) };
    var lab = function(list, side){ list.forEach(function(x){
      var y = Yk(x[1]), w = len(x[0]), t = s.fmt(x[2]), ff = getComputedStyle(document.body).fontFamily;
      if (!marks.every(function(m){ return Math.abs(m.y - y) >= 7 })) return;
      g.font = '10.5px ' + ff; var tw = g.measureText(t).width, room = side > 0 ? W - R - (x0 + w) : x0 - w - LBL;
      if (room >= tw + 6) { g.fillStyle = alpha(K.text, 0.85); g.textAlign = side > 0 ? 'left' : 'right'; g.fillText(t, x0 + side * (w + 4), y) }
      else if (w - (cut(x[0]) ? 12 : 0) >= tw + 8) { g.font = '600 10.5px ' + ff; g.fillStyle = '#0b0d10'; g.textAlign = side > 0 ? 'right' : 'left'; g.fillText(t, x0 + side * (w - (cut(x[0]) ? 14 : 4)), y) }
      g.textAlign = 'left'; g.font = '11px ' + ff }) };
    if (rowH >= 7) { if (s.n) { lab(top(s.n, 1), 1); lab(top(s.n, -1), -1) } else { lab(top(s.a), 1); lab(top(s.b), -1) } }
    marks.forEach(function(m){ g.strokeStyle = m.col; g.lineWidth = 1.3; g.setLineDash(m.dash); g.beginPath(); g.moveTo(LBL, m.y); g.lineTo(W - R, m.y); g.stroke(); g.setLineDash([]); g.lineWidth = 1 });
    var ff = getComputedStyle(document.body).fontFamily;
    g.font = '600 10.5px ' + ff; g.textBaseline = 'middle';
    marks.forEach(function(m){
      var tw = g.measureText(m.text).width, xr = LBL - 3, xl = Math.max(1, xr - tw - 10);
      g.strokeStyle = m.col; g.beginPath(); g.moveTo(xr, m.ty); g.lineTo(LBL, m.y); g.stroke();
      g.fillStyle = m.col; g.fillRect(xl, m.ty - 8, xr - xl, 16);
      g.fillStyle = '#0b0d10'; g.textAlign = 'right'; g.fillText(m.text, xr - 5, m.ty);
    });
    g.font = '10.5px ' + ff; g.textAlign = 'left';
    var lgx = LBL + 2;
    [[K.text, TX('gex_spot'), [2, 3]], [K.acc, TX('gex_flip'), [5, 4]]].forEach(function(it){
      g.strokeStyle = it[0]; g.lineWidth = 1.6; g.setLineDash(it[2]); g.beginPath(); g.moveTo(lgx, 11); g.lineTo(lgx + 16, 11); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
      g.fillStyle = K.muted; g.fillText(it[1], lgx + 21, 11); lgx += g.measureText(it[1]).width + 36;
    });
    g.font = '11px ' + ff;
    g.fillStyle = K.faint; g.textAlign = 'center';
    g.fillText(ox.measure === 'oi' ? TX('gex_puts_oi') : '← ' + TX('gex_neg_side'), LBL + (W - LBL - R) / 4, H - 9);
    g.fillText(ox.measure === 'oi' ? TX('gex_calls_oi') : TX('gex_pos_side') + ' →', LBL + (W - LBL - R) * 3 / 4, H - 9);
    g.textAlign = 'left';
    c.cv.onmousemove = function(e){
      var r = c.cv.getBoundingClientRect(), y = e.clientY - r.top, i = n - 1 - Math.floor((y - TOP) / rowH);
      if (i < 0 || i >= n) return untip();
      var net = (d.gc[i] || 0) + (d.gp[i] || 0);
      tip([[TX('gex_strike') + ' ' + fmt(ks[i], ks[i] % 1 ? 1 : 0) + '  ' + dist(ks[i], S)], [TX('gex_calls') + ': ' + usd(d.gc[i]), 'up'], [TX('gex_puts') + ': ' + usd(d.gp[i]), 'down'],
        [TX('gex_net') + ': ' + usd(net), cls(net)], [TX('gex_m_front') + ': ' + usd(d.gf && d.gf[i])], ['Vanna: ' + usd(d.vx && d.vx[i]) + ' · Charm: ' + usd(d.cx && d.cx[i])],
        [TX('gex_m_oi') + ': ' + fmt(d.oc && d.oc[i] || 0, 0) + ' / ' + fmt(d.op && d.op[i] || 0, 0)]], e);
    };
    c.cv.onmouseleave = untip;
  });
}

/* ======================= LVL: levels and the expected move ======================= */
function drawLvl(box, d){
  var S = d.px, lv = d.levels || {}, em = d.em || {}, K = C();
  var t = F.table([{t: TX('gex_level'), l: true}, {t: TX('gex_value')}, {t: TX('gex_dist')}]);
  var row = function(name, v, cl){ var tr = el('tr'); tr.appendChild(F.td(name, 'l')); tr.appendChild(F.td(px(v, S), cl || null)); tr.appendChild(F.td(dist(v, S), v == null ? null : cls(v - S))); t.body.appendChild(tr) };
  row(TX('gex_spot'), S);
  row(TX('gex_flip'), lv.zero);
  row(TX('gex_cwall'), lv.cwall, 'up');
  row(TX('gex_pwall'), lv.pwall, 'down');
  row(TX('gex_maxpos'), lv.pos);
  row(TX('gex_maxneg'), lv.neg);
  row(TX('gex_pain') + (lv.pain_d ? ' · ' + F.dmy(lv.pain_d) : ''), lv.pain);
  if (em.d1) { row(TX('gex_em_lo'), S - em.d1); row(TX('gex_em_hi'), S + em.d1) }
  if (em.w1) { row(TX('gex_emw_lo'), S - em.w1); row(TX('gex_emw_hi'), S + em.w1) }
  if (em.straddle) row(TX('gex_straddle', F.dmy(em.front)), S + em.straddle);
  var vix = d.s === 'SPX' && T.Q.VIX && T.Q.VIX.value, vol = vix || d.dvol;
  if (vol) { var sd = S * vol / 100 / Math.sqrt(d.kind === 'crypto' ? 365 : 252); row(TX(vix ? 'gex_vix' : 'gex_dvol', fmt(vol, 1)), S + sd) }
  var sc = el('div', 'gx-tbl'); sc.appendChild(t.t); box.appendChild(sc);
  if (chartSym(d.s)) {
    var a = el('div', 'actions');
    var b = el('button', null, TX('gex_on_chart')); b.onclick = function(){ if (window.TECH && TECH.showGex) TECH.showGex(chartSym(d.s)) }; a.appendChild(b);
    box.appendChild(a);
  }
  var wrap = el('div', 'cv gx-small'); box.appendChild(wrap);
  var p = d.prof || {};
  plot(wrap, {title: TX('gex_prof'), lines: [{x: p.x || [], y: p.y || [], color: K.acc, name: TX('gex_total'), tfmt: usd}], zero: true, yfmt: usd, xfmt: function(v){ return px(v, S) },
    vl: [{x: S, color: K.text, label: TX('gex_spot'), dash: [2, 3]}, {x: lv.zero, color: K.acc, label: TX('gex_flip')}]});
}
function chartSym(s){ return s === 'NDX' ? null : {SPX: 'S&P', BTC: 'BTC', ETH: 'ETH'}[s] || s }

/* ======================= VOLS: the volatility surface ======================= */
function drawVols(box, d){
  var sf = d.surf || {}, K = C();
  var f = el('div', 'frm');
  [['3d', 'gex_3d'], ['heat', 'gex_heat']].forEach(function(m){ f.appendChild(chip(TX(m[1]), ox.vmode === m[0], function(){ ox.vmode = m[0]; clear(box); symBar(box); drawVols(box, d) })) });
  var term = d.term || [], iv30 = d.em && d.em.iv30;
  stat(box, [[TX('gex_iv30'), ivp(iv30)], term.length ? [TX('gex_front_iv'), ivp(term[0][2])] : null, term.length > 1 ? [TX('gex_back_iv'), ivp(term[term.length - 1][2])] : null,
    d.dvol ? ['DVOL', fmt(d.dvol, 1)] : null, d.s === 'SPX' && T.Q.VIX ? ['VIX', fmt(T.Q.VIX.value, 2)] : null]);
  box.appendChild(f);
  if (!sf.iv || !sf.iv.length) { box.appendChild(el('div', 'empty', TX('no_data_yet'))); return }
  var top = el('div', 'cv gx-3d'); box.appendChild(top);
  var zs = sf.iv, xl = sf.m.map(function(m){ return fmt(m * 100, 0) + '%' }), yl = sf.d.map(function(x){ return I.dm(x) });
  if (ox.vmode === '3d') surface(top, zs, {xl: xl, yl: yl, zfmt: ivp, xname: TX('gex_moneyness'), yname: TX('gex_expiry'), zname: 'IV'});
  else heatGrid(top, zs, {xl: xl, yl: yl, zfmt: ivp, xname: TX('gex_moneyness')});
  if (!ox.exp || sf.d.indexOf(ox.exp) < 0) ox.exp = sf.d[0];
  var f2 = el('div', 'frm');
  sf.d.forEach(function(x){ f2.appendChild(chip(I.dm(x), x === ox.exp, function(){ ox.exp = x; clear(box); symBar(box); drawVols(box, d) })) });
  box.appendChild(f2);
  var two = el('div', 'gx-two'); box.appendChild(two);
  var w1 = el('div', 'cv gx-small'), w2 = el('div', 'cv gx-small'); two.appendChild(w1); two.appendChild(w2);
  var row = zs[sf.d.indexOf(ox.exp)] || [];
  plot(w1, {title: TX('gex_smile', F.dmy(ox.exp)), lines: [{x: sf.m.map(function(m){ return m * 100 }), y: row.map(function(v){ return v == null ? null : v * 100 }), color: K.cyan, tfmt: function(v){ return fmt(v, 1) + '%' }}],
    yfmt: function(v){ return fmt(v, 0) + '%' }, xfmt: function(v){ return fmt(v, 0) + '%' }, vl: [{x: 100, color: K.faint, dash: [2, 3]}]});
  var t2 = term.filter(function(x){ return x[2] != null });
  plot(w2, {title: TX('gex_term'), lines: [{x: t2.map(function(x){ return x[1] }), y: t2.map(function(x){ return x[2] * 100 }), color: K.acc, tfmt: function(v){ return fmt(v, 1) + '%' }}],
    yfmt: function(v){ return fmt(v, 0) + '%' }, xfmt: function(v){ return fmt(v, 0) + TX('gex_d') }});
  if (d.dvol_hist && d.dvol_hist.length) {
    var w3 = el('div', 'cv gx-small'); box.appendChild(w3);
    var h = d.dvol_hist;
    plot(w3, {title: TX('gex_dvol_t'), time: true, lines: [{x: h.map(function(r){ return Date.parse(r[0] + 'Z') }), y: h.map(function(r){ return r[1] }), color: K.violet, name: 'DVOL'}],
      yfmt: function(v){ return fmt(v, 0) }});
  }
}

function surface(wrap, zs, o){
  var st = wrap.__st || (wrap.__st = {yaw: -0.75, pitch: 0.55});
  keep(wrap, function(){
    var c = canvasIn(wrap); if (!c) return;
    var g = c.g, W = c.W, H = c.H, K = C(), ny = zs.length, nx = zs[0].length;
    var zv = []; zs.forEach(function(r){ r.forEach(function(v){ if (v != null) zv.push(v) }) });
    if (!zv.length) return;
    var zlo = Math.min.apply(null, zv), zhi = Math.max.apply(null, zv), zsp = (zhi - zlo) || 1;
    var cy = Math.cos(st.yaw), sy = Math.sin(st.yaw), cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
    var raw = function(i, j, z){
      var x = (i / (nx - 1) - 0.5) * 2, y = (j / Math.max(ny - 1, 1) - 0.5) * 2, h = (z - 0.5) * 1.5;
      var rx = x * cy - y * sy, ry = x * sy + y * cy;
      return [rx, -(h * cp - ry * sp) * 0.9, ry * cp + h * sp];
    };
    var bx = [], by = [];
    [0, nx - 1].forEach(function(i){ [0, ny - 1].forEach(function(j){ [0, 1].forEach(function(z){ var q = raw(i, j, z); bx.push(q[0]); by.push(q[1]) }) }) });
    var minx = Math.min.apply(null, bx), maxx = Math.max.apply(null, bx), miny = Math.min.apply(null, by), maxy = Math.max.apply(null, by);
    var sc = Math.min((W - 110) / (maxx - minx || 1), (H - 70) / (maxy - miny || 1));
    var ox_ = W / 2 - (minx + maxx) / 2 * sc, oy = 34 + (H - 70) / 2 - (miny + maxy) / 2 * sc;
    var P = function(i, j, z){ var q = raw(i, j, z); return [ox_ + q[0] * sc, oy + q[1] * sc, q[2]] };
    var quads = [];
    for (var j = 0; j < ny - 1; j++) for (var i = 0; i < nx - 1; i++) {
      var v = [zs[j][i], zs[j][i + 1], zs[j + 1][i + 1], zs[j + 1][i]];
      if (v.some(function(x){ return x == null })) continue;
      var n = v.map(function(x){ return (x - zlo) / zsp });
      var p = [P(i, j, n[0]), P(i + 1, j, n[1]), P(i + 1, j + 1, n[2]), P(i, j + 1, n[3])];
      quads.push({p: p, d: (p[0][2] + p[1][2] + p[2][2] + p[3][2]) / 4, t: (n[0] + n[1] + n[2] + n[3]) / 4});
    }
    g.strokeStyle = alpha(K.text, 0.08);
    for (var a = 0; a < nx; a += Math.max(1, Math.floor(nx / 6))) { var f0 = P(a, 0, 0), f1 = P(a, ny - 1, 0); g.beginPath(); g.moveTo(f0[0], f0[1]); g.lineTo(f1[0], f1[1]); g.stroke() }
    for (var b = 0; b < ny; b += Math.max(1, Math.floor(ny / 6))) { var e0 = P(0, b, 0), e1 = P(nx - 1, b, 0); g.beginPath(); g.moveTo(e0[0], e0[1]); g.lineTo(e1[0], e1[1]); g.stroke() }
    quads.sort(function(a, b){ return b.d - a.d });
    quads.forEach(function(q){
      g.beginPath(); g.moveTo(q.p[0][0], q.p[0][1]); for (var k = 1; k < 4; k++) g.lineTo(q.p[k][0], q.p[k][1]); g.closePath();
      g.fillStyle = seq(q.t); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.18)'; g.stroke();
    });
    g.fillStyle = K.faint; g.textAlign = 'center';
    for (var xi = 0; xi < nx; xi += Math.max(1, Math.floor(nx / 5))) { var q0 = P(xi, 0, 0); g.fillText(o.xl[xi], q0[0], q0[1] + 12) }
    for (var yi = 0; yi < ny; yi += Math.max(1, Math.floor(ny / 5))) { var q1 = P(nx - 1, yi, 0); g.fillText(o.yl[yi], q1[0] + 18, q1[1] + 4) }
    g.textAlign = 'left';
    var gw = 120, gx = W - gw - 12, gy = 12;
    for (var s = 0; s < gw; s++) { g.fillStyle = seq(s / gw); g.fillRect(gx + s, gy, 1, 7) }
    g.fillStyle = K.muted; g.fillText(o.zfmt(zlo), gx, gy + 16); var hi = o.zfmt(zhi); g.fillText(hi, gx + gw - g.measureText(hi).width, gy + 16);
    g.fillText(o.zname + ' · ' + o.xname + ' × ' + o.yname, 10, 12);
  });
  if (!wrap.__drag) {
    wrap.__drag = true;
    var down = null;
    wrap.addEventListener('pointerdown', function(e){ down = [e.clientX, e.clientY, st.yaw, st.pitch]; try { wrap.setPointerCapture(e.pointerId) } catch(x){} });
    wrap.addEventListener('pointermove', function(e){ if (!down) return; st.yaw = down[2] + (e.clientX - down[0]) / 150; st.pitch = Math.max(0.1, Math.min(1.3, down[3] + (e.clientY - down[1]) / 200)); wrap.__draw() });
    wrap.addEventListener('pointerup', function(){ down = null });
    wrap.addEventListener('pointercancel', function(){ down = null });
    wrap.style.touchAction = 'none';
  }
}
function heatGrid(wrap, zs, o){
  keep(wrap, function(){
    var c = canvasIn(wrap); if (!c) return;
    var g = c.g, W = c.W, H = c.H, K = C(), ny = zs.length, nx = zs[0].length, L = 64, TOP = 30, B = 22;
    var zv = []; zs.forEach(function(r){ r.forEach(function(v){ if (v != null) zv.push(v) }) });
    var lo = Math.min.apply(null, zv), hi = Math.max.apply(null, zv), sp = (hi - lo) || 1;
    var cw = (W - L - 8) / nx, ch = (H - TOP - B) / ny;
    var hatch = document.createElement('canvas'); hatch.width = hatch.height = 6; var hg = hatch.getContext('2d'); hg.strokeStyle = alpha(K.text, 0.09); hg.beginPath(); hg.moveTo(0, 6); hg.lineTo(6, 0); hg.stroke();
    var pat = g.createPattern(hatch, 'repeat');
    for (var j = 0; j < ny; j++) {
      g.fillStyle = K.muted; g.textAlign = 'right'; g.fillText(o.yl[j], L - 6, TOP + (j + 0.5) * ch); g.textAlign = 'left';
      for (var i = 0; i < nx; i++) {
        var v = zs[j][i];
        if (v == null) { g.fillStyle = alpha(K.text, 0.025); g.fillRect(L + i * cw + 0.5, TOP + j * ch + 0.5, cw - 1, ch - 1); g.fillStyle = pat; g.fillRect(L + i * cw + 0.5, TOP + j * ch + 0.5, cw - 1, ch - 1); continue }
        g.fillStyle = seq((v - lo) / sp); g.fillRect(L + i * cw + 0.5, TOP + j * ch + 0.5, cw - 1, ch - 1);
        if (cw > 38 && ch > 13) { g.fillStyle = (v - lo) / sp > 0.55 ? 'rgba(0,0,0,0.8)' : 'rgba(255,255,255,0.88)'; g.textAlign = 'center'; g.fillText(o.zfmt(v), L + (i + 0.5) * cw, TOP + (j + 0.5) * ch); g.textAlign = 'left' }
      }
    }
    var atm = o.xl.indexOf('100%');
    if (atm >= 0) { g.strokeStyle = alpha(K.text, 0.55); g.setLineDash([3, 3]); g.strokeRect(L + atm * cw + 0.5, TOP + 0.5, cw - 1, ny * ch - 1); g.setLineDash([]) }
    g.fillStyle = K.faint; g.textAlign = 'center';
    for (var x = 0; x < nx; x += Math.max(1, Math.ceil(nx / 10))) g.fillText(o.xl[x], L + (x + 0.5) * cw, H - B / 2);
    g.textAlign = 'left';
    var gw = Math.min(220, W / 3), gx = W - gw - 10;
    for (var q = 0; q < gw; q++) { g.fillStyle = seq(q / gw); g.fillRect(gx + q, 8, 1, 8) }
    g.fillStyle = K.muted; g.textAlign = 'right'; g.fillText(o.zfmt(lo), gx - 6, 12); g.textAlign = 'left'; g.fillText(o.zfmt(hi), gx + gw + 6 > W - 30 ? gx + gw - g.measureText(o.zfmt(hi)).width : gx + gw + 6, 24 > H ? 12 : 24);
    g.fillStyle = K.faint; g.fillText((o.zname || 'IV') + ' · ' + (o.xname || ''), L, 12);
    c.cv.onmousemove = function(e){
      var r = c.cv.getBoundingClientRect(), i = Math.floor((e.clientX - r.left - L) / cw), j = Math.floor((e.clientY - r.top - TOP) / ch);
      if (i < 0 || j < 0 || i >= nx || j >= ny) return untip();
      var rowv = zs[j].filter(function(v){ return v != null });
      tip([[o.yl[j] + ' · ' + o.xl[i]], [zs[j][i] == null ? '—' : o.zfmt(zs[j][i])], atm >= 0 && zs[j][atm] != null && zs[j][i] != null ? ['ATM ' + o.zfmt(zs[j][atm]) + ' · ' + (zs[j][i] >= zs[j][atm] ? '+' : '') + fmt((zs[j][i] - zs[j][atm]) * 100, 1) + TX('pl_pp')] : null,
        rowv.length ? [TX('pl_min') + ' ' + o.zfmt(Math.min.apply(null, rowv)) + ' · ' + TX('pl_max') + ' ' + o.zfmt(Math.max.apply(null, rowv))] : null].filter(Boolean), e);
    };
    c.cv.onmouseleave = untip;
  });
}

/* ======================= GRK: greeks ======================= */
var GRK = [['dc', 'Δ ' + 'C'], ['dp', 'Δ ' + 'P'], ['g', 'Γ'], ['tc', 'Θ C'], ['tp', 'Θ P'], ['v', 'ν']];
function gfmt(k){ return function(v){ return v == null ? '—' : k === 'dc' || k === 'dp' ? fmt(v, 2) : k === 'g' ? fmt(v, 3) : fmt(v, Math.abs(v) >= 100 ? 0 : 2) } }
function drawGrk(box, d){
  var gk = d.grk || {}, S = d.px;
  var f = el('div', 'frm');
  GRK.forEach(function(x){ f.appendChild(chip(x[1], ox.grk === x[0], function(){ ox.grk = x[0]; clear(box); symBar(box); drawGrk(box, d) })) });
  f.appendChild(el('span', 'tc-sep'));
  [['table', 'gex_table'], ['3d', 'gex_3d']].forEach(function(m){ f.appendChild(chip(TX(m[1]), ox.gmode === m[0], function(){ ox.gmode = m[0]; clear(box); symBar(box); drawGrk(box, d) })) });
  box.appendChild(f);
  if (!gk.k || !gk.k.length || !gk[ox.grk]) { box.appendChild(el('div', 'empty', TX('no_data_yet'))); return }
  var M = gk[ox.grk], fm = gfmt(ox.grk);
  if (ox.gmode === '3d') {
    var wrap = el('div', 'cv gx-3d'); box.appendChild(wrap);
    surface(wrap, M, {xl: gk.k.map(function(k){ return fmt(k, dgt(S)) }), yl: gk.d.map(function(x){ return I.dm(x) }), zfmt: fm, xname: TX('gex_strike'), yname: TX('gex_expiry'), zname: TX('grk_' + ox.grk)});
  } else {
    var cols = [{t: TX('gex_strike'), l: true}].concat(gk.d.map(function(x){ return {t: I.dm(x)} }));
    var t = F.table(cols); t.t.classList.add('mx');
    var all = []; M.forEach(function(r){ r.forEach(function(v){ if (v != null) all.push(v) }) });
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), amax = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
    var nearest = gk.k.reduce(function(a, k){ return Math.abs(k - S) < Math.abs(a - S) ? k : a }, gk.k[0]);
    var need = Math.max(1, Math.ceil(gk.d.length / 2));
    gk.k.slice().reverse().forEach(function(k){
      var j = gk.k.indexOf(k), have = gk.d.filter(function(_, i){ return M[i] && M[i][j] != null }).length;
      if (have < need && k !== nearest) return;
      var tr = el('tr', k === nearest ? 'me' : null);
      tr.appendChild(F.td(fmt(k, dgt(S)), 'l'));
      gk.d.forEach(function(_, i){
        var v = M[i] && M[i][j], cell = F.td(fm(v));
        if (v != null) { var dv = ox.grk === 'dc' || ox.grk === 'dp' || ox.grk === 'tc' || ox.grk === 'tp', tt = (v - lo) / ((hi - lo) || 1); cell.style.background = dv ? div(v / amax) : seq(tt); cell.style.color = dv || tt < 0.55 ? '#eef2f7' : '#0b0d10' }
        tr.appendChild(cell);
      });
      t.body.appendChild(tr);
    });
    var sc = el('div', 'gx-tbl'); sc.appendChild(t.t); box.appendChild(sc);
    var me = t.body.querySelector('tr.me'); if (me) setTimeout(function(){ sc.scrollTop = Math.max(0, me.offsetTop - sc.clientHeight / 2) }, 0);
    var Kc = C(), PAL = [Kc.cyan, Kc.acc, Kc.violet, Kc.up, Kc.down, Kc.blue], picks = gk.d.map(function(x, i){ return i }).filter(function(i){ return M[i] && M[i].filter(function(v){ return v != null }).length >= 3 }).slice(0, 6);
    if (picks.length) {
      var gw = el('div', 'cv gx-small'); gw.style.height = '280px'; box.appendChild(gw);
      plot(gw, {title: TX('grk_' + ox.grk) + ' · ' + TX('gex_strike'), lines: picks.map(function(i, q){ return {x: gk.k, y: M[i], color: PAL[q % PAL.length], name: I.dm(gk.d[i]), width: q ? 1.5 : 2.2, tfmt: fm} }),
        yfmt: fm, xfmt: function(v){ return fmt(v, dgt(S)) }, vl: [{x: S, color: alpha(Kc.text, 0.5), label: TX('gex_spot') + ' ' + px(S), dash: [2, 3]}], extremes: false, fill: false, deltas: false});
    }
  }
}

/* ======================= GEXH: history ======================= */
var ETF = window.Intl ? new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}) : null;
var HOL = {};
function holidays(y){ if (!HOL[y]) { HOL[y] = {}; ((window.MON && MON.nyseHolidays) ? MON.nyseHolidays(y) : []).forEach(function(h){ HOL[y][h[0]] = 1 }) } return HOL[y] }
function tradingDay(d){ if (!d) return false; var w = new Date(d + 'T12:00:00Z').getUTCDay(); return w > 0 && w < 6 && !holidays(+d.slice(0, 4))[d] }
function earlyClose(d){
  if (!tradingDay(d)) return false;
  var md = d.slice(5), w = new Date(d + 'T12:00:00Z').getUTCDay(), th = Object.keys(holidays(+d.slice(0, 4))).filter(function(x){ return x.slice(5, 7) === '11' })[0];
  return (th && new Date(Date.parse(th + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10) === d) || ((md === '07-03' || md === '12-24') && w >= 1 && w <= 4);
}
function etMin(iso){ if (!ETF) return 600; var p = ETF.formatToParts(new Date(iso)), h = 0, m = 0; p.forEach(function(x){ if (x.type === 'hour') h = +x.value; if (x.type === 'minute') m = +x.value }); return h * 60 + m }
function cleanHist(h, kind){
  var intra = (h.intra || []).filter(function(x){ return x && x.t && x.k && x.g }), days = (h.days || []).filter(function(x){ return x && x.d });
  if (kind !== 'crypto') {
    intra = intra.filter(function(x){ var m = etMin(x.t); return tradingDay(x.day) && m >= 570 && m <= (earlyClose(x.day) ? 810 : 990) });
    days = days.filter(function(x){ return tradingDay(x.d) });
  }
  return {intra: intra, days: days};
}
function drawHist(box, d, h){
  h = cleanHist(h || {}, d.kind); var K = C(), intra = h.intra, days = h.days, S = d.px;
  var sess = []; intra.forEach(function(x){ if (sess.indexOf(x.day) < 0) sess.push(x.day) });
  if (!ox.day || sess.indexOf(ox.day) < 0) ox.day = sess[sess.length - 1];
  var f = el('div', 'frm');
  sess.forEach(function(s){ f.appendChild(chip(I.dm(s), s === ox.day, function(){ ox.day = s; clear(box); symBar(box); drawHist(box, d, h) })) });
  box.appendChild(f);
  var pts = intra.filter(function(x){ return x.day === ox.day }), lastP = pts[pts.length - 1];
  if (lastP) stat(box, [[TX('gex_spot'), px(lastP.px)], [TX('gex_total'), usd(lastP.gex), lastP.gex >= 0 ? 'up' : 'down'],
    [TX('gex_flip'), px(lastP.zero, lastP.px) + ' ' + dist(lastP.zero, lastP.px)], [TX('gex_cwall'), px(lastP.cw, lastP.px), 'up'], [TX('gex_pwall'), px(lastP.pw, lastP.px), 'down'],
    ['IV30', ivp(lastP.iv)]]);
  var wrap = el('div', 'cv gx-imap'); box.appendChild(wrap);
  if (pts.length) heatMap(wrap, pts, d);
  else wrap.appendChild(el('div', 'empty', TX('gex_hist_none')));
  var two = el('div', 'gx-two'); box.appendChild(two);
  var w1 = el('div', 'cv gx-small'), w2 = el('div', 'cv gx-small'); two.appendChild(w1); two.appendChild(w2);
  var tt = pts.map(function(p){ return Date.parse(p.t) / 1000 });
  window.CH.draw(w1, {title: TX('gex_iv_day'), x: 'time', intraday: true, fill: false, extremes: false, series: [
    {name: 'IV30', x: tt, y: pts.map(function(p){ return p.iv == null ? null : p.iv * 100 }), color: K.violet, width: 2, dots: false, fmt: function(v){ return fmt(v, 1) + '%' }},
    {name: TX('gex_st_front'), x: tt, y: pts.map(function(p){ return p.st }), color: K.cyan, axis: 'y2', width: 1.6, dots: false, fmt: function(v){ return fmt(v, 2) + '%' }}],
    yfmt: function(v){ return fmt(v, 1) + '%' }, y2fmt: function(v){ return fmt(v, 2) + '%' }});
  var dd = days.slice(-120), cats = dd.map(function(r){ return I.dm(r.d) });
  window.CH.draw(w2, {title: TX('gex_daily'), cats: cats, barLabels: false, series: [
    {name: TX('gex_total'), type: 'bar', y: dd.map(function(r){ return r.gex }), color: K.up, colorFn: function(v){ return v >= 0 ? K.up : K.down }, fmt: usd},
    {name: TX('gex_spot'), y: dd.map(function(r){ return r.px }), color: K.text, axis: 'y2', width: 1.6, dots: false, fmt: function(v){ return px(v, S) }}],
    yfmt: usd, y2fmt: function(v){ return px(v, S) }, zero: true});
  if (dd.length) {
    var w3 = el('div', 'cv gx-small gx-lv'); box.appendChild(w3);
    var bands = [];
    dd.forEach(function(r, i){ if (r.zero != null && r.px < r.zero) bands.push({x0: i - 0.5, x1: i + 0.5, color: alpha(K.down, 0.07)}) });
    window.CH.draw(w3, {title: TX('gex_px_flip'), cats: cats, fill: false, xbands: bands, extremes: false, notes: bands.length ? [['▮ ' + TX('gex_below_flip'), alpha(K.down, 0.9)]] : null, series: [
      {name: TX('gex_pwall'), type: 'dots', r: 5, swatch: K.down, y: dd.map(function(r){ return r.pw }), color: K.down, fmt: function(v){ return px(v, S) }},
      {name: TX('gex_cwall'), type: 'dots', r: 2.8, swatch: K.up, y: dd.map(function(r){ return r.cw }), color: K.up, fmt: function(v){ return px(v, S) }},
      {name: TX('gex_flip'), y: dd.map(function(r){ return r.zero }), color: K.acc, dash: [5, 4], width: 1.5, dots: false, fmt: function(v){ return px(v, S) }},
      {name: TX('gex_spot'), y: dd.map(function(r){ return r.px }), color: K.text, width: 2.2, dots: false, fmt: function(v){ return px(v, S) }}],
      yfmt: function(v){ return px(v, S) }});
  }
}
function heatMap(wrap, pts, d){
  keep(wrap, function(){
    var c = canvasIn(wrap); if (!c) return;
    var g = c.g, W = c.W, H = c.H, K = C(), font = getComputedStyle(document.body).fontFamily, S = d.px;
    var ts = pts.map(function(p){ return Date.parse(p.t) });
    var gaps = ts.slice(1).map(function(t, i){ return t - ts[i] }).sort(function(a, b){ return a - b });
    var med = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 9e5;
    var lo = Infinity, hi = -Infinity, mags = [], stepK = Infinity;
    pts.forEach(function(p){
      p.k.forEach(function(k, i){ lo = Math.min(lo, k); hi = Math.max(hi, k); if (p.g[i]) mags.push(Math.abs(p.g[i])); if (i) stepK = Math.min(stepK, k - p.k[i - 1]) });
      lo = Math.min(lo, p.px); hi = Math.max(hi, p.px);
    });
    if (!isFinite(lo)) return;
    if (!isFinite(stepK) || stepK <= 0) stepK = (hi - lo) / 20 || 1;
    var span = hi - lo;
    pts.forEach(function(p){ ['cw', 'pw', 'zero'].forEach(function(key){ var v = p[key]; if (v != null && v > lo - span * 0.15 && v < hi + span * 0.15) { lo = Math.min(lo, v); hi = Math.max(hi, v) } }) });
    lo -= Math.max(stepK / 2, (hi - lo) * 0.015); hi += Math.max(stepK / 2, (hi - lo) * 0.015);
    mags.sort(function(a, b){ return a - b });
    var M = mags.length ? mags[Math.min(mags.length - 1, Math.floor(mags.length * 0.97))] : 1; M = M || 1;
    g.font = '11px ' + font;
    var R = Math.max(54, g.measureText(px(hi, S)).width + 22), L = 6, B = 22;
    var items = [[K.text, TX('gex_spot'), 'line'], [K.acc, TX('gex_flip'), 'dash'], [K.up, TX('gex_cwall'), 'dot'], [K.down, TX('gex_pwall'), 'dot']];
    var legW = items.reduce(function(s, it){ return s + g.measureText(it[1]).width + 30 }, 0), scaleW = 150;
    var TOP = legW + scaleW + 24 <= W - L - 6 ? 28 : 48;
    var PW = W - L - R, PH = H - TOP - B; if (PW < 60 || PH < 60) return;
    var t0 = ts[0], t1 = ts[ts.length - 1] + med;
    var X = function(t){ return L + (t - t0) / (t1 - t0) * PW }, Y = function(v){ return TOP + (hi - v) / (hi - lo) * PH };
    g.fillStyle = alpha(K.text, 0.018); g.fillRect(L, TOP, PW, PH);
    g.save(); g.beginPath(); g.rect(L, TOP, PW, PH); g.clip();
    pts.forEach(function(p, j){
      var xa = X(ts[j]), xb = X(j + 1 < pts.length ? Math.min(ts[j + 1], ts[j] + 3 * med) : ts[j] + med), w = Math.max(1, xb - xa + 0.5);
      p.k.forEach(function(k, i){
        var v = p.g[i]; if (!v) return;
        var kd = i ? (k + p.k[i - 1]) / 2 : k - stepK / 2, ku = i < p.k.length - 1 ? (k + p.k[i + 1]) / 2 : k + stepK / 2;
        var ya = Y(ku), yb = Y(kd), t = Math.min(1, Math.sqrt(Math.abs(v) / M));
        g.fillStyle = alpha(v > 0 ? K.up : K.down, 0.05 + 0.85 * t);
        g.fillRect(xa, ya, w, Math.max(1, yb - ya + 0.5));
      });
    });
    var yt = ticks(lo, hi, Math.max(3, Math.floor(PH / 46)));
    yt.forEach(function(v){ var y = Math.round(Y(v)) + 0.5; g.strokeStyle = alpha(K.text, 0.07); g.beginPath(); g.moveTo(L, y); g.lineTo(L + PW, y); g.stroke() });
    var path = function(key, col, dash, w){
      g.beginPath(); var on = false;
      pts.forEach(function(p, j){
        var v = p[key]; if (v == null) { on = false; return }
        var x = X(ts[j]), y = Y(v);
        if (!on) { g.moveTo(x, y); on = true } else g.lineTo(x, y);
      });
      g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.lineJoin = 'round'; g.stroke(); g.setLineDash([]); g.lineWidth = 1;
    };
    var level = function(key, col){
      g.strokeStyle = col; g.lineWidth = 1.6; g.setLineDash([3, 3]); g.beginPath();
      pts.forEach(function(p, j){
        var v = p[key]; if (v == null || v < lo || v > hi) return;
        var y = Math.round(Y(v)) + 0.5, xa = X(ts[j]), xb = X(j + 1 < pts.length ? Math.min(ts[j + 1], ts[j] + 3 * med) : ts[j] + med);
        g.moveTo(xa, y); g.lineTo(xb, y);
      });
      g.stroke(); g.setLineDash([]); g.lineWidth = 1;
    };
    level('cw', alpha(K.up, 0.95)); level('pw', alpha(K.down, 0.95));
    path('zero', K.acc, [6, 4], 1.6);
    path('px', 'rgba(0,0,0,0.55)', null, 4.5); path('px', K.text, null, 2);
    g.restore();
    g.strokeStyle = alpha(K.text, 0.16); g.beginPath(); g.moveTo(L + PW + 0.5, TOP); g.lineTo(L + PW + 0.5, TOP + PH); g.moveTo(L, TOP + PH + 0.5); g.lineTo(L + PW, TOP + PH + 0.5); g.stroke();
    g.textBaseline = 'middle'; g.textAlign = 'left';
    yt.forEach(function(v){ var y = Y(v); if (y < TOP + 4 || y > TOP + PH - 4) return; g.fillStyle = K.faint; g.fillText(px(v, S), L + PW + 7, y) });
    var hour = 3600e3, every = hour;
    while ((t1 - t0) / every * 64 > PW && every < 6 * hour) every *= 2;
    if ((t1 - t0) / (every / 2) * 64 <= PW && every / 2 >= 15 * 60e3) every /= 2;
    g.textAlign = 'center';
    for (var t = Math.ceil(t0 / every) * every; t <= t1; t += every) {
      var x = X(t); if (x < L + 14 || x > L + PW - 14) continue;
      g.strokeStyle = alpha(K.text, 0.05); g.beginPath(); g.moveTo(Math.round(x) + 0.5, TOP); g.lineTo(Math.round(x) + 0.5, TOP + PH); g.stroke();
      g.fillStyle = K.faint; g.fillText(new Date(t).toLocaleTimeString(I.date, {hour: '2-digit', minute: '2-digit', timeZone: T.MSK}), x, TOP + PH + 12);
    }
    g.textAlign = 'right'; g.fillStyle = K.faint; g.fillText(I.tz, L + PW + R - 4, TOP + PH + 12);
    var tags = [], lastP = pts[pts.length - 1];
    tags.push({y: Y(lastP.px), text: px(lastP.px, S), bg: K.text, fg: '#0b0d10'});
    if (lastP.zero != null && lastP.zero > lo && lastP.zero < hi) tags.push({y: Y(lastP.zero), text: px(lastP.zero, S), bg: K.acc, fg: '#0b0d10'});
    tags.sort(function(a, b){ return a.y - b.y });
    for (var i = 1; i < tags.length; i++) if (tags[i].y - tags[i - 1].y < 17) tags[i].y = tags[i - 1].y + 17;
    g.font = '600 10.5px ' + font; g.textAlign = 'left';
    tags.forEach(function(tg){ var tw = g.measureText(tg.text).width + 10; g.fillStyle = tg.bg; g.fillRect(L + PW + 2, tg.y - 8, tw, 16); g.fillStyle = tg.fg; g.fillText(tg.text, L + PW + 7, tg.y) });
    g.font = '11px ' + font;
    var lx = L + 2, ly = 11;
    items.forEach(function(it){
      var tw = g.measureText(it[1]).width;
      if (lx + tw + 30 > W - 4) { lx = L + 2; ly += 18 }
      g.strokeStyle = it[0]; g.lineWidth = it[2] === 'line' ? 2 : 1.6; g.setLineDash(it[2] === 'dash' ? [5, 3] : it[2] === 'dot' ? [2, 2] : []);
      g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx + 14, ly); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
      g.fillStyle = K.muted; g.fillText(it[1], lx + 19, ly); lx += tw + 30;
    });
    var sw = 90, sx = TOP > 30 ? L + 2 + g.measureText('−' + usd(M)).width + 6 : Math.max(lx + 6 + g.measureText('−' + usd(M)).width, W - 8 - sw - g.measureText('+' + usd(M)).width - 6), sy = TOP > 30 ? ly + 18 : ly;
    var gr = g.createLinearGradient(sx, 0, sx + sw, 0);
    gr.addColorStop(0, alpha(K.down, 0.9)); gr.addColorStop(0.5, alpha(K.text, 0.06)); gr.addColorStop(1, alpha(K.up, 0.9));
    g.fillStyle = gr; g.fillRect(sx, sy - 4, sw, 8);
    g.fillStyle = K.muted; g.textAlign = 'right'; g.fillText('−' + usd(M), sx - 5, sy); g.textAlign = 'left'; g.fillText('+' + usd(M), sx + sw + 5, sy);
    c.cv.onmousemove = function(e){
      var r = c.cv.getBoundingClientRect(), mx_ = e.clientX - r.left, my_ = e.clientY - r.top;
      if (mx_ < L || mx_ > L + PW || my_ < TOP || my_ > TOP + PH) return untip();
      var t = t0 + (mx_ - L) / PW * (t1 - t0), j = 0;
      for (var q = 0; q < ts.length; q++) if (ts[q] <= t) j = q;
      var p = pts[j], v = hi - (my_ - TOP) / PH * (hi - lo), bi = -1, bd = Infinity;
      p.k.forEach(function(k, i){ if (Math.abs(k - v) < bd) { bd = Math.abs(k - v); bi = i } });
      var lines = [[new Date(p.t).toLocaleString(I.date, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: T.MSK}) + ' ' + I.tz]];
      if (bi >= 0) { lines.push([TX('gex_strike') + ' ' + px(p.k[bi], S)]); lines.push([TX('gex_net') + ': ' + usd(p.g[bi]), cls(p.g[bi])]) }
      lines.push([TX('gex_spot') + ': ' + px(p.px)], [TX('gex_flip') + ': ' + px(p.zero, S)], [TX('gex_total') + ': ' + usd(p.gex), cls(p.gex)]);
      tip(lines, e);
    };
    c.cv.onmouseleave = untip;
  });
}

/* ======================= levels for other functions (TECH, the bot brief) ======================= */
var CHART = {'S&P': 'SPX', 'SPX': 'SPX', 'SP500': 'SPX', 'BTCUSDT': 'BTC', 'BINANCE:BTCUSDT': 'BTC', 'ETHUSDT': 'ETH', 'BINANCE:ETHUSDT': 'ETH'};
var NOT_SAME = {'NDX': 1, 'NASDAQ': 1, 'RTY': 1, 'RUSSELL': 1};
function chartUnderlying(chartSymbol){
  var u = F.upSym(chartSymbol);
  if (NOT_SAME[u]) return null;
  var s = CHART[u] || u;
  return ALL.indexOf(s) >= 0 && s !== 'NDX' ? s : null;
}
var lvCache = {};
function levelsFor(chartSymbol){
  var s = chartUnderlying(chartSymbol);
  if (!s) return Promise.resolve(null);
  var c = lvCache[s]; if (c && Date.now() - c.at < 300e3) return Promise.resolve(c.v);
  return load(s).then(function(d){
    var lv = d.levels || {}, em = d.em || {}, out = {sym: s, px: d.px, zero: lv.zero, cwall: lv.cwall, pwall: lv.pwall, pos: lv.pos, neg: lv.neg, d1: em.d1, updated: d.updated};
    lvCache[s] = {at: Date.now(), v: out}; return out;
  }).catch(function(){ lvCache[s] = {at: Date.now(), v: null}; return null });
}
window.OPTX = {levels: levelsFor, norm: norm, ALL: ALL, open: open};

/* ======================= commands ======================= */
var Cm = T.CMDS;
Cm.GEX = function(a){ open('GEX', a) }; Cm.GAMMA = Cm.GEX; Cm['ГАММА'] = Cm.GEX;
Cm.LVL = function(a){ open('LVL', a) }; Cm.LEVELS = Cm.LVL; Cm.EXPM = Cm.LVL; Cm['УРОВНИ'] = Cm.LVL;
Cm.VOLS = function(a){ open('VOLS', a) }; Cm.SKEW = Cm.VOLS; Cm.SMILE = Cm.VOLS; Cm['ВОЛАТИЛЬНОСТЬ'] = Cm.VOLS;
Cm.GRK = function(a){ open('GRK', a) }; Cm.GREEKS = Cm.GRK; Cm['ГРЕКИ'] = Cm.GRK;
Cm.GEXH = function(a){ open('GEXH', a) }; Cm.IMAPG = Cm.GEXH;
['GEX', 'LVL', 'VOLS', 'GRK', 'GEXH'].forEach(function(k){ T.SUFFIX[k] = 1 });
})();
