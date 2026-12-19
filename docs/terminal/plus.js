(function(){
'use strict';
var T = window.TERM, F = window.FN;
if (!T || !F) return;
var $ = T.$, el = T.el, TX = T.TX, I = T.I, fmt = T.fmt, pct = T.pct, cls = T.cls, store = T.store;
var clear = F.clear, table = F.table, td = F.td, num = F.num, price = F.price;
var C = T.CMDS, LX = Math.max(0, ['en', 'ru', 'zh', 'ar'].indexOf(I.lang));
var within = F.within || function(pid, redraw, fn){ return fn() };
var DAY = 86400;

/* ======================= common ======================= */
function Panel(pid, key, draws){
  var st = {tab: Object.keys(draws)[0], arg: '', seq: 0};
  function render(){
    if (!F.visible(pid)) return;
    $(key + '-code').textContent = st.tab; $(key + '-sub').textContent = '';
    var box = clear($(key + '-body')); st.seq++;
    within(pid, render, function(){ try { draws[st.tab](box, st, st.seq) } catch(e){ console.error(e); F.errBox(box, e) } });
  }
  F.tabs($(key + '-tabs'), 't', function(t){ st.tab = t; st.arg = ''; render() });
  F.RENDER[pid] = function(){ if (!$(key + '-body').firstChild) render() };
  return {st: st, render: render, open: function(tab, arg){
    st.tab = tab; st.arg = String(arg || '').trim(); F.setTab($(key + '-tabs'), 't', tab);
    clear($(key + '-body')); T.show(pid); if (!$(key + '-body').firstChild) render();
  }};
}
function px(v){ return v == null || isNaN(v) ? '—' : Math.abs(v) < 5e-7 ? fmt(0, 2) : price(v) }
function N(s){ var v = parseFloat(String(s == null ? '' : s).replace(/[\s ]/g, '').replace(',', '.')); return isFinite(v) ? v : null }
function saved(k, def){ try { var v = JSON.parse(store(k) || 'null'); if (v && typeof v === 'object') { Object.keys(def).forEach(function(x){ if (v[x] == null) v[x] = def[x] }); return v } } catch(e){} return def }
function keep(k, v){ store(k, JSON.stringify(v)) }
function form(box, fields, onGo, btn){
  var f = el('form', 'frm'), inputs = {}; f.autocomplete = 'off';
  fields.forEach(function(x){
    if (!x) return;
    var lab = el('label', null, x.label), inp;
    if (x.opts) { inp = el('select'); x.opts.forEach(function(o){ inp.appendChild(new Option(o[1], o[0])) }); inp.value = x.v }
    else { inp = el('input', x.t || 'n'); inp.value = x.v == null ? '' : x.v; inp.style.width = x.w || '78px'; if (x.t !== 't') inp.inputMode = 'decimal'; if (x.ph) inp.placeholder = x.ph }
    inp.name = x.k; lab.appendChild(inp); f.appendChild(lab); inputs[x.k] = inp;
  });
  var b = el('button', 'btn solid', btn || TX('pl_calc')); b.type = 'submit'; f.appendChild(b);
  function vals(){ var o = {}; Object.keys(inputs).forEach(function(k){ o[k] = inputs[k].value.trim() }); return o }
  f.onsubmit = function(e){ e.preventDefault(); onGo(vals()) };
  box.appendChild(f);
  return {f: f, inputs: inputs, vals: vals};
}
function stat(box, pairs){
  var s = el('div', 'stat');
  pairs.forEach(function(x){ if (!x) return; var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', x[2] || null, x[1])); s.appendChild(sp) });
  box.appendChild(s); return s;
}
function chips(box, list, cur, pick){
  var f = el('div', 'frm');
  list.forEach(function(x){ var b = el('button', 'chipbtn' + (x[0] === cur ? ' on' : ''), x[1]); b.type = 'button'; b.onclick = function(){ pick(x[0]) }; f.appendChild(b) });
  box.appendChild(f); return f;
}
function cv(box, h){ var c = el('div', 'cv'); c.style.flex = 'none'; c.style.height = 'max(' + (h || 230) + 'px, ' + Math.round((h || 230) / 7.2) + 'vh)'; box.appendChild(c); return c }
function wait(box){ F.loading(box); return box }
function bad(box, k){ box.appendChild(el('div', 'err', TX(k || 'pl_bad'))) }
function ts(d){ return Date.parse(String(d).slice(0, 10) + 'T00:00:00Z') / 1000 }
function sortTable(head, rows, st, k0, paint){
  return table(head.map(function(h){ return {t: h.t, k: h.k, sort: h.k ? 1 : 0, l: h.l} }), {sortKey: st.sk || k0, sortDir: st.sd || -1,
    onSort: function(k){ if ((st.sk || k0) === k) st.sd = -(st.sd || -1); else { st.sk = k; st.sd = -1 } paint() }});
}
function sortBy(rows, key, dir){ return rows.slice().sort(function(a, b){ var x = key(a), y = key(b); if (x == null) return 1; if (y == null) return -1; return (x - y) * dir }) }
function svg(tag, attrs, parent){
  var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attrs || {}).forEach(function(k){ e.setAttribute(k, attrs[k]) });
  if (parent) parent.appendChild(e); return e;
}
function xyChart(box, sets, o){
  o = o || {};
  var wrap = el('div', 'blk'); box.appendChild(wrap);
  var dash = function(d){ return d ? String(d).split(/[\s,]+/).map(Number) : null };
  var ser = sets.filter(Boolean).map(function(st){
    return {name: st.name, color: st.color, type: st.dots ? 'dots' : st.type || 'line', x: st.pts.map(function(p){ return p[0] }), y: st.pts.map(function(p){ return p[1] }), width: st.w || 2,
      dash: dash(st.dash), fill: st.fill, axis: st.axis, tag: st.tag, dots: st.markers, fmt: st.fmt, extremes: st.extremes};
  });
  var vl = (o.vl || []).slice(); if (o.vx != null) vl.push({x: o.vx, color: 'rgba(230,234,240,.45)', label: o.vxLabel, dash: [3, 4]});
  wrap.appendChild(window.CH.sized(o.h || 220, {series: ser, xfmt: o.xf, yfmt: o.yf, y2fmt: o.y2f, vl: vl, hl: o.hl, bands: o.bands, xbands: o.xbands, scatter: sets.some(function(x){ return x && x.dots }),
    title: o.title, extremes: o.extremes, zero: o.zero, xfull: o.xfull, deltas: o.deltas, fill: o.fill, notes: o.notes, yTitle: o.yTitle, xTitle: o.xTitle, tags: o.tags, focusX: o.focusX, xticks: o.xticks, xmap: o.xmap}));
  return wrap;
}
var curDN = (function(){ try { return new Intl.DisplayNames([I.lang], {type: 'currency'}) } catch(e){ return null } })();
var regDN = (function(){ try { return new Intl.DisplayNames([I.lang], {type: 'region'}) } catch(e){ return null } })();
function curName(c){ try { var n = curDN && curDN.of(c); return n && n !== c ? n : c } catch(e){ return c } }
function regName(c2, en){ if (I.lang === 'en' || !c2) return en || c2 || ''; try { var n = regDN && regDN.of(c2); return n && n !== c2 ? n.charAt(0).toLocaleUpperCase() + n.slice(1) : en || c2 } catch(e){ return en || c2 } }
function per(k){ return TX('pl_per')[['1d', '1w', '1m', '3m', 'ytd', '1y'].indexOf(k)] }
var PERS = ['1d', '1w', '1m', '3m', 'ytd', '1y'], HEAT = {'1d': 2, '1w': 4, '1m': 8, '3m': 12, 'ytd': 20, '1y': 30};
function perf(list){ return F.perf ? F.perf(list, {ttl: 300, timeout: 45}) : F.api('/api/perf?s=' + list.map(encodeURIComponent).join(','), {ttl: 300, timeout: 45}) }
function hist(sym, range){ return F.history(sym, range) }
function align(a, b, weekly){
  var key = function(t){ return weekly ? Math.floor((t / DAY + 3) / 7) : Math.floor(t / DAY) };
  var m = {}, seen = {}, out = {t: [], a: [], b: []};
  a.t.forEach(function(t, i){ if (a.c[i] != null) m[key(t)] = [t, a.c[i]] });
  b.t.forEach(function(t, i){ var k = key(t), x = m[k]; if (!x || b.c[i] == null || seen[k]) return; seen[k] = 1; out.t.push(x[0]); out.a.push(x[1]); out.b.push(b.c[i]) });
  return out;
}
function rets(c){ var r = []; for (var i = 1; i < c.length; i++) r.push(c[i] / c[i - 1] - 1); return r }
function mean(a){ var s = 0; a.forEach(function(x){ s += x }); return a.length ? s / a.length : null }
function sd(a){ var m = mean(a), s = 0; if (a.length < 2) return null; a.forEach(function(x){ s += (x - m) * (x - m) }); return Math.sqrt(s / (a.length - 1)) }
function regress(x, y){
  var n = x.length, mx = mean(x), my = mean(y), sxx = 0, sxy = 0, syy = 0;
  for (var i = 0; i < n; i++) { sxx += (x[i] - mx) * (x[i] - mx); sxy += (x[i] - mx) * (y[i] - my); syy += (y[i] - my) * (y[i] - my) }
  var b = sxx ? sxy / sxx : null, a = b == null ? null : my - b * mx, r = sxx && syy ? sxy / Math.sqrt(sxx * syy) : null, ss = 0;
  for (var j = 0; j < n && b != null; j++) { var e = y[j] - a - b * x[j]; ss += e * e }
  return {b: b, a: a, r: r, r2: r == null ? null : r * r, se: n > 2 && sxx ? Math.sqrt(ss / (n - 2) / sxx) : null, n: n};
}
function annOf(range, kind){ return range === '5y' ? 52 : kind === 'crypto' ? 365 : 252 }
function rangeOpts(){ var l = TX('pl_ranges'); return [['1y', l[0]], ['2y', l[1]], ['5y', l[2]]] }
function defBench(sym){ sym = F.upSym(sym); return /^MOEX:/.test(sym) || /^[А-Я]/.test(sym) ? 'IMOEX' : T.COINS.some(function(c){ return c[0] === sym }) ? 'BTC' : 'S&P' }
function nameOf(h, s){ return (I.ru && h.name_ru) || h.name || s }

/* ======================= CALC: OVME · YAS · FXCA · BETA ======================= */
function ncdf(x){
  var t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-x * x / 2);
  var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}
function npdf(x){ return 0.3989422804014327 * Math.exp(-x * x / 2) }
function bs(S, K, Tt, v, r, q, call){
  if (Tt <= 0 || v <= 0) {
    var itm = call ? S > K : S < K;
    return {p: Math.max(0, call ? S - K : K - S), d: itm ? (call ? 1 : -1) : 0, g: 0, v: 0, t: 0, r: 0, itm: itm ? 1 : 0};
  }
  var sq = Math.sqrt(Tt), d1 = (Math.log(S / K) + (r - q + v * v / 2) * Tt) / (v * sq), d2 = d1 - v * sq;
  var eq = Math.exp(-q * Tt), er = Math.exp(-r * Tt), n1 = npdf(d1);
  return {
    p: call ? S * eq * ncdf(d1) - K * er * ncdf(d2) : K * er * ncdf(-d2) - S * eq * ncdf(-d1),
    d: call ? eq * ncdf(d1) : -eq * ncdf(-d1),
    g: eq * n1 / (S * v * sq),
    v: S * eq * n1 * sq / 100,
    t: (-S * eq * n1 * v / (2 * sq) + (call ? -r * K * er * ncdf(d2) + q * S * eq * ncdf(d1) : r * K * er * ncdf(-d2) - q * S * eq * ncdf(-d1))) / 365,
    r: (call ? K * Tt * er * ncdf(d2) : -K * Tt * er * ncdf(-d2)) / 100,
    itm: call ? ncdf(d2) : ncdf(-d2)
  };
}
function impliedVol(px, S, K, Tt, r, q, call){
  if (!(px > 0) || Tt <= 0) return null;
  var lo = 1e-4, hi = 5;
  if (px <= bs(S, K, Tt, lo, r, q, call).p || px >= bs(S, K, Tt, hi, r, q, call).p) return null;
  for (var i = 0; i < 100; i++) { var m = (lo + hi) / 2; if (bs(S, K, Tt, m, r, q, call).p > px) hi = m; else lo = m }
  return (lo + hi) / 2;
}
function histVol(c, ann){
  var r = []; for (var i = 1; i < c.length; i++) if (c[i] > 0 && c[i - 1] > 0) r.push(Math.log(c[i] / c[i - 1]));
  var s = sd(r); return s == null ? null : s * Math.sqrt(ann);
}
function niceStrike(S){ var st = Math.pow(10, Math.floor(Math.log10(S)) - 1); return +(Math.round(S / st) * st).toFixed(6) }
function policyRate(sym){
  return F.page('rates.json', 600).then(function(d){
    if (/^MOEX:/.test(sym)) { var ru = (d.cb || []).filter(function(x){ return x.c === 'RU' })[0]; return ru ? ru.rate : null }
    var us = d.curves && d.curves.US, i = us ? us.t.indexOf('3M') : -1;
    return i >= 0 ? us.y[i] : null;
  }).catch(function(){ return null });
}

var ov = saved('pl_ovme', {s: '', S: '100', K: '100', d: '30', v: '25', r: '4', q: '0', m: '', ty: 'c'});
function drawOvme(box, st, seq){
  var fm = form(box, [
    {k: 's', label: TX('pl_under'), v: st.arg ? F.upSym(st.arg) : ov.s, t: 't', w: '90px'},
    {k: 'ty', label: TX('pl_type'), v: ov.ty, opts: [['c', TX('pl_call')], ['p', TX('pl_put')]]},
    {k: 'S', label: TX('pl_spot'), v: ov.S}, {k: 'K', label: TX('pl_strike'), v: ov.K},
    {k: 'd', label: TX('pl_days'), v: ov.d, w: '58px'}, {k: 'v', label: TX('pl_vol'), v: ov.v, w: '58px'},
    {k: 'r', label: TX('pl_rate'), v: ov.r, w: '58px'}, {k: 'q', label: TX('pl_divy'), v: ov.q, w: '58px'},
    {k: 'm', label: TX('pl_mkt_px'), v: ov.m, w: '70px'}
  ], go);
  var out = el('div'), hv = null; box.appendChild(out);
  function go(x, force){
    var sym = F.upSym(x.s);
    if (sym && (force || sym !== ov.s) && T.api()) {
      ov.s = sym; keep('pl_ovme', ov); wait(out);
      return Promise.all([hist(sym, '6m'), policyRate(sym)]).then(function(a){
        if (st.seq !== seq) return;
        var h = a[0], c = h.c.filter(function(z){ return z != null }), S = c[c.length - 1];
        fm.inputs.S.value = +S.toFixed(S >= 100 ? 2 : 4); fm.inputs.K.value = niceStrike(S);
        hv = histVol(c.slice(-31), h.kind === 'crypto' ? 365 : 252);
        if (hv != null && hv < 0.005) hv = null;
        if (hv) fm.inputs.v.value = (hv * 100).toFixed(1);
        if (a[1] != null) fm.inputs.r.value = (+a[1]).toFixed(2);
        calc(fm.vals());
      }).catch(function(e){ if (st.seq === seq) { F.errBox(out, e) } });
    }
    ov.s = sym; calc(x);
  }
  function calc(x){
    clear(out);
    var S = N(x.S), K = N(x.K), d = N(x.d), v = N(x.v), r = N(x.r), q = N(x.q) || 0, m = N(x.m), call = x.ty !== 'p';
    if (!(S > 0 && K > 0 && d >= 0 && v > 0 && v < 500) || r == null) return bad(out);
    Object.keys(x).forEach(function(k){ if (k !== 's') ov[k] = x[k] }); keep('pl_ovme', ov);
    var Tt = d / 365, g = bs(S, K, Tt, v / 100, r / 100, q / 100, call), o = bs(S, K, Tt, v / 100, r / 100, q / 100, !call);
    var intr = Math.max(0, call ? S - K : K - S), iv = m ? impliedVol(m, S, K, Tt, r / 100, q / 100, call) : null;
    F.kv(out, [
      [TX('pl_price') + ' · ' + TX(call ? 'pl_call' : 'pl_put'), px(g.p)], [TX(call ? 'pl_put' : 'pl_call'), px(o.p)],
      ['Delta', num(g.d, 4)], ['Gamma', num(g.g, 5)], ['Vega (1%)', num(g.v, 4)], ['Theta (1d)', num(g.t, 4), g.t < 0 ? 'down' : null], ['Rho (1%)', num(g.r, 4)],
      [TX('pl_intr'), px(intr)], [TX('pl_tv'), px(g.p - intr)], [TX('pl_be'), px(call ? K + g.p : K - g.p)], [TX('pl_pitm'), num(g.itm * 100, 1) + '%'],
      m ? [TX('pl_iv'), iv != null ? num(iv * 100, 2) + '%' : '—'] : null, hv ? [TX('pl_hv'), num(hv * 100, 1) + '%'] : null
    ]);
    var K0 = window.CH.theme(), A = window.CH.alpha, lo = Math.min(S, K) * 0.6, hi = Math.max(S, K) * 1.4, ex = [], now = [], mid = [], dl = [], gm = [];
    var half = Math.floor(d / 2), Th = (d - half) / 365, sig = v / 100 * Math.sqrt(Tt), be = call ? K + g.p : K - g.p;
    for (var i = 0; i <= 160; i++) {
      var X = lo + (hi - lo) * i / 160, b0 = bs(X, K, Tt, v / 100, r / 100, q / 100, call);
      ex.push([X, Math.max(0, call ? X - K : K - X) - g.p]);
      now.push([X, b0.p - g.p]); dl.push([X, b0.d]); gm.push([X, b0.g]);
      if (half > 0 && half < d) mid.push([X, bs(X, K, Th, v / 100, r / 100, q / 100, call).p - g.p]);
    }
    var xf = function(z){ return fmt(z, z >= 100 ? 0 : 2) }, pf = function(z){ return (z > 0 ? '+' : '') + fmt(z, Math.abs(z) >= 100 ? 0 : 2) };
    xyChart(out, [{pts: now, color: K0.blue, name: TX('pl_today'), w: 2.2}, mid.length ? {pts: mid, color: K0.violet, name: TX('ch_in_days', half), w: 1.6, dash: '2 3'} : null,
      {pts: ex, color: K0.warm, name: TX('pl_expiry'), dash: '6 4', w: 1.8}],
      {h: 300, title: TX('ch_pl'), xf: xf, yf: pf, zero: true, extremes: false, focusX: S,
        vl: [{x: S, color: A(K0.text, 0.55), label: TX('pl_spot') + ' ' + xf(S)}, {x: K, color: A(K0.muted, 0.6), label: TX('pl_strike') + ' ' + xf(K)}, be > lo && be < hi ? {x: be, color: K0.warm, label: TX('pl_be') + ' ' + xf(be)} : null],
        xbands: sig > 0 ? [{x0: S * Math.exp(-sig), x1: S * Math.exp(sig), color: A(K0.blue, 0.07), label: TX('ch_sigma')}] : null});
    var two = el('div', 'ch-grid'); out.appendChild(two);
    two.appendChild(window.CH.sized(240, {title: TX('ch_greeks'), series: [{name: 'Delta', x: dl.map(function(p){ return p[0] }), y: dl.map(function(p){ return p[1] }), color: K0.cyan, width: 2},
      {name: 'Gamma', x: gm.map(function(p){ return p[0] }), y: gm.map(function(p){ return p[1] }), color: K0.violet, axis: 'y2', width: 1.6}],
      xfmt: xf, yfmt: function(z){ return num(z, 2) }, y2fmt: function(z){ return num(z, Math.abs(z) < 0.01 ? 4 : 3) }, vl: [{x: S, color: A(K0.text, 0.5)}, {x: K, color: A(K0.muted, 0.5)}], extremes: false, deltas: false, fill: false, focusX: S}));
    var dd = [], vv = [], ii = [], stp = Math.max(1, Math.ceil(d / 120));
    for (var k = 0; k <= d; k += stp) { dd.push(k); vv.push(bs(S, K, (d - k) / 365, v / 100, r / 100, q / 100, call).p); ii.push(intr) }
    if (dd[dd.length - 1] !== d) { dd.push(d); vv.push(intr); ii.push(intr) }
    two.appendChild(window.CH.sized(240, {title: TX('ch_decay'), focusX: 0, series: [{name: TX('pl_price'), x: dd, y: vv, color: K0.blue, width: 2, fill: true, dots: false}, {name: TX('pl_intr'), x: dd, y: ii, color: K0.faint, dash: [4, 4], tag: false, dots: false}],
      xfmt: function(z){ return fmt(d - z, 0) }, xfull: function(z){ return TX('ch_days_left') + ': ' + fmt(d - z, 0) }, xTitle: TX('ch_days_left'), yfmt: function(z){ return fmt(z, z >= 100 ? 0 : 2) }, extremes: false}));
  }
  calc(fm.vals());
  if (st.arg) go(fm.vals(), true);
}

function addMonths(d, m){
  var y = d.getUTCFullYear(), mo = d.getUTCMonth() + m, x = new Date(Date.UTC(y, mo, 1));
  var last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(d.getUTCDate(), last)); return x;
}
function bond(settle, mat, c, f, y){
  var step = 12 / f, next = [], k = 0, d = mat;
  while (d > settle && k < 2000) { next.unshift(d); k++; d = addMonths(mat, -step * k) }
  if (!next.length) return null;
  var prev = d, E = (next[0] - prev) / 864e5, A = (settle - prev) / 864e5, w = (next[0] - settle) / 864e5 / E;
  var cpn = 100 * c / f, ai = cpn * A / E, dy = 1 + y / f, dirty = 0, dur = 0, conv = 0, rows = [];
  next.forEach(function(dt, i){
    var t = i + w, cf = cpn + (i === next.length - 1 ? 100 : 0), df = Math.pow(dy, -t), pv = cf * df;
    dirty += pv; dur += t * pv; conv += t * (t + 1) * pv; rows.push([dt, cf, df, pv]);
  });
  var mac = dur / dirty / f, mod = mac / dy;
  return {dirty: dirty, clean: dirty - ai, ai: ai, mac: mac, mod: mod, conv: conv / (dirty * dy * dy * f * f), dv01: mod * dirty / 1e4, rows: rows};
}
function bondYield(settle, mat, c, f, clean){
  var lo = -0.05, hi = 1, at = function(y){ var b = bond(settle, mat, c, f, y); return b ? b.clean : null };
  if (at(lo) == null || clean > at(lo) || clean < at(hi)) return null;
  for (var i = 0; i < 200; i++) { var m = (lo + hi) / 2; if (at(m) > clean) lo = m; else hi = m }
  return (lo + hi) / 2;
}
function isoDay(d){ return d.toISOString().slice(0, 10) }
var yas = saved('pl_yas', {cp: '4.25', mat: isoDay(addMonths(new Date(), 120)), f: '2', mode: 'y', px: '100', y: '4.25'});
function drawYas(box){
  var fm = form(box, [
    {k: 'cp', label: TX('pl_cpn'), v: yas.cp, w: '58px'}, {k: 'mat', label: TX('pl_mat'), v: yas.mat, t: 'd', w: '108px', ph: 'YYYY-MM-DD'},
    {k: 'f', label: TX('pl_freq'), v: yas.f, opts: [['1', '1'], ['2', '2'], ['4', '4'], ['12', '12']]},
    {k: 'mode', label: TX('pl_mode'), v: yas.mode, opts: [['y', TX('pl_m_y')], ['p', TX('pl_m_p')]]},
    {k: 'px', label: TX('pl_clean'), v: yas.px, w: '70px'}, {k: 'y', label: TX('pl_ytm'), v: yas.y, w: '58px'}
  ], calc);
  var out = el('div'); box.appendChild(out);
  function calc(x){
    clear(out);
    var c = N(x.cp), f = +x.f, mat = new Date(String(x.mat) + 'T00:00:00Z'), now = new Date(), settle = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (c == null || c < 0 || isNaN(mat) || mat <= settle || mat - settle > 100 * 366 * 864e5) return bad(out);
    var y = x.mode === 'y' ? bondYield(settle, mat, c / 100, f, N(x.px)) : (N(x.y) != null ? N(x.y) / 100 : null);
    if (y == null) return bad(out);
    var b = bond(settle, mat, c / 100, f, y);
    if (x.mode === 'y') fm.inputs.y.value = (y * 100).toFixed(4); else fm.inputs.px.value = b.clean.toFixed(4);
    Object.keys(x).forEach(function(k){ yas[k] = fm.inputs[k].value }); keep('pl_yas', yas);
    F.kv(out, [
      [TX('pl_clean'), num(b.clean, 4)], [TX('pl_ytm'), num(y * 100, 4) + '%'], [TX('pl_dirty'), num(b.dirty, 4)], [TX('pl_ai'), num(b.ai, 4)],
      [TX('pl_mac'), num(b.mac, 3)], [TX('pl_mod'), num(b.mod, 3)], [TX('pl_conv'), num(b.conv, 2)], ['DV01', num(b.dv01, 4)],
      [TX('pl_cy'), num(c / b.clean * 100, 3) + '%'], [TX('pl_ncf'), String(b.rows.length)]
    ]);
    var K0 = window.CH.theme(), y0 = y * 100, span = Math.max(1.5, Math.abs(y0) * 0.6), yy = [], pp = [], tl = [];
    for (var i = 0; i <= 90; i++) {
      var yi = Math.max(-1, y0 - span) + (y0 + span - Math.max(-1, y0 - span)) * i / 90, bb = bond(settle, mat, c / 100, f, yi / 100);
      if (!bb) continue; yy.push(yi); pp.push(bb.clean); tl.push(b.clean - b.mod * b.dirty * (yi - y0) / 100);
    }
    var two = el('div', 'ch-grid'); out.appendChild(two);
    two.appendChild(window.CH.sized(250, {title: TX('ch_py'), series: [{name: TX('pl_clean'), x: yy, y: pp, color: K0.blue, width: 2.2, fill: true}, {name: TX('ch_dur_line'), x: yy, y: tl, color: K0.faint, dash: [5, 4], tag: false}],
      xfmt: function(z){ return num(z, Math.abs(z) >= 10 ? 1 : 2) + '%' }, xfull: function(z){ return TX('pl_ytm') + ' ' + num(z, 2) + '%' }, yfmt: function(z){ return num(z, z >= 100 ? 1 : 2) },
      vl: [{x: y0, color: K0.warm, label: TX('ch_now') + ' ' + num(y0, 2) + '%'}], hl: [{y: b.clean, color: window.CH.alpha(K0.warm, 0.6), dash: [2, 3], tag: false, scale: false}], extremes: false, fill: false, focusX: y0}));
    var cum = 0, cumv = b.rows.map(function(r){ cum += r[3]; return cum }), last = b.rows.length - 1;
    two.appendChild(window.CH.sized(250, {title: TX('ch_cf'), cats: b.rows.map(function(r){ return F.dmShort(isoDay(r[0])) }),
      catFull: function(i){ return F.dmy(isoDay(b.rows[i][0])) },
      series: [{name: TX('ch_cpn'), type: 'bar', y: b.rows.map(function(r, i){ return i === last ? r[1] - 100 : r[1] }), color: window.CH.alpha(K0.blue, 0.55), lfmt: function(z){ return num(z, 2) }},
        {name: TX('ch_pv'), type: 'bar', y: b.rows.map(function(r, i){ return i === last ? r[3] * (r[1] - 100) / r[1] : r[3] }), color: K0.warm, lfmt: function(z){ return num(z, 2) }},
        {name: TX('ch_cum'), y: cumv, color: K0.cyan, axis: 'y2', width: 1.8, dots: false}],
      yfmt: function(z){ return num(z, 2) }, y2fmt: function(z){ return num(z, 0) }, barLabels: b.rows.length <= 10, zero2: true}));
    var tb = table(F.cols(TX('pl_cf_cols')));
    b.rows.forEach(function(r){
      var tr = el('tr'); tr.appendChild(td(F.dmy(isoDay(r[0])), 'l'));
      tr.appendChild(td(num(r[1], 4), 'num')); tr.appendChild(td(num(r[2], 6), 'num')); tr.appendChild(td(num(r[3], 4), 'num')); tb.body.appendChild(tr);
    });
    out.appendChild(tb.t);
  }
  calc(fm.vals());
}

var FXL = [['EUR', 'EURUSD=X', 1], ['GBP', 'GBPUSD=X', 1], ['AUD', 'AUDUSD=X', 1], ['NZD', 'NZDUSD=X', 1], ['JPY', 'JPY=X'], ['CHF', 'CHF=X'], ['CAD', 'CAD=X'],
  ['CNY', 'CNY=X'], ['HKD', 'HKD=X'], ['SGD', 'SGD=X'], ['KRW', 'KRW=X'], ['INR', 'INR=X'], ['IDR', 'IDR=X'], ['TWD', 'TWD=X'], ['SEK', 'SEK=X'], ['NOK', 'NOK=X'],
  ['PLN', 'PLN=X'], ['HUF', 'HUF=X'], ['TRY', 'TRY=X'], ['RUB', 'RUB=X'], ['KZT', 'KZT=X'], ['ZAR', 'ZAR=X'], ['BRL', 'BRL=X'], ['MXN', 'MXN=X'], ['AED', 'AED=X'], ['ILS', 'ILS=X']];
function fxData(){
  return perf(FXL.map(function(f){ return f[1] })).then(function(d){
    var by = {}; (d.rows || []).forEach(function(r){ by[r.s] = r });
    var out = [{c: 'USD', per: 1, r: {}}];
    FXL.forEach(function(f){
      var r = by[f[1]], rr = {};
      if (!r || !(r.px > 0)) return out.push({c: f[0], per: null, r: rr});
      Object.keys(r.r || {}).forEach(function(k){ var v = r.r[k]; if (v != null) rr[k] = f[2] ? v : 100 / (1 + v / 100) - 100 });
      out.push({c: f[0], per: f[2] ? 1 / r.px : r.px, r: rr});
    });
    return {rows: out, updated: d.updated};
  });
}
var fxca = saved('pl_fxca', {a: '1000', f: 'USD', t: 'EUR'});
function drawFxca(box, st, seq){
  var codes = ['USD'].concat(FXL.map(function(f){ return f[0] })), seen = 0;
  String(st.arg || '').toUpperCase().split(/[\s,/]+/).filter(Boolean).forEach(function(w){
    var n = N(w); if (n != null && n > 0) fxca.a = String(n); else if (codes.indexOf(w) >= 0) { if (seen++) fxca.t = w; else fxca.f = w }
  });
  if (!T.api()) return F.noApi(box, TX('m_fxca'));
  var opts = codes.map(function(c){ return [c, c + ' · ' + curName(c)] });
  var fm = form(box, [{k: 'a', label: TX('pl_amt'), v: fxca.a, w: '110px'}, {k: 'f', label: TX('pl_from'), v: fxca.f, opts: opts}, {k: 't', label: TX('pl_to'), v: fxca.t, opts: opts}], paint);
  var sw = el('button', 'btn', '⇄'); sw.type = 'button'; fm.f.insertBefore(sw, fm.inputs.t.parentNode);
  sw.onclick = function(){ var a = fm.inputs.f.value; fm.inputs.f.value = fm.inputs.t.value; fm.inputs.t.value = a; paint(fm.vals()) };
  fm.inputs.f.onchange = fm.inputs.t.onchange = function(){ paint(fm.vals()) };
  fm.inputs.a.oninput = function(){ paint(fm.vals()) };
  var out = wait(el('div')), data = null; box.appendChild(out);
  function paint(x){
    if (!data) return;
    clear(out);
    var by = {}; data.rows.forEach(function(r){ by[r.c] = r });
    var a = N(x.a), f = by[x.f], t = by[x.t];
    fxca = {a: x.a, f: x.f, t: x.t}; keep('pl_fxca', fxca);
    if (a == null || !f || !t || !f.per || !t.per) return bad(out);
    var rate = t.per / f.per, big = el('div', 'blk'), h = el('h4', null, fmt(a, 2) + ' ' + x.f + ' = ' + fmt(a * rate, rate * a >= 100 ? 2 : 4) + ' ' + x.t);
    h.style.fontSize = '18px'; h.style.color = 'var(--text)'; big.appendChild(h);
    big.appendChild(el('div', 'note', '1 ' + x.f + ' = ' + price(rate) + ' ' + x.t + ' · 1 ' + x.t + ' = ' + price(1 / rate) + ' ' + x.f));
    out.appendChild(big);
    var tb = table(F.cols(TX('pl_fxca_cols'), [0, 1]));
    data.rows.forEach(function(r){
      if (!r.per || r.c === x.f) return;
      var tr = el('tr', 'row'), v = a * r.per / f.per;
      tr.appendChild(td(r.c, 'l tkc')); tr.appendChild(td(curName(r.c), 'l')); tr.appendChild(td(fmt(v, v >= 100 ? 2 : 4), 'num')); tr.appendChild(td(price(r.per / f.per), 'num'));
      tr.style.cursor = 'pointer'; tr.onclick = function(){ fm.inputs.t.value = r.c; paint(fm.vals()) };
      tb.body.appendChild(tr);
    });
    out.appendChild(tb.t);
  }
  fxData().then(function(d){ if (st.seq !== seq) return; data = d; $('calc-sub').textContent = d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) : ''; paint(fm.vals()) })
    .catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
}

var beta = saved('pl_beta', {s: 'AAPL', b: '', r: '2y'});
function drawBeta(box, st, seq){
  if (st.arg) { var p = st.arg.split(/\s+/); beta.s = F.upSym(p[0]); beta.b = p[1] ? F.upSym(p[1]) : '' }
  if (!T.api()) return F.noApi(box, TX('m_beta'));
  var fm = form(box, [{k: 's', label: TX('pl_sym'), v: beta.s, t: 't'}, {k: 'b', label: TX('pl_bench'), v: beta.b || defBench(beta.s), t: 't'},
    {k: 'r', label: TX('pl_range'), v: beta.r, opts: rangeOpts()}], go);
  var out = el('div'); box.appendChild(out);
  function go(x){
    var s = F.upSym(x.s), b = F.upSym(x.b) || defBench(s), r = x.r;
    if (!s) return;
    beta = {s: s, b: x.b ? b : '', r: r}; keep('pl_beta', beta); wait(out);
    Promise.all([hist(s, r), hist(b, r)]).then(function(a){
      if (st.seq !== seq) return;
      clear(out);
      var al = align(a[0], a[1], r === '5y'), ra = rets(al.a), rb = rets(al.b);
      if (ra.length < 20) return bad(out, 'pl_few');
      var g = regress(rb, ra), ann = annOf(r, a[0].kind);
      $('calc-sub').textContent = nameOf(a[0], s) + ' / ' + nameOf(a[1], b);
      F.kv(out, [
        [TX('pl_beta'), num(g.b, 3)], [TX('pl_adjb'), num(g.b * 2 / 3 + 1 / 3, 3)], [TX('pl_alpha'), pct(g.a * ann * 100, 2), cls(g.a)], ['R²', num(g.r2, 3)],
        [TX('pl_corr'), num(g.r, 3)], [TX('pl_se'), num(g.se, 3)], [TX('pl_vola', s), num(sd(ra) * Math.sqrt(ann) * 100, 1) + '%'],
        [TX('pl_vola', b), num(sd(rb) * Math.sqrt(ann) * 100, 1) + '%'], [TX('pl_nobs'), String(g.n)]
      ]);
      var pts = rb.map(function(v, i){ return [v * 100, ra[i] * 100] }), xs = pts.map(function(p){ return p[0] });
      var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
      xyChart(out, [{pts: pts, color: '#6ea8ff', dots: true, name: s + ' × ' + b}, {pts: [[x0, (g.a + g.b * x0 / 100) * 100], [x1, (g.a + g.b * x1 / 100) * 100]], color: '#e0b23c', name: 'β ' + num(g.b, 2)}],
        {h: 260, xf: function(z){ return fmt(z, 1) + '%' }, yf: function(z){ return fmt(z, 1) + '%' }});
    }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  }
  go(fm.vals());
}

/* ======================= NRG: NRG · NGAS · IFMO · WIRA ======================= */
var NRG_STOCKS = ['crude', 'spr', 'gasoline', 'distillate', 'output', 'refinery'];
function eSer(d, k){ var s = d && d.series && d.series[k]; return s && s.p && s.p.length ? s : null }
function eVal(s, v){ return s.u === 'kb' ? v / 1000 : v }
function eFmt(s, v){ return v == null ? '—' : fmt(eVal(s, v), s.u === 'kbd' || s.u === 'bcf' ? 0 : s.u === 'pct' ? 1 : s.u === 'kb' ? 1 : 2) }
function eUnit(s){ return TX('pl_u_' + s.u) }
function eAgo(s, days){ var t0 = ts(s.p[0][0]) - days * DAY; for (var i = 0; i < s.p.length; i++) if (ts(s.p[i][0]) <= t0 + 3 * DAY) return s.p[i][1]; return null }
function eChg(s, v){ return v == null ? null : s.p[0][1] - v }
function eLine(box, s, name, color){
  var p = s.p.slice().reverse();
  F.drawLines(cv(box, 210), [{name: name, color: color || '#6ea8ff', t: p.map(function(x){ return ts(x[0]) }), v: p.map(function(x){ return eVal(s, x[1]) })}], {legend: true});
}
function energy(box, st, seq, then){
  wait(box);
  F.page('energy.json', 1800).then(function(d){
    if (st.seq !== seq) return;
    clear(box);
    if (!d || !d.series || !Object.keys(d.series).length) return box.appendChild(el('div', 'empty', TX('pl_nrg_wait')));
    $('nrg-sub').textContent = d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) + ' · EIA' : 'EIA';
    then(d);
  }).catch(function(){ if (st.seq === seq) { clear(box).appendChild(el('div', 'empty', TX('pl_nrg_wait'))) } });
}
function pricesStat(box, d){
  var w = eSer(d, 'wti'), b = eSer(d, 'brent'), h = eSer(d, 'henryhub');
  stat(box, [w && ['WTI', '$' + num(w.p[0][1], 2) + ' · ' + F.dmy(w.p[0][0])], b && ['Brent', '$' + num(b.p[0][1], 2)],
    w && b && w.p[0][0] === b.p[0][0] ? ['Brent−WTI', '$' + num(b.p[0][1] - w.p[0][1], 2)] : null, h && ['Henry Hub', '$' + num(h.p[0][1], 2) + ' · ' + F.dmy(h.p[0][0])]]);
}
var nrg = {k: store('pl_nrg_k') || 'crude'};
function drawNrg(box, st, seq){
  energy(box, st, seq, function(d){
    pricesStat(box, d);
    var tb = table(F.cols(TX('pl_nrg_cols'), [0]));
    NRG_STOCKS.forEach(function(k){
      var s = eSer(d, k); if (!s) return;
      var tr = el('tr', 'row' + (nrg.k === k ? ' me' : '')); tr.style.cursor = 'pointer';
      tr.appendChild(td(TX('pl_e_' + k), 'l')); tr.appendChild(td(eFmt(s, s.p[0][1]), 'num')); tr.appendChild(td(eUnit(s), 'l'));
      [7, 28, 364].forEach(function(n){ var c = eChg(s, eAgo(s, n)), v = c == null ? null : eVal(s, c); tr.appendChild(td(v == null ? '—' : (v > 0 ? '+' : '') + eFmt(s, c), 'num ' + cls(v))) });
      tr.appendChild(td(F.dmy(s.p[0][0]), 'num'));
      tr.onclick = function(){ nrg.k = k; store('pl_nrg_k', k); drawNrg(clear(box), st, seq) };
      tb.body.appendChild(tr);
    });
    box.appendChild(tb.t);
    var s = eSer(d, nrg.k) || eSer(d, 'crude');
    if (s) eLine(box, s, TX('pl_e_' + (eSer(d, nrg.k) ? nrg.k : 'crude')) + ', ' + eUnit(s));
    var w = eSer(d, 'wti'), b = eSer(d, 'brent');
    if (w || b) {
      var ser = [];
      [[w, 'WTI', '#e0b23c'], [b, 'Brent', '#6ea8ff']].forEach(function(x){ if (!x[0]) return; var p = x[0].p.slice().reverse(); ser.push({name: x[1], color: x[2], t: p.map(function(z){ return ts(z[0]) }), v: p.map(function(z){ return z[1] })}) });
      F.drawLines(cv(box, 200), ser, {legend: true});
    }
  });
}
function drawNgas(box, st, seq){
  energy(box, st, seq, function(d){
    var s = eSer(d, 'ngstor'), h = eSer(d, 'henryhub');
    if (!s) return box.appendChild(el('div', 'empty', TX('pl_nrg_wait')));
    var wk = s.p[1] ? s.p[0][1] - s.p[1][1] : null, y = eAgo(s, 364);
    stat(box, [[TX('pl_e_ngstor'), fmt(s.p[0][1], 0) + ' ' + eUnit(s) + ' · ' + F.dmy(s.p[0][0])], [TX('pl_inj'), wk == null ? '—' : (wk > 0 ? '+' : '') + fmt(wk, 0), cls(wk)],
      [TX('pl_yoy'), y ? pct((s.p[0][1] / y - 1) * 100, 1) : '—', y ? cls(s.p[0][1] - y) : null], h && ['Henry Hub', '$' + num(h.p[0][1], 2)]]);
    eLine(box, s, TX('pl_e_ngstor') + ', ' + eUnit(s), '#56c1d6');
    var p = s.p.slice(0, 53).reverse(), ch = [];
    for (var i = 1; i < p.length; i++) ch.push({label: I.dm(p[i][0]), full: F.dmy(p[i][0]), values: [p[i][1] - p[i - 1][1]], fmt: function(v){ return (v > 0 ? '+' : '') + fmt(v, 0) + ' ' + eUnit(s) }});
    if (ch.length) { var bl = el('div', 'blk'); bl.appendChild(el('h4', null, TX('pl_inj'))); bl.appendChild(F.svgBars(ch.slice(-26), ['v'], [function(v){ return v >= 0 ? '#2fbf71' : '#ef5350' }], 180)); box.appendChild(bl) }
    if (h) eLine(box, h, 'Henry Hub, $/MMBtu', '#e0b23c');
  });
}
var CB_ISO = {US: 'USA', XM: 'EURO', GB: 'GBR', JP: 'JPN', CN: 'CHN', CH: 'CHE', CA: 'CAN', AU: 'AUS', IN: 'IND', BR: 'BRA', TR: 'TUR', KR: 'KOR', MX: 'MEX', ZA: 'ZAF', RU: 'RUS'};
var ifmo = {sk: 'real', sd: -1};
function drawIfmo(box, st, seq){
  wait(box);
  Promise.all([F.page('rates.json', 600), F.page('macro.json', 3600)]).then(function(a){
    if (st.seq !== seq) return;
    var cb = a[0].cb || [], m = a[1], years = m.years || [], y = new Date().getUTCFullYear(), iy = years.indexOf(y), by = {};
    (m.rows || []).forEach(function(r){ by[r.c] = r });
    var inf = function(c, i){ var r = by[CB_ISO[c]], v = r && r.v && r.v.PCPIPCH; return v && i >= 0 && v[i] != null ? v[i] : null };
    var rows = cb.filter(function(x){ return x.rate != null }).map(function(x){ var i0 = inf(x.c, iy); return {x: x, rate: x.rate, inf: i0, real: i0 == null ? null : x.rate - i0, inf2: inf(x.c, iy + 1)} });
    $('nrg-sub').textContent = 'BIS · IMF WEO';
    function paint(){
      clear(box);
      var list = sortBy(rows, function(r){ return r[ifmo.sk] }, ifmo.sd);
      var head = TX('pl_ifmo_cols', y), keys = [null, 'rate', 'inf', 'real', 'inf2', null];
      var tb = sortTable(head.map(function(t, i){ return {t: t, k: keys[i], l: i === 0} }), rows, ifmo, 'real', paint);
      list.forEach(function(r){
        var tr = el('tr'); tr.appendChild(td((r.x.flag ? r.x.flag + '\u00a0' : '') + F.locName(r.x), 'l'));
        tr.appendChild(td(num(r.rate, 2) + '%', 'num')); tr.appendChild(td(r.inf == null ? '—' : num(r.inf, 1) + '%', 'num'));
        tr.appendChild(td(r.real == null ? '—' : (r.real > 0 ? '+' : '') + num(r.real, 2) + '%', 'num ' + cls(r.real)));
        tr.appendChild(td(r.inf2 == null ? '—' : num(r.inf2, 1) + '%', 'num'));
        tr.appendChild(td(F.sinceRate(r.x), 'num'));
        tb.body.appendChild(tr);
      });
      box.appendChild(tb.t);
      var withReal = list.filter(function(r){ return r.real != null });
      if (withReal.length) {
        var bl = el('div', 'blk'); bl.appendChild(el('h4', null, TX('pl_real')));
        bl.appendChild(F.svgBars(withReal.map(function(r){ return {label: r.x.c, full: (r.x.flag || '') + ' ' + F.locName(r.x), values: [r.real], fmt: function(v){ return (v > 0 ? '+' : '') + fmt(v, 2) + '%' }} }), ['v'], [function(v){ return v >= 0 ? '#2fbf71' : '#ef5350' }], 200, {yfmt: function(v){ return num(v, 0) + '%' }}));
        box.appendChild(bl);
      }
    }
    paint();
  }).catch(function(e){ if (st.seq === seq) F.errBox(box, e) });
}
var wira = {sk: 'tot', sd: -1, q: ''};
function drawWira(box, st, seq){
  wait(box);
  F.page('reserves.json', 3600).then(function(d){
    if (st.seq !== seq) return;
    var rows = (d.rows || []).map(function(r){ var o = Object.assign({}, r); o.name = regName(r.c2, r.n); o.gs = r.gold != null && r.tot ? r.gold / r.tot * 100 : null; return o });
    rows.forEach(function(r, i){ r.rank = i + 1 });
    clear(box);
    stat(box, [[TX('pl_world'), '$' + fmt(d.world / 1000, 2) + TX('pl_tn')], [TX('pl_countries'), String(rows.length)]]);
    var f = el('div', 'frm'), inp = el('input'); inp.placeholder = TX('pl_filter'); inp.value = wira.q; inp.style.width = '160px'; f.appendChild(inp); box.appendChild(f);
    var out = el('div'); box.appendChild(out);
    $('nrg-sub').textContent = d.source || '';
    var top = rows.slice(0, 15), bl = el('div', 'blk');
    bl.appendChild(F.svgBars(top.map(function(r){ return {label: r.c, full: r.name, values: [r.tot - (r.gold || 0), r.gold || 0], fmt: function(v, k){ return TX(k ? 'pl_gold' : 'pl_fxonly') + ' $' + fmt(v, 0) + TX('pl_bn') }} }), ['fx', 'gold'], ['#6ea8ff', '#e0b23c'], 200, {yfmt: function(v){ return Math.abs(v) >= 1000 ? '$' + fmt(v / 1000, v % 1000 ? 1 : 0) + TX('pl_tn') : '$' + fmt(v, 0) + TX('pl_bn') }, names: [TX('pl_fxonly'), TX('pl_gold')]}));
    box.insertBefore(bl, f);
    function paint(){
      clear(out);
      var q = wira.q.trim().toLowerCase(), list = sortBy(rows.filter(function(r){ return !q || r.name.toLowerCase().indexOf(q) >= 0 || r.n.toLowerCase().indexOf(q) >= 0 || r.c.toLowerCase() === q }), function(r){ return r[wira.sk] }, wira.sd);
      var head = TX('pl_wira_cols'), keys = ['rank', null, 'tot', 'gold', 'gs', 'mo', null];
      var tb = sortTable(head.map(function(t, i){ return {t: t, k: keys[i], l: i === 1} }), rows, wira, 'tot', paint);
      list.forEach(function(r){
        var tr = el('tr'); tr.appendChild(td(String(r.rank), 'num')); tr.appendChild(td(r.name, 'l'));
        tr.appendChild(td(fmt(r.tot, r.tot >= 10 ? 0 : 1), 'num')); tr.appendChild(td(r.gold == null ? '—' : fmt(r.gold, r.gold >= 10 ? 0 : 1), 'num'));
        tr.appendChild(td(r.gs == null ? '—' : num(r.gs, 1) + '%', 'num')); tr.appendChild(td(r.mo == null ? '—' : num(r.mo, 1), 'num')); tr.appendChild(td(r.y || '', 'num'));
        tb.body.appendChild(tr);
      });
      if (!list.length) out.appendChild(el('div', 'empty', TX('nothing'))); else out.appendChild(tb.t);
    }
    inp.oninput = function(){ wira.q = inp.value; paint() };
    paint();
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= GLOB: WF · GMM · WCR · WBG ======================= */
var FUT = [
  ['idx', 'ES=F', 'S&P 500 E-mini', 'S&P 500 E-mini', '标普500 E-mini', 'S&P 500 E-mini'],
  ['idx', 'NQ=F', 'Nasdaq-100 E-mini', 'Nasdaq-100 E-mini', '纳斯达克100 E-mini', 'ناسداك 100 E-mini'],
  ['idx', 'YM=F', 'Dow Jones E-mini', 'Dow Jones E-mini', '道琼斯 E-mini', 'داو جونز E-mini'],
  ['idx', 'RTY=F', 'Russell 2000 E-mini', 'Russell 2000 E-mini', '罗素2000 E-mini', 'راسل 2000 E-mini'],
  ['idx', 'NKD=F', 'Nikkei 225 (USD)', 'Nikkei 225 (USD)', '日经225（美元）', 'نيكاي 225 (بالدولار)'],
  ['rates', 'ZT=F', 'US 2Y Note', '2-летние UST', '美国2年期国债', 'سندات أمريكية لأجل سنتين'],
  ['rates', 'ZF=F', 'US 5Y Note', '5-летние UST', '美国5年期国债', 'سندات أمريكية لأجل 5 سنوات'],
  ['rates', 'ZN=F', 'US 10Y Note', '10-летние UST', '美国10年期国债', 'سندات أمريكية لأجل 10 سنوات'],
  ['rates', 'ZB=F', 'US 30Y Bond', '30-летние UST', '美国30年期国债', 'سندات أمريكية لأجل 30 سنة'],
  ['fx', '6E=F', 'Euro', 'Евро', '欧元', 'اليورو'],
  ['fx', '6J=F', 'Japanese yen', 'Японская иена', '日元', 'الين الياباني'],
  ['fx', '6B=F', 'British pound', 'Британский фунт', '英镑', 'الجنيه الإسترليني'],
  ['fx', '6C=F', 'Canadian dollar', 'Канадский доллар', '加元', 'الدولار الكندي'],
  ['fx', '6A=F', 'Australian dollar', 'Австралийский доллар', '澳元', 'الدولار الأسترالي'],
  ['fx', '6S=F', 'Swiss franc', 'Швейцарский франк', '瑞士法郎', 'الفرنك السويسري'],
  ['energy', 'CL=F', 'WTI crude', 'Нефть WTI', 'WTI原油', 'خام غرب تكساس'],
  ['energy', 'BZ=F', 'Brent crude', 'Нефть Brent', '布伦特原油', 'خام برنت'],
  ['energy', 'NG=F', 'Natural gas', 'Природный газ', '天然气', 'الغاز الطبيعي'],
  ['energy', 'RB=F', 'RBOB gasoline', 'Бензин RBOB', 'RBOB汽油', 'بنزين RBOB'],
  ['energy', 'HO=F', 'Heating oil', 'Печное топливо', '取暖油', 'زيت التدفئة'],
  ['metals', 'GC=F', 'Gold', 'Золото', '黄金', 'الذهب'],
  ['metals', 'SI=F', 'Silver', 'Серебро', '白银', 'الفضة'],
  ['metals', 'HG=F', 'Copper', 'Медь', '铜', 'النحاس'],
  ['metals', 'PL=F', 'Platinum', 'Платина', '铂金', 'البلاتين'],
  ['metals', 'PA=F', 'Palladium', 'Палладий', '钯金', 'البلاديوم'],
  ['ags', 'ZC=F', 'Corn', 'Кукуруза', '玉米', 'الذرة'],
  ['ags', 'ZW=F', 'Wheat', 'Пшеница', '小麦', 'القمح'],
  ['ags', 'ZS=F', 'Soybeans', 'Соя', '大豆', 'فول الصويا'],
  ['ags', 'KC=F', 'Coffee', 'Кофе', '咖啡', 'القهوة'],
  ['ags', 'SB=F', 'Sugar', 'Сахар', '糖', 'السكر'],
  ['ags', 'CC=F', 'Cocoa', 'Какао', '可可', 'الكاكاو'],
  ['ags', 'CT=F', 'Cotton', 'Хлопок', '棉花', 'القطن'],
  ['live', 'LE=F', 'Live cattle', 'Живой скот', '活牛', 'الماشية الحية'],
  ['live', 'HE=F', 'Lean hogs', 'Свиньи', '瘦肉猪', 'الخنازير'],
  ['crypto', 'BTC=F', 'Bitcoin (CME)', 'Биткоин (CME)', '比特币（CME）', 'بيتكوين (CME)']
];
var GROUPS = ['idx', 'rates', 'fx', 'energy', 'metals', 'ags', 'live', 'crypto'];
function grpName(g){ return TX('pl_grp')[g] }
function perfRow(tr, r){
  PERS.forEach(function(k){ var v = r && r.r ? r.r[k] : null; var c = td(v == null ? '—' : pct(v, k === '1d' ? 2 : 1), 'num'); c.style.background = F.heat(v, HEAT[k]); c.style.color = '#e6eaf0'; tr.appendChild(c) });
}
function perfHead(first){ return [{t: first, l: true}, {t: TX('pl_last')}].concat(PERS.map(function(k){ return {t: per(k)} })) }
function grpRow(tb, text, n){ var tr = el('tr'), c = td(text, 'l'); c.colSpan = n; c.style.color = 'var(--accent)'; c.style.fontWeight = '600'; c.style.paddingTop = '8px'; tr.appendChild(c); tb.body.appendChild(tr) }
var wf = {g: ''};
function drawWf(box, st, seq){
  if (!T.api()) return F.noApi(box, TX('m_wf'));
  var a = String(st.arg || '').toLowerCase(); if (a) wf.g = GROUPS.indexOf(a) >= 0 ? a : a === 'eq' || a === 'weif' ? 'idx' : '';
  var ch = chips(box, [['', TX('pl_all')]].concat(GROUPS.map(function(g){ return [g, grpName(g)] })), wf.g, function(g){ wf.g = g; st.arg = ''; drawWf(clear(box), st, seq) });
  var out = wait(el('div')); box.appendChild(out);
  perf(FUT.map(function(f){ return f[1] })).then(function(d){
    if (st.seq !== seq || !document.body.contains(out)) return;
    clear(out);
    var by = {}; (d.rows || []).forEach(function(r){ by[r.s] = r });
    $('glob-sub').textContent = d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) + ' · ' + TX('pl_delayed') : '';
    var tb = table(perfHead(TX('pl_contract')));
    GROUPS.forEach(function(g){
      if (wf.g && wf.g !== g) return;
      grpRow(tb, grpName(g), 2 + PERS.length);
      FUT.filter(function(f){ return f[0] === g }).forEach(function(f){
        var r = by[f[1]], tr = el('tr', 'row'); tr.style.cursor = 'pointer';
        var n = td(f[2 + LX], 'l'); n.appendChild(el('small', null, ' ' + f[1])); n.lastChild.style.color = 'var(--faint)'; tr.appendChild(n);
        tr.appendChild(td(r && r.px != null ? price(r.px) : '—', 'num')); perfRow(tr, r);
        tr.onclick = function(){ F.openHP(f[1]) };
        tb.body.appendChild(tr);
      });
    });
    out.appendChild(tb.t);
  }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  return ch;
}
var GMM = [['eq', ['S&P', 'Nasdaq', 'DJI', 'RTY', 'VIX', 'SX5E', 'DAX', 'UKX', 'CAC', 'NKY', 'HSI', 'SHCOMP', 'SENSEX', 'IMOEX']],
  ['fx', ['DXY', 'EUR/USD', 'USDJPY', 'GBPUSD', 'USDCNY', 'USDCHF', 'USD/RUB', 'CNY/RUB']],
  ['cmd', ['Brent', 'WTI', 'Газ', 'Золото', 'Серебро', 'Платина', 'Медь', 'Пшеница']]];
function drawGmm(box, st, seq){
  if (!T.api()) return F.noApi(box, TX('m_gmm'));
  wait(box);
  var ids = []; GMM.forEach(function(g){ ids = ids.concat(g[1]) });
  perf(ids).then(function(d){
    if (st.seq !== seq) return;
    clear(box);
    var by = {}; (d.rows || []).forEach(function(r){ by[r.s] = r });
    $('glob-sub').textContent = d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) : '';
    var tb = table(perfHead(''));
    GMM.forEach(function(g){
      grpRow(tb, TX('pl_g_' + g[0]), 2 + PERS.length);
      g[1].forEach(function(id){
        var r = by[id], tr = el('tr', 'row'); tr.style.cursor = 'pointer';
        tr.appendChild(td(I.mktName(id, r && (I.ru ? r.name_ru : r.name)), 'l')); tr.appendChild(td(r && r.px != null ? price(r.px) : '—', 'num')); perfRow(tr, r);
        tr.onclick = function(){ F.openHP(id) };
        tb.body.appendChild(tr);
      });
    });
    box.appendChild(tb.t);
  }).catch(function(e){ if (st.seq === seq) F.errBox(box, e) });
}
var wcr = {sk: '1d', sd: -1};
function drawWcr(box, st, seq){
  if (!T.api()) return F.noApi(box, TX('m_wcr'));
  wait(box);
  fxData().then(function(d){
    if (st.seq !== seq) return;
    $('glob-sub').textContent = d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) : '';
    var rows = d.rows.filter(function(r){ return r.c !== 'USD' });
    function paint(){
      clear(box);
      var head = [{t: TX('pl_cur'), l: true}, {t: TX('pl_per_usd'), k: 'per'}].concat(PERS.map(function(k){ return {t: per(k), k: k} }));
      var tb = sortTable(head, rows, wcr, '1d', paint);
      sortBy(rows, function(r){ return wcr.sk === 'per' ? r.per : r.r[wcr.sk] }, wcr.sd).forEach(function(r){
        var tr = el('tr', 'row'), n = td(r.c, 'l tkc'); n.appendChild(el('small', null, ' ' + curName(r.c))); n.lastChild.style.color = 'var(--muted)'; n.lastChild.style.fontWeight = '400';
        tr.appendChild(n); tr.appendChild(td(r.per ? price(r.per) : '—', 'num')); perfRow(tr, r); tb.body.appendChild(tr);
      });
      box.appendChild(tb.t);
    }
    paint();
  }).catch(function(e){ if (st.seq === seq) F.errBox(box, e) });
}
var wbg = {sk: 'raw', sd: -1};
var BM_C2 = {EUZ: 'EZ'};
function drawWbg(box, st, seq){
  wait(box);
  Promise.all([F.page('bigmac.json', 3600), F.page('reserves.json', 3600).catch(function(){ return null })]).then(function(a){
    if (st.seq !== seq) return;
    var d = a[0], c2 = {}; ((a[1] || {}).rows || []).forEach(function(r){ c2[r.c] = r.c2 });
    var us = (d.rows || []).filter(function(r){ return r.c === 'USA' })[0];
    var rows = (d.rows || []).map(function(r){ var o = Object.assign({}, r); o.name = regName(BM_C2[r.c] || c2[r.c], r.n); o.ppp = us && us.lp ? r.lp / us.lp : null; return o });
    $('glob-sub').textContent = TX('pl_edition', F.dmy(d.date)) + ' · The Economist';
    function paint(){
      clear(box);
      stat(box, [us && [TX('pl_usprice'), '$' + num(us.lp, 2)], [TX('pl_countries'), String(rows.length)]]);
      var list = sortBy(rows, function(r){ return r[wbg.sk] }, wbg.sd), head = TX('pl_wbg_cols'), keys = [null, 'lp', 'usd', 'ppp', 'ex', 'raw', 'adj', 'praw'];
      var bars = sortBy(rows.filter(function(r){ return r.raw != null && r.c !== 'USA' }), function(r){ return r.raw }, -1), pick = bars.slice(0, 10).concat(bars.slice(-10));
      var bl = el('div', 'blk');
      bl.appendChild(F.svgBars(pick.map(function(r){ return {label: r.c, full: r.name, values: [r.raw], fmt: function(v){ return pct(v, 1) }} }), ['v'], [function(v){ return v >= 0 ? '#2fbf71' : '#ef5350' }], 200, {yfmt: function(v){ return num(v, 0) + '%' }}));
      box.appendChild(bl);
      var tb = sortTable(head.map(function(t, i){ return {t: t, k: keys[i], l: i === 0} }), rows, wbg, 'raw', paint);
      list.forEach(function(r){
        var tr = el('tr', r.c === 'USA' ? 'me' : null); tr.appendChild(td(r.name, 'l'));
        tr.appendChild(td(num(r.lp, r.lp % 1 ? 2 : 0) + ' ' + (r.cur || ''), 'num')); tr.appendChild(td('$' + num(r.usd, 2), 'num')); tr.appendChild(td(num(r.ppp, r.ppp >= 100 ? 1 : 3), 'num'));
        tr.appendChild(td(num(r.ex, r.ex >= 100 ? 1 : 3), 'num'));
        [r.raw, r.adj, r.praw].forEach(function(v){ tr.appendChild(td(v == null ? '—' : pct(v, 1), 'num ' + cls(v))) });
        tb.body.appendChild(tr);
      });
      box.appendChild(tb.t);
    }
    paint();
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= LAB: EQBT · HS · GF · TK · LAST ======================= */
function smaArr(c, n){ return F.sma(c, n) }
function positions(c, x){
  var a = Math.max(1, Math.round(N(x.a) || 0)), b = Math.max(1, Math.round(N(x.b) || 0)), pos = [];
  if (x.st === 'sma2') { var f = smaArr(c, a), s = smaArr(c, b); c.forEach(function(v, i){ pos.push(f[i] != null && s[i] != null && f[i] > s[i] ? 1 : 0) }) }
  else if (x.st === 'ma') { var m = smaArr(c, a); c.forEach(function(v, i){ pos.push(m[i] != null && v > m[i] ? 1 : 0) }) }
  else { var r = F.rsi(c, a), lo = N(x.b) || 30, hold = 0; c.forEach(function(v, i){ if (r[i] != null) { if (!hold && r[i] < lo) hold = 1; else if (hold && r[i] > 100 - lo) hold = 0 } pos.push(hold) }) }
  return pos;
}
function backtest(t, c, pos, fee){
  var eq = [pos[0] ? 1 - fee : 1], bh = [1], trades = [], open = pos[0] ? 0 : null, dr = [], br = [];
  for (var i = 1; i < c.length; i++) {
    var r = c[i] / c[i - 1] - 1, e = eq[i - 1] * (1 + pos[i - 1] * r);
    if (pos[i] !== pos[i - 1]) { e *= 1 - fee; if (pos[i]) open = i; else if (open != null) { trades.push({a: open, b: i}); open = null } }
    eq.push(e); bh.push(bh[i - 1] * (1 + r)); dr.push(e / eq[i - 1] - 1); br.push(r);
  }
  if (open != null) trades.push({a: open, b: c.length - 1, open: 1});
  return {eq: eq, bh: bh, trades: trades, dr: dr, br: br, expo: pos.slice(0, -1).filter(Boolean).length / Math.max(1, pos.length - 1)};
}
function btStats(t, eq, dr, ann){
  var years = (t[t.length - 1] - t[0]) / (365.25 * DAY), end = eq[eq.length - 1] / eq[0], peak = eq[0], mdd = 0;
  eq.forEach(function(v){ if (v > peak) peak = v; mdd = Math.min(mdd, v / peak - 1) });
  var s = sd(dr);
  return {tot: (end - 1) * 100, cagr: years > 0.05 ? (Math.pow(end, 1 / years) - 1) * 100 : null, mdd: +(mdd * 100).toFixed(3) || 0, sharpe: s ? mean(dr) / s * Math.sqrt(ann) : null};
}
var eqbt = saved('pl_eqbt', {s: 'SPY', st: 'sma2', a: '50', b: '200', r: '5y', fee: '5'});
function drawEqbt(box, st, seq){
  if (st.arg) eqbt.s = F.upSym(st.arg.split(/\s+/)[0]);
  if (!T.api()) return F.noApi(box, TX('m_eqbt'));
  var fm = form(box, [{k: 's', label: TX('pl_sym'), v: eqbt.s, t: 't'},
    {k: 'st', label: TX('pl_strat'), v: eqbt.st, opts: [['sma2', TX('pl_s_sma2')], ['ma', TX('pl_s_ma')], ['rsi', TX('pl_s_rsi')]]},
    {k: 'a', label: 'N1', v: eqbt.a, w: '52px'}, {k: 'b', label: 'N2', v: eqbt.b, w: '52px'},
    {k: 'r', label: TX('pl_range'), v: eqbt.r, opts: rangeOpts()}, {k: 'fee', label: TX('pl_fee'), v: eqbt.fee, w: '52px'}], go);
  var labs = function(){ var s = fm.inputs.st.value, l = {sma2: ['SMA 1', 'SMA 2'], ma: ['SMA', '—'], rsi: ['RSI', TX('pl_buy_lt')]}[s];
    fm.inputs.a.parentNode.firstChild.textContent = l[0]; fm.inputs.b.parentNode.firstChild.textContent = l[1]; fm.inputs.b.disabled = s === 'ma' };
  fm.inputs.st.onchange = function(){ var s = fm.inputs.st.value; if (s === 'rsi') { fm.inputs.a.value = '14'; fm.inputs.b.value = '30' } else if (s === 'ma') fm.inputs.a.value = '200'; else { fm.inputs.a.value = '50'; fm.inputs.b.value = '200' } labs() };
  labs();
  var out = el('div'); box.appendChild(out);
  function go(x){
    var s = F.upSym(x.s); if (!s) return;
    eqbt = {s: s, st: x.st, a: x.a, b: x.b, r: x.r, fee: x.fee}; keep('pl_eqbt', eqbt); wait(out);
    hist(s, x.r).then(function(h){
      if (st.seq !== seq) return;
      clear(out);
      var t = [], c = []; h.c.forEach(function(v, i){ if (v != null) { t.push(h.t[i]); c.push(v) } });
      if (c.length < 30) return bad(out, 'pl_few');
      var bt = backtest(t, c, positions(c, x), Math.max(0, N(x.fee) || 0) / 1e4), ann = annOf(x.r, h.kind);
      var a = btStats(t, bt.eq, bt.dr, ann), b = btStats(t, bt.bh, bt.br, ann), closed = bt.trades.filter(function(z){ return !z.open });
      var wins = closed.filter(function(z){ return c[z.b] > c[z.a] }).length;
      $('lab-sub').textContent = nameOf(h, s);
      var tb = table(F.cols([''].concat([TX('pl_strat'), TX('pl_bh')]), [0]));
      [[TX('pl_tot'), pct(a.tot, 1), pct(b.tot, 1), a.tot, b.tot], [TX('pl_cagr'), pct(a.cagr, 1), pct(b.cagr, 1), a.cagr, b.cagr], [TX('pl_mdd'), pct(a.mdd, 1), pct(b.mdd, 1), a.mdd, b.mdd],
       [TX('pl_sharpe'), num(a.sharpe, 2), num(b.sharpe, 2)], [TX('pl_expo'), num(bt.expo * 100, 0) + '%', '100%'],
       [TX('pl_trades'), String(bt.trades.length), '1'], [TX('pl_win'), closed.length ? num(wins / closed.length * 100, 0) + '%' : '—', '—']].forEach(function(r){
        var tr = el('tr'); tr.appendChild(td(r[0], 'l')); tr.appendChild(td(r[1], 'num ' + (r[3] != null ? cls(r[3]) : ''))); tr.appendChild(td(r[2], 'num ' + (r[4] != null ? cls(r[4]) : ''))); tb.body.appendChild(tr);
      });
      out.appendChild(tb.t);
      F.drawLines(cv(out, 240), [{name: TX('pl_strat'), color: '#6ea8ff', t: t, v: bt.eq}, {name: TX('pl_bh'), color: '#8b95a7', t: t, v: bt.bh, width: 1.2}], {pct: true});
      if (bt.trades.length) {
        var tt = table(F.cols(TX('pl_tr_cols'), [0, 1]));
        bt.trades.slice(-60).reverse().forEach(function(z){
          var tr = el('tr'), r = (c[z.b] / c[z.a] - 1) * 100, day = function(i){ return F.dmy(new Date(t[i] * 1000).toISOString().slice(0, 10)) };
          tr.appendChild(td(day(z.a), 'l')); tr.appendChild(td(z.open ? TX('pl_open') : day(z.b), 'l'));
          tr.appendChild(td(price(c[z.a]), 'num')); tr.appendChild(td(price(c[z.b]), 'num')); tr.appendChild(td(pct(r, 2), 'num ' + cls(r))); tr.appendChild(td(String(z.b - z.a), 'num'));
          tt.body.appendChild(tr);
        });
        out.appendChild(tt.t);
      }
    }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  }
  go(fm.vals());
}
var hs = saved('pl_hs', {a: 'XOM', b: 'CVX', r: '1y', m: 'ratio'});
function drawHs(box, st, seq){
  if (st.arg) { var p = st.arg.split(/[\s/,]+/).filter(Boolean); if (p[0]) hs.a = F.upSym(p[0]); if (p[1]) hs.b = F.upSym(p[1]) }
  if (!T.api()) return F.noApi(box, TX('m_hs'));
  var fm = form(box, [{k: 'a', label: 'A', v: hs.a, t: 't'}, {k: 'b', label: 'B', v: hs.b, t: 't'},
    {k: 'm', label: TX('pl_mode'), v: hs.m, opts: [['ratio', TX('pl_m_ratio')], ['spread', TX('pl_m_spread')]]}, {k: 'r', label: TX('pl_range'), v: hs.r, opts: rangeOpts()}], go);
  var out = el('div'); box.appendChild(out);
  function go(x){
    var A = F.upSym(x.a), B = F.upSym(x.b); if (!A || !B) return;
    hs = {a: A, b: B, r: x.r, m: x.m}; keep('pl_hs', hs); wait(out);
    Promise.all([hist(A, x.r), hist(B, x.r)]).then(function(h){
      if (st.seq !== seq) return;
      clear(out);
      var al = align(h[0], h[1], x.r === '5y');
      if (al.t.length < 20) return bad(out, 'pl_few');
      var v = al.a.map(function(a, i){ return x.m === 'ratio' ? a / al.b[i] : a - al.b[i] }), m = mean(v), s = sd(v), last = v[v.length - 1];
      var z = s ? (last - m) / s : null, g = regress(rets(al.b), rets(al.a)), dg = x.m === 'ratio' ? 4 : 2;
      $('lab-sub').textContent = nameOf(h[0], A) + ' / ' + nameOf(h[1], B);
      F.kv(out, [[TX('pl_last'), num(last, dg)], [TX('pl_mean'), num(m, dg)], ['σ', num(s, dg)], [TX('pl_z'), num(z, 2), z > 2 ? 'up' : z < -2 ? 'down' : null],
        [TX('pl_min'), num(Math.min.apply(null, v), dg)], [TX('pl_max'), num(Math.max.apply(null, v), dg)], [TX('pl_corr'), num(g.r, 3)], [TX('pl_beta'), num(g.b, 3)]]);
      var flat = function(y, name, col, dash){ return {name: name, color: col, t: al.t, v: al.t.map(function(){ return y }), dash: dash, width: 1} };
      F.drawLines(cv(out, 250), [{name: x.m === 'ratio' ? A + '/' + B : A + '−' + B, color: '#6ea8ff', t: al.t, v: v}, flat(m, TX('pl_mean'), '#8b95a7', [4, 4]),
        flat(m + 2 * s, '+2σ', '#ef5350', [2, 4]), flat(m - 2 * s, '−2σ', '#2fbf71', [2, 4])], {legend: true});
      var b0a = al.a[0], b0b = al.b[0];
      F.drawLines(cv(out, 200), [{name: A, color: '#e0b23c', t: al.t, v: al.a.map(function(q){ return q / b0a * 100 })}, {name: B, color: '#a78bfa', t: al.t, v: al.b.map(function(q){ return q / b0b * 100 })}], {pct: true});
    }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  }
  go(fm.vals());
}
var GF_FIN = [['rev', 1], ['gp', 2], ['op', 3], ['ni', 4], ['eps', 5], ['ocf', 6], ['fcf', 7], ['cash', 8], ['debt', 9], ['gm', 'gp'], ['om', 'op'], ['nm', 'ni']];
var GF_FH = [['eps', 1], ['salesPerShare', 2], ['grossMargin', 3], ['operatingMargin', 4], ['netMargin', 5], ['roe', 6], ['totalDebtToEquity', 7]];
var gf = saved('pl_gf', {s: 'AAPL', m: 'rev', p: 'q'});
function drawGf(box, st, seq){
  if (st.arg) gf.s = F.upSym(st.arg.split(/\s+/)[0]);
  var fm = form(box, [{k: 's', label: TX('pl_sym'), v: gf.s, t: 't'}], function(x){ gf.s = F.upSym(x.s); keep('pl_gf', gf); load() }, TX('pl_show'));
  var out = el('div'), data = null; box.appendChild(out);
  function load(){
    var s = gf.s; if (!s) return; wait(out);
    var site = function(e){ return F.page('fin/' + s + '.json', 600).then(function(f){ return {fin: f, s: s} }).catch(function(){ throw e || new Error(TX('fa_none')) }) };
    (T.api() ? F.api('/api/company?s=' + encodeURIComponent(s) + '&parts=fa', {ttl: 600}).then(function(d){ return d.fin && d.fin.quarterly && d.fin.quarterly.length ? d : site().catch(function(){ return d }) }, site) : site())
      .then(function(d){ if (st.seq !== seq) return; data = d; $('lab-sub').textContent = (d.profile && d.profile.name ? d.profile.name + ' · ' : '') + s; paint() })
      .catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  }
  function paint(){
    clear(out);
    var fin = data.fin && data.fin.quarterly && data.fin.quarterly.length ? data.fin : null, fs = data.faSeries || {};
    var src = fin ? fin : fs, rows = ((gf.p === 'q' ? src.quarterly : src.annual) || []).slice(0, gf.p === 'q' ? 16 : 10).reverse();
    if (!rows.length) return out.appendChild(el('div', 'empty', TX('fa_none')));
    var names = TX(fin ? 'fa_cols' : 'fa_fh_cols'), mh = TX('fa_fh_cols');
    var list = (fin ? GF_FIN : GF_FH).map(function(m){ return [m[0], typeof m[1] === 'number' ? names[m[1]] : mh[{gm: 3, om: 4, nm: 5}[m[0]]]] });
    if (!list.some(function(m){ return m[0] === gf.m })) gf.m = list[0][0];
    var isPct = fin ? /^(gm|om|nm)$/.test(gf.m) : /Margin|roe/.test(gf.m), val = function(r){
      if (fin && /^(gm|om|nm)$/.test(gf.m)) { var base = r[{gm: 'gp', om: 'op', nm: 'ni'}[gf.m]]; return base != null && r.rev ? base / r.rev * 100 : null }
      var v = r[gf.m]; return v == null ? null : !fin && /Margin|roe/.test(gf.m) ? v * 100 : v;
    };
    var pt = el('div', 'ptabs'); [['q', TX('quarters')], ['a', TX('years')]].forEach(function(x){ var b = el('button', gf.p === x[0] ? 'on' : null, x[1]); b.onclick = function(){ gf.p = x[0]; keep('pl_gf', gf); paint() }; pt.appendChild(b) });
    pt.appendChild(el('span', 'sp')); out.appendChild(pt);
    chips(out, list, gf.m, function(k){ gf.m = k; keep('pl_gf', gf); paint() });
    var label = function(r){ return gf.p === 'q' ? F.dmShort(r.end) : String(r.end).slice(0, 4) };
    var f = function(v){ if (v == null) return '—'; if (isPct) return num(v, 1) + '%'; if (gf.m === 'eps' || gf.m === 'salesPerShare') return '$' + num(v, 2); if (gf.m === 'totalDebtToEquity') return num(v, 2); return F.money(v) };
    var all = (gf.p === 'q' ? src.quarterly : src.annual) || [];
    var ago = function(r, days, tol){ var t = Date.parse(r.end), best = null, bd = Infinity; all.forEach(function(x){ var dd = Math.abs((t - Date.parse(x.end)) / 864e5 - days); if (x !== r && dd <= tol && dd < bd) { bd = dd; best = x } }); return best };
    var gr = function(a, b){ return a == null || b == null || !b ? null : isPct ? a - b : (a / Math.abs(b) - (b < 0 ? -1 : 1)) * 100 };
    var yoyOf = function(r){ var p = ago(r, gf.p === 'q' ? 364 : 365, gf.p === 'q' ? 30 : 60); return p ? gr(val(r), val(p)) : null };
    var qoqOf = function(r){ var p = ago(r, 91, 25); return p ? gr(val(r), val(p)) : null };
    var mName = list.filter(function(m){ return m[0] === gf.m })[0][1], gfmt = function(g){ return g == null ? '—' : isPct ? (g > 0 ? '+' : '') + num(g, 1) + TX('pl_pp') : pct(g, 1) };
    var vals = rows.map(val), yoys = rows.map(yoyOf), any = yoys.filter(function(v){ return v != null }).length >= 2;
    var bl = el('div', 'blk'), K0 = window.CH.theme();
    bl.appendChild(window.CH.sized(240, {cats: rows.map(label), series: [
      {name: mName, type: 'bar', y: vals, color: K0.blue, colorFn: function(v){ return v >= 0 ? K0.blue : K0.down }, fmt: f, lfmt: function(v){ return isPct ? num(v, 1) + '%' : gf.m === 'eps' || gf.m === 'salesPerShare' ? num(v, 2) : window.CH.compact(v) }},
      any ? {name: TX('pl_yoy_c'), y: yoys, color: K0.warm, axis: 'y2', width: 1.8, fmt: gfmt, dots: true} : null],
      yfmt: isPct ? function(v){ return num(v, 0) + '%' } : gf.m === 'eps' || gf.m === 'salesPerShare' ? function(v){ return '$' + num(v, 2) } : function(v){ return window.CH.compact(v) },
      y2fmt: isPct ? function(v){ return (v > 0 ? '+' : '') + num(v, 1) } : function(v){ return (v > 0 ? '+' : '') + num(v, 0) + '%' }, zero2: true,
      catFull: function(i){ return gf.p === 'q' ? F.dmy(rows[i].end) : String(rows[i].end).slice(0, 4) }}));
    out.appendChild(bl);
    var tb = table(F.cols([names[0], mName, TX('pl_yoy_c')].concat(gf.p === 'q' ? [TX('pl_qoq')] : []), [0]));
    rows.slice().reverse().forEach(function(r){
      var v = val(r);
      var tr = el('tr'); tr.appendChild(td(gf.p === 'q' ? F.dmy(r.end) : String(r.end).slice(0, 4), 'l')); tr.appendChild(td(f(v), 'num'));
      [yoyOf(r)].concat(gf.p === 'q' ? [qoqOf(r)] : []).forEach(function(g){ tr.appendChild(td(gfmt(g), 'num ' + cls(g))) });
      tb.body.appendChild(tr);
    });
    out.appendChild(tb.t);
  }
  load();
}
var tk = {q: ''}, tkTimer = null;
function drawTk(box, st, seq){
  if (st.arg) tk.q = st.arg;
  var f = el('form', 'frm'), inp = el('input'); f.autocomplete = 'off'; inp.placeholder = TX('pl_tk_ph'); inp.value = tk.q; inp.style.width = '240px'; f.appendChild(inp); box.appendChild(f);
  var out = el('div'); box.appendChild(out);
  function run(){
    var q = tk.q.trim(); clear(out); if (!q) return;
    wait(out); var my = ++tk.n;
    var local = window.MKTS ? window.MKTS.search(q).catch(function(){ return [] }) : Promise.resolve([]);
    var remote = T.api() ? F.api('/api/search?q=' + encodeURIComponent(q), {ttl: 3600}).then(function(d){ return d.rows || [] }) : Promise.resolve([]);
    Promise.all([local, remote.catch(function(e){ return {err: e} })]).then(function(a){
      if (st.seq !== seq || my !== tk.n) return;
      clear(out);
      if (a[1] && a[1].err && !a[0].length) return F.errBox(out, a[1].err);
      var seen = {}, rows = [], key = function(r){ return String(r.s).toUpperCase().replace(/-USD$/, '').replace(/^(NASDAQ|NYSE|AMEX):/, '') }, uq = q.toUpperCase();
      var all = a[0].concat(a[1].err ? [] : a[1]);
      all.filter(function(r){ return key(r) === uq }).concat(all).forEach(function(r){ var k = key(r); if (!seen[k]) { seen[k] = 1; rows.push(r) } });
      rows = rows.slice(0, 40);
      if (!rows.length) return out.appendChild(el('div', 'empty', TX('nothing')));
      var tb = table(F.cols(TX('pl_tk_cols').concat(['']), [0, 1, 2]));
      rows.forEach(function(r){
        var tr = el('tr', 'row'); tr.appendChild(td(r.t || r.s, 'l tkc')); tr.appendChild(td((I.ru && r.n_ru) || r.n || '', 'l'));
        tr.appendChild(td(r.type === 'market' ? TX('pl_t_market') : r.type === 'crypto' ? TX('pl_t_crypto') : r.type || '', 'l'));
        var act = el('td', 'acts');
        [['GP', function(){ T.runSymbol(r.s) }], ['DES', function(){ F.openDes(r.s, 'DES') }], ['HP', function(){ F.openHP(r.s) }]].forEach(function(x){
          var b = el('button', null, x[0]); b.onclick = function(e){ e.stopPropagation(); x[1]() }; act.appendChild(b) });
        tr.appendChild(act); tr.style.cursor = 'pointer'; tr.onclick = function(){ T.runSymbol(r.s) };
        tb.body.appendChild(tr);
      });
      out.appendChild(tb.t);
    }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  }
  tk.n = tk.n || 0;
  inp.oninput = function(){ tk.q = inp.value; clearTimeout(tkTimer); tkTimer = setTimeout(run, 350) };
  f.onsubmit = function(e){ e.preventDefault(); tk.q = inp.value; clearTimeout(tkTimer); run() };
  run();
  setTimeout(function(){ if (!T.isMobile()) inp.focus() }, 0);
}
var LAST_KEY = 'pl_last';
function lastList(){ try { var a = JSON.parse(store(LAST_KEY) || '[]'); return Array.isArray(a) ? a : [] } catch(e){ return [] } }
function remember(cmd){
  cmd = String(cmd || '').trim().replace(/\s*<?go>?$/i, ''); if (!cmd || /^LAST$/i.test(cmd)) return;
  var a = lastList().filter(function(x){ return x.c.toUpperCase() !== cmd.toUpperCase() });
  a.unshift({c: cmd, t: Date.now()}); store(LAST_KEY, JSON.stringify(a.slice(0, 50)));
}
function drawLast(box){
  var a = lastList();
  if (!a.length) return box.appendChild(el('div', 'empty', TX('pl_last_none')));
  var f = el('div', 'frm'), b = el('button', 'btn', TX('pl_clear')); b.type = 'button'; b.onclick = function(){ store(LAST_KEY, null); drawLast(clear(box)) }; f.appendChild(b); box.appendChild(f);
  var tb = table(F.cols(TX('pl_last_cols'), [1]));
  a.forEach(function(x){
    var tr = el('tr', 'row'), d = new Date(x.t); tr.style.cursor = 'pointer';
    tr.appendChild(td(F.dmy(new Date(x.t - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10)) + ' ' + d.toTimeString().slice(0, 5), 'num'));
    tr.appendChild(td(x.c, 'l tkc')); tr.onclick = function(){ T.runCommand(x.c) }; tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
(function(){
  var form = $('cmdf'), inp = $('cmd'), pos = -1;
  if (!form || !inp) return;
  document.addEventListener('submit', function(e){ if (e.target === form) { remember(inp.value); pos = -1 } }, true);
  inp.addEventListener('keydown', function(e){
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    var a = lastList(); if (!a.length) return;
    e.preventDefault();
    pos = e.key === 'ArrowUp' ? Math.min(a.length - 1, pos + 1) : Math.max(-1, pos - 1);
    inp.value = pos < 0 ? '' : a[pos].c;
    try { inp.setSelectionRange(inp.value.length, inp.value.length) } catch(x){}
  });
})();

/* ======================= GRAB ======================= */
function toast(text, err){
  var t = $('pl-toast'); if (!t) { t = el('div'); t.id = 'pl-toast'; t.className = 'pl-toast'; document.body.appendChild(t) }
  t.textContent = text; t.classList.toggle('bad', !!err); t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(function(){ t.classList.remove('on') }, 3500);
}
var SHOT = {
  inter: function(a, b){ var x = Math.max(a.l, b.l), y = Math.max(a.t, b.t), r = Math.min(a.r, b.r), d = Math.min(a.b, b.b); return {l: x, t: y, r: Math.max(x, r), b: Math.max(y, d)} },
  empty: function(c){ return c.r - c.l < 0.5 || c.b - c.t < 0.5 },
  px: function(v){ return parseFloat(v) || 0 },
  clean: function(src){
    try { var t = document.createElement('canvas'); t.width = t.height = 1; var g = t.getContext('2d'); g.drawImage(src, 0, 0, 1, 1); g.getImageData(0, 0, 1, 1); return true } catch(e){ return false }
  },
  svgImage: function(svg){
    var copy = svg.cloneNode(true), a = [svg].concat([].slice.call(svg.querySelectorAll('*'))), b = [copy].concat([].slice.call(copy.querySelectorAll('*')));
    a.forEach(function(e, i){
      var cs = getComputedStyle(e);
      ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-size', 'font-family', 'font-weight'].forEach(function(k){ var v = cs.getPropertyValue(k); if (v) b[i].setAttribute(k, v) });
    });
    var r = svg.getBoundingClientRect();
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', r.width); copy.setAttribute('height', r.height);
    var img = new Image();
    return new Promise(function(res){
      var done = function(ok){ res(ok ? img : null) };
      img.onload = function(){ done(SHOT.clean(img)) }; img.onerror = function(){ done(false) }; setTimeout(function(){ done(false) }, 3000);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
    });
  }
};
function shot(){
  var W = window.innerWidth, H = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  var cv = document.createElement('canvas'); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  var g = cv.getContext('2d'); if (!g) return Promise.reject(new Error('canvas'));
  var view = {l: 0, t: 0, r: W, b: H}, svgs = new Map(), later = [], range = document.createRange(), seq = 0, ell = null;
  var vis = function(cs){ return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity !== 0 };
  [].slice.call(document.querySelectorAll('svg')).forEach(function(e){
    var r = e.getBoundingClientRect(); if (r.width && r.height && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W && !e.closest('svg svg')) svgs.set(e, null);
  });
  var loads = [], frames = new Map(); svgs.forEach(function(_, e){ loads.push(SHOT.svgImage(e).then(function(img){ svgs.set(e, img) })) });
  [].slice.call(document.querySelectorAll('#tvc iframe')).forEach(function(f){
    var r = f.getBoundingClientRect(); if (!r.width || !r.height || !T.chartPicture || r.bottom < 0 || r.top > H) return;
    loads.push(T.chartPicture(r.width, r.height).then(function(c){ if (c) frames.set(f, c) }, function(){}));
  });

  function clipTo(c){ g.beginPath(); g.rect(c.l, c.t, c.r - c.l, c.b - c.t); g.clip() }
  function box(r, cs){
    var bg = cs.backgroundColor, rad = SHOT.px(cs.borderTopLeftRadius);
    if (bg && !/rgba\(.*,\s*0\)$|transparent/.test(bg)) {
      g.fillStyle = bg; g.beginPath();
      if (rad && g.roundRect) g.roundRect(r.left, r.top, r.width, r.height, Math.min(rad, r.width / 2, r.height / 2)); else g.rect(r.left, r.top, r.width, r.height);
      g.fill();
    }
    var bw = SHOT.px(cs.borderTopWidth), bc = cs.borderTopColor;
    if (rad && g.roundRect && bw && cs.borderTopStyle !== 'none' && ['Right', 'Bottom', 'Left'].every(function(k){ return SHOT.px(cs['border' + k + 'Width']) === bw && cs['border' + k + 'Color'] === bc && cs['border' + k + 'Style'] !== 'none' })) {
      if (/rgba\(.*,\s*0\)$|transparent/.test(bc)) return;
      g.strokeStyle = bc; g.lineWidth = bw; g.beginPath();
      g.roundRect(r.left + bw / 2, r.top + bw / 2, r.width - bw, r.height - bw, Math.max(0, Math.min(rad, r.width / 2, r.height / 2) - bw / 2)); g.stroke();
      return;
    }
    [['Top', r.left, r.top, r.width, 0], ['Bottom', r.left, r.bottom, r.width, 0], ['Left', r.left, r.top, 0, r.height], ['Right', r.right, r.top, 0, r.height]].forEach(function(s){
      var w = SHOT.px(cs['border' + s[0] + 'Width']), st = cs['border' + s[0] + 'Style'], col = cs['border' + s[0] + 'Color'];
      if (!w || st === 'none' || st === 'hidden' || /rgba\(.*,\s*0\)$|transparent/.test(col)) return;
      g.fillStyle = col;
      if (s[0] === 'Top') g.fillRect(s[1], s[2], s[3], w); else if (s[0] === 'Bottom') g.fillRect(s[1], s[2] - w, s[3], w);
      else if (s[0] === 'Left') g.fillRect(s[1], s[2], w, s[4]); else g.fillRect(s[1] - w, s[2], w, s[4]);
    });
  }
  function font(cs){ return cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily }
  function caseOf(t, cs){ return cs.textTransform === 'uppercase' ? t.toUpperCase() : cs.textTransform === 'lowercase' ? t.toLowerCase() : t }
  function line(t, x, y, h, cs, rtl){ g.textAlign = rtl ? 'right' : 'left'; g.fillText(t, x, y + h / 2) }
  function text(node, cs, clip){
    var raw = node.nodeValue; if (!raw || !raw.trim()) return;
    var pre = /^pre/.test(cs.whiteSpace);
    range.selectNodeContents(node); var rects = range.getClientRects(); if (!rects.length) return;
    if (rects[0].top > clip.b || rects[rects.length - 1].bottom < clip.t) return;
    g.save(); clipTo(clip); g.font = font(cs); g.fillStyle = cs.color; g.textBaseline = 'middle';
    if ('letterSpacing' in g) g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    var rtl = cs.direction === 'rtl'; try { g.direction = cs.direction } catch(e){}
    if (rects.length === 1) {
      var r0 = rects[0], t0 = caseOf(pre ? raw : raw.replace(/\s+/g, ' ').trim(), cs);
      if (ell) {
        var mix = ell.rtl !== rtl || /[\u0590-\u08ff]/.test(t0) !== rtl, over = ell.rtl ? r0.left < ell.edge : r0.right > ell.edge, end;
        var join = function(x){ ell.x = ell.x == null ? x : ell.rtl ? Math.min(ell.x, x) : Math.max(ell.x, x) };
        if (over) {
          var room = ell.rtl ? r0.right - ell.edge : ell.edge - r0.left;
          if (room <= 0 || mix && room < r0.width / 2) { g.restore(); return }
          if (mix) { g.beginPath(); g.rect(ell.rtl ? ell.edge : clip.l, clip.t, ell.rtl ? clip.r - ell.edge : ell.edge - clip.l, clip.b - clip.t); g.clip(); join(ell.edge) }
          else {
            while (t0 && g.measureText(t0).width > room) t0 = t0.slice(0, -1);
            t0 = t0.replace(/\s+$/, ''); join(rtl ? r0.right - g.measureText(t0).width : r0.left + g.measureText(t0).width);
          }
        } else join(ell.rtl ? r0.left : r0.right);
      }
      line(t0, rtl ? r0.right : r0.left, r0.top, r0.height, cs, rtl);
    } else {
      var rows = [], m, rx = /\S+\s*/g;
      while ((m = rx.exec(raw))) {
        range.setStart(node, m.index); range.setEnd(node, m.index + m[0].replace(/\s+$/, '').length);
        var rr = range.getClientRects()[0]; if (!rr) continue;
        var last = rows[rows.length - 1];
        if (last && Math.abs(last.top - rr.top) < 2) { last.words.push(m[0].trim()); last.left = Math.min(last.left, rr.left); last.right = Math.max(last.right, rr.right) }
        else rows.push({top: rr.top, h: rr.height, left: rr.left, right: rr.right, words: [m[0].trim()]});
      }
      rows.forEach(function(w){ line(caseOf(w.words.join(' '), cs), rtl ? w.right : w.left, w.top, w.h, cs, rtl) });
      if (ell && rows.length) { var lr = rows[rows.length - 1], e2 = rtl ? Math.max(lr.left, ell.edge) : Math.min(lr.right, ell.edge); ell.x = ell.x == null ? e2 : rtl ? Math.min(ell.x, e2) : Math.max(ell.x, e2) }
    }
    g.restore();
  }
  function control(e, r, cs, clip){
    var v = e.tagName === 'SELECT' ? (e.options[e.selectedIndex] || {}).text || '' : e.type === 'checkbox' || e.type === 'radio' || e.type === 'range' ? '' : e.value;
    var faint = !v && e.placeholder, ts = cs; if (faint) { v = e.placeholder; try { ts = getComputedStyle(e, '::placeholder') } catch(x){} } if (!v) return;
    g.save(); clipTo(SHOT.inter(clip, {l: r.left, t: r.top, r: r.right, b: r.bottom})); g.font = font(ts); g.fillStyle = ts.color || cs.color;
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(caseOf(String(v), ts), r.left + SHOT.px(cs.paddingLeft) + SHOT.px(cs.borderLeftWidth), r.top + r.height / 2);
    g.restore();
  }
  function paint(e, clip, alpha, root){
    if (e.id === 'pl-toast') return;
    var cs = getComputedStyle(e); if (!vis(cs)) return;
    var pos = cs.position, z = cs.zIndex === 'auto' ? 0 : +cs.zIndex || 0;
    if (!root && (pos === 'fixed' || pos !== 'static' && cs.zIndex !== 'auto')) { later.push({e: e, clip: pos === 'fixed' ? view : clip, alpha: alpha, z: z, n: seq++}); return }
    var r = e.getBoundingClientRect(), a = alpha * (+cs.opacity || 1);
    var me = {l: r.left, t: r.top, r: r.right, b: r.bottom}, here = SHOT.inter(clip, me);
    g.save(); g.globalAlpha = a;
    if (!SHOT.empty(here)) {
      g.save(); clipTo(clip);
      var bf = /blur\(([\d.]+)px\)/.exec(cs.backdropFilter || cs.webkitBackdropFilter || '');
      if (bf && 'filter' in g) {
        var cp = document.createElement('canvas'); cp.width = cv.width; cp.height = cv.height; cp.getContext('2d').drawImage(cv, 0, 0);
        g.save(); clipTo(here); g.filter = 'blur(' + bf[1] + 'px)'; g.drawImage(cp, 0, 0, W, H); g.restore();
      }
      box(r, cs); g.restore();
      var tag = e.tagName, pb = getComputedStyle(e, '::before');
      if (pb && /^(""|'')$/.test(pb.content) && /flex/.test(cs.display) && SHOT.px(pb.width) && SHOT.px(pb.height)) {
        var bw2 = SHOT.px(pb.width), bh2 = SHOT.px(pb.height), bx = r.left + SHOT.px(cs.paddingLeft) + SHOT.px(cs.borderLeftWidth);
        box({left: bx, top: r.top + (r.height - bh2) / 2, width: bw2, height: bh2, right: bx + bw2, bottom: r.top + (r.height + bh2) / 2}, pb);
      }
      if (tag === 'CANVAS' || tag === 'IMG' || tag === 'VIDEO') {
        g.save(); clipTo(here);
        if ((tag !== 'IMG' || e.complete && e.naturalWidth) && SHOT.clean(e)) { try { g.drawImage(e, r.left, r.top, r.width, r.height) } catch(x){} }
        g.restore();
      } else if (tag === 'IFRAME' && frames.has(e)) {
        g.save(); clipTo(here); g.fillStyle = getComputedStyle(document.body).backgroundColor; g.fillRect(r.left, r.top, r.width, r.height); g.drawImage(frames.get(e), r.left, r.top, r.width, r.height); g.restore();
      } else if (tag === 'IFRAME') {
        g.save(); clipTo(here); g.fillStyle = getComputedStyle(document.body).backgroundColor; g.fillRect(r.left, r.top, r.width, r.height);
        g.font = '500 13px ' + getComputedStyle(document.body).fontFamily; g.fillStyle = 'rgba(139,149,167,.7)'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('TradingView', r.left + r.width / 2, r.top + r.height / 2); g.restore();
      } else if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') control(e, r, cs, clip);
      else if (svgs.has(e)) { var im = svgs.get(e); if (im) { g.save(); clipTo(here); g.drawImage(im, r.left, r.top, r.width, r.height); g.restore() } }
    }
    if (svgs.has(e) || /^(CANVAS|IMG|VIDEO|IFRAME|INPUT|TEXTAREA|SELECT|SCRIPT|STYLE|TEMPLATE|svg)$/.test(e.tagName)) { g.restore(); return }
    var inner = cs.overflowX !== 'visible' || cs.overflowY !== 'visible' ? here : clip, dots = null;
    if (cs.textOverflow === 'ellipsis' && cs.overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1 && !SHOT.empty(here)) {
      g.font = font(cs); var dw = g.measureText('…').width, rtl2 = cs.direction === 'rtl';
      var edge = rtl2 ? r.left + SHOT.px(cs.paddingLeft) + SHOT.px(cs.borderLeftWidth) + dw : r.right - SHOT.px(cs.paddingRight) - SHOT.px(cs.borderRightWidth) - dw;
      dots = {edge: edge, dw: dw, rtl: rtl2, x: null, y: r.top, h: r.height, up: ell}; ell = dots;
    }
    if (!(SHOT.empty(inner) && inner === here)) [].forEach.call(e.childNodes, function(c){
      if (c.nodeType === 1) paint(c, inner, a, false);
      else if (c.nodeType === 3) text(c, cs, inner);
    });
    if (dots) {
      ell = dots.up;
      var dx = dots.x == null ? dots.edge : dots.rtl ? Math.max(dots.x, dots.edge) : Math.min(dots.x, dots.edge);
      g.save(); clipTo(here); g.font = font(cs); g.fillStyle = cs.color; g.textBaseline = 'middle'; g.textAlign = dots.rtl ? 'right' : 'left'; g.fillText('…', dx, dots.y + dots.h / 2); g.restore();
    }
    g.restore();
  }
  return Promise.all(loads).then(function(){
    g.scale(dpr, dpr);
    g.fillStyle = getComputedStyle(document.body).backgroundColor || '#000'; g.fillRect(0, 0, W, H);
    paint(document.body, view, 1, true);
    while (later.length) {
      later.sort(function(x, y){ return x.z - y.z || x.n - y.n });
      var d = later.shift(); paint(d.e, d.clip, d.alpha, true);
    }
    return new Promise(function(res, rej){ try { cv.toBlob(function(b){ b ? res(b) : rej(new Error('PNG')) }, 'image/png') } catch(e){ rej(e) } });
  });
}
function grab(){
  if (!document.createElement('canvas').getContext) return toast(TX('pl_grab_no'), true);
  shot().then(function(b){
    var n = new Date(), p = function(x){ return (x < 10 ? '0' : '') + x };
    var name = 'terminal-' + n.getFullYear() + p(n.getMonth() + 1) + p(n.getDate()) + '-' + p(n.getHours()) + p(n.getMinutes()) + p(n.getSeconds()) + '.png';
    var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove() }, 2000);
    toast(TX('pl_grab_ok') + ' ' + name);
  }).catch(function(e){ toast(TX('load_fail') + (e && e.message || e), true) });
}

/* ======================= panels and commands ======================= */
var PCALC = Panel('p-calc', 'calc', {OVME: drawOvme, YAS: drawYas, FXCA: drawFxca, BETA: drawBeta});
var PNRG = Panel('p-nrg', 'nrg', {NRG: drawNrg, NGAS: drawNgas, IFMO: drawIfmo, WIRA: drawWira, GRDM: function(box, st, seq){ return window.ALT ? window.ALT.drawGrdm(box, st, seq) : box.appendChild(el('div', 'empty', TX('pl_data_wait'))) }});
var PGLOB = Panel('p-glob', 'glob', {WF: drawWf, GMM: drawGmm, WCR: drawWcr, WBG: drawWbg});
var PLAB = Panel('p-lab', 'lab', {EQBT: drawEqbt, HS: drawHs, GF: drawGf, TK: drawTk, LAST: drawLast});
[[PCALC, ['OVME', 'YAS', 'FXCA', 'BETA']], [PNRG, ['NRG', 'NGAS', 'IFMO', 'WIRA', 'GRDM']], [PGLOB, ['WF', 'GMM', 'WCR', 'WBG']], [PLAB, ['EQBT', 'HS', 'GF', 'TK', 'LAST']]].forEach(function(x){
  x[1].forEach(function(k){ C[k] = function(a){
    var w = String(a || '').trim().toUpperCase().split(/\s+/).filter(Boolean), last = w[w.length - 1];
    if (last && last !== k && T.SUFFIX[last] && C[last]) return C[last]((k + ' ' + w.slice(0, -1).join(' ')).trim());
    if (w.length && /^(US|EQUITY|EQ|GP|GO)$/.test(w[0])) return T.runSymbol(k);
    x[0].open(k, a);
  } });
});
C.WEIF = function(){ PGLOB.open('WF', 'idx') }; C.WCRS = C.WCR; C.BMAC = C.WBG; C.FXCV = C.FXCA; C.OV = C.OVME; C.BTST = C.EQBT; C.FIND = C.TK; C.SECF = C.TK;
C.FOMC = function(a){ return C.WIRP ? C.WIRP(a) : PNRG.open('IFMO') };
C.GRAB = grab;
C['ОПЦИОН'] = C.OVME; C['ОБЛИГАЦИЯ'] = C.YAS; C['КОНВЕРТЕР'] = C.FXCA; C['БЕТА'] = C.BETA; C['НЕФТЬЗАПАСЫ'] = C.NRG; C['ГАЗЗАПАСЫ'] = C.NGAS;
C['ИНФЛЯЦИЯ'] = C.IFMO; C['РЕЗЕРВЫ'] = C.WIRA; C['ФЬЮЧЕРСЫ'] = C.WF; C['БИГМАК'] = C.WBG; C['БЭКТЕСТ'] = C.EQBT; C['СПРЕД'] = C.HS; C['ПОИСК'] = C.TK;
C['ИСТОРИЯ'] = C.LAST; C['СНИМОК'] = C.GRAB;
['OVME', 'BETA', 'GF', 'EQBT'].forEach(function(k){ T.SUFFIX[k] = 1 });

window.PLUS = {shot: shot, bs: bs, impliedVol: impliedVol, bond: bond, bondYield: bondYield, backtest: backtest, btStats: btStats, positions: positions, regress: regress, align: align,
  histVol: histVol, remember: remember, FUT: FUT, FXL: FXL, panels: {calc: PCALC, nrg: PNRG, glob: PGLOB, lab: PLAB},
  h: {Panel: Panel, px: px, N: N, saved: saved, keep: keep, form: form, stat: stat, chips: chips, cv: cv, wait: wait, bad: bad, ts: ts,
    sortTable: sortTable, sortBy: sortBy, xyChart: xyChart, curName: curName, regName: regName, per: per, PERS: PERS, perf: perf,
    perfRow: perfRow, perfHead: perfHead, grpRow: grpRow, fxData: fxData, LX: LX}};
})();
