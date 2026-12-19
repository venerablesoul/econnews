(function(){
'use strict';
var T = window.TERM;
if (!T) return;
var el = T.el, I = T.I;
var MSKOFF = 3 * 3600, DAY = 86400;

/* ======================= theme and colours ======================= */
function css(n, fb){ try { var v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v || fb } catch(e){ return fb } }
var K = null;
function theme(){
  if (K) return K;
  K = {bg: css('--bg', '#0e1116'), panel: css('--panel', '#141920'), raise: css('--raise', '#1a2029'), line: css('--line', '#222a35'), line2: css('--line2', '#2c3542'),
    text: css('--text', '#e6eaf0'), muted: css('--muted', '#8b95a7'), faint: css('--faint', '#5d6778'), up: css('--up', '#2fbf71'), down: css('--down', '#ef5350'),
    blue: css('--blue', '#6ea8ff'), warm: css('--warm', '#e0b23c'), violet: css('--violet', '#a78bfa'), cyan: css('--cyan', '#56c1d6'),
    font: getComputedStyle(document.body).fontFamily};
  return K;
}
function rgb(c){
  c = String(c || '').trim(); var m;
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) return m[1].split('').map(function(h){ return parseInt(h + h, 16) });
  if ((m = /^#([0-9a-f]{6})/i.exec(c))) { var n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255] }
  if ((m = /^rgba?\(([^)]+)\)/i.exec(c))) return m[1].split(',').slice(0, 3).map(function(x){ return +x });
  return [139, 149, 167];
}
function alpha(c, a){ var p = rgb(c); return 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',' + a + ')' }
function solid(c){ var p = rgb(c); return 'rgb(' + p[0] + ',' + p[1] + ',' + p[2] + ')' }
function light(c){ var p = rgb(c); return (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255 > 0.55 }

/* ======================= numbers ======================= */
function fmt(v, d){ return T.fmt(v, d) }
function decOf(step){ var d = 0; while (d < 6 && Math.abs(Math.round(step * Math.pow(10, d)) - step * Math.pow(10, d)) > 1e-6 * Math.max(1, step * Math.pow(10, d))) d++; return d }
function compact(v, sig){
  if (v == null || !isFinite(v)) return '—';
  var s = I.scale && Math.abs(v) >= 1e4 ? I.scale(v, 1, 4) : null;
  if (!s) return fmt(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  var x = Math.abs(s.x), d = sig === 0 ? 0 : x >= 100 ? 0 : x >= 10 ? 1 : 2;
  return fmt(s.x, d) + s.s;
}
function auto(v){
  if (v == null || !isFinite(v)) return '—';
  var a = Math.abs(v);
  return a >= 1e5 ? compact(v) : fmt(v, a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 4 : a === 0 ? 0 : 6);
}
function niceStep(span, n){
  var raw = span / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(raw))), e = raw / p;
  return (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * p;
}
function ticks(lo, hi, n){
  var span = hi - lo; if (!(span > 0)) return {v: [lo], step: 1};
  var step = niceStep(span, n), out = [];
  for (var v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(10));
  return {v: out, step: step};
}
var DSEP = null;
function numRe(){
  if (!DSEP) DSEP = fmt(1.5, 1).replace(/[^.,]/g, '') || '.';
  return DSEP === ',' ? /\d(?:[\d\u00a0\u202f ]*\d)?(?:,(\d+))?/ : /\d(?:[\d,]*\d)?(?:\.(\d+))?/;
}
var UNITL = null;
function unitList(){
  if (!UNITL) { UNITL = []; [1e3, 1e4, 1e6, 1e8, 1e9, 1e12].forEach(function(v){ var u = I.scale && I.scale(v, 1, 4); if (u && UNITL.indexOf(u.s) < 0) UNITL.push(u.s) }); UNITL.sort(function(a, b){ return b.length - a.length }) }
  return UNITL;
}
function tidy(list){
  var re = numRe(), parts = list.map(function(s){ var m = re.exec(s); return m ? {s: s, i: m.index, n: m[0], f: m[1] || ''} : null });
  if (parts.some(function(p){ return !p })) return list;
  var need = 0;
  parts.forEach(function(p){ need = Math.max(need, p.f.replace(/0+$/, '').length) });
  return parts.map(function(p){
    var whole = p.f ? p.n.slice(0, p.n.length - p.f.length - 1) : p.n, f = p.f.length > need ? p.f.slice(0, need) : p.f;
    var zero = !/[1-9]/.test(p.n), n = zero ? '0' : whole + (f ? DSEP + f : '');
    var pre = p.s.slice(0, p.i), post = p.s.slice(p.i + p.n.length);
    if (zero) { pre = pre.replace(/[-\u2212+]\s*$/, ''); unitList().some(function(u){ if (u && post.indexOf(u) === 0) { post = post.slice(u.length); return true } }) }
    return pre + n + post;
  });
}
function axisFmt(dom, step){
  var m = Math.max(Math.abs(dom[0]), Math.abs(dom[1])), u = m >= 1e5 && I.scale ? I.scale(m, 1, 4) : null;
  if (!u) { var dec = decOf(step); return function(v){ return fmt(v, dec) } }
  var d = Math.min(3, decOf(step / u.size));
  return function(v){ return fmt(v / u.size, d) + u.s };
}
function axisTicks(dom, n, custom){
  var tk, lab, f;
  for (var k = n; k >= 2; k--) {
    tk = ticks(dom[0], dom[1], k); f = custom || axisFmt(dom, tk.step); lab = tidy(tk.v.map(function(v){ return f(v) }));
    if (lab.every(function(x, i){ return !i || x !== lab[i - 1] })) break;
  }
  tk.lab = lab; tk.f = f; return tk;
}

/* ======================= time ======================= */
function pad(n){ return (n < 10 ? '0' : '') + n }
function isoDay(t, off){ return new Date((t + (off || 0)) * 1000).toISOString().slice(0, 10) }
function hm(t){ var d = new Date((t + MSKOFF) * 1000); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) }
function monShort(t){ try { return new Date(t * 1000).toLocaleDateString(I.date, {month: 'short', timeZone: 'UTC'}).replace(/\.$/, '') } catch(e){ return isoDay(t).slice(5, 7) } }
function monLong(t){ try { return new Date(t * 1000).toLocaleDateString(I.date, {month: 'long', year: 'numeric', timeZone: 'UTC'}) } catch(e){ return isoDay(t).slice(0, 7) } }
var SEC = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 14400, 21600, 43200, DAY, 2 * DAY, 7 * DAY, 14 * DAY];
var MONS = [1, 2, 3, 6, 12, 24, 60, 120];
function timeTicks(t0, t1, n, intra){
  var span = t1 - t0, off = intra ? MSKOFF : 0, out = [];
  if (!(span > 0)) return {v: [t0], unit: 'd'};
  for (var i = 0; i < SEC.length; i++) {
    var s = SEC[i];
    if (span / s > n) continue;
    if (s >= 7 * DAY) {
      var d0 = Math.ceil((t0 + off) / DAY), k = s / DAY;
      while (((d0 - 4) % k + k) % k) d0++;
      for (var d = d0; d * DAY - off <= t1; d += k) out.push(d * DAY - off);
    } else for (var t = Math.ceil((t0 + off) / s) * s - off; t <= t1; t += s) out.push(t);
    return {v: out, unit: s < DAY ? 'm' : 'd'};
  }
  var a = new Date(t0 * 1000), y = a.getUTCFullYear(), m = a.getUTCMonth();
  for (var j = 0; j < MONS.length; j++) {
    var km = MONS[j]; if (span / (km * 30.44 * DAY) > n) continue;
    for (var mm = y * 12 + m; ; mm++) {
      var tt = Date.UTC(Math.floor(mm / 12), mm % 12, 1) / 1000;
      if (tt > t1) break;
      if (tt >= t0 && mm % km === 0) out.push(tt);
    }
    return {v: out, unit: km >= 12 ? 'y' : 'mo'};
  }
  return {v: [t0, t1], unit: 'y'};
}
function timeLabel(t, unit, intra, prev){
  if (unit === 'm') {
    var day = isoDay(t, MSKOFF), pd = prev == null ? null : isoDay(prev, MSKOFF), h = hm(t);
    if (h === '00:00') return I.dm(day);
    return pd != null && pd !== day ? I.dm(day) + ' ' + h : h;
  }
  if (unit === 'd') return I.dm(isoDay(t, intra ? MSKOFF : 0));
  if (unit === 'mo') { var iso = isoDay(t); return iso.slice(5, 7) === '01' ? iso.slice(0, 4) : monShort(t) }
  return isoDay(t).slice(0, 4);
}
function timeFull(t, o){
  if (o.xunit === 'month') return monLong(t);
  if (o.xunit === 'year') return isoDay(t).slice(0, 4);
  if (o.intraday) return I.dm(isoDay(t, MSKOFF)) + ' ' + hm(t) + ' ' + (I.tz || 'MSK');
  return I.dmy(isoDay(t));
}

/* ======================= geometry helpers ======================= */
function nearest(xs, ys, xv){
  var lo = 0, hi = xs.length - 1;
  if (hi < 0) return -1;
  while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (xs[mid] < xv) lo = mid; else hi = mid }
  var best = Math.abs(xs[lo] - xv) <= Math.abs(xs[hi] - xv) ? lo : hi;
  if (ys[best] != null && isFinite(ys[best])) return best;
  for (var k = 1; k < xs.length; k++) {
    if (best - k >= 0 && ys[best - k] != null && isFinite(ys[best - k])) return best - k;
    if (best + k < xs.length && ys[best + k] != null && isFinite(ys[best + k])) return best + k;
  }
  return -1;
}
function rrect(g, x, y, w, h, r){
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r); g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function barPath(g, x, y0, w, y1, r){
  var top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0)), up = y1 <= y0;
  r = Math.max(0, Math.min(r, w / 2, h));
  g.beginPath();
  if (up) { g.moveTo(x, top + h); g.lineTo(x, top + r); g.quadraticCurveTo(x, top, x + r, top); g.lineTo(x + w - r, top); g.quadraticCurveTo(x + w, top, x + w, top + r); g.lineTo(x + w, top + h) }
  else { g.moveTo(x, top); g.lineTo(x, top + h - r); g.quadraticCurveTo(x, top + h, x + r, top + h); g.lineTo(x + w - r, top + h); g.quadraticCurveTo(x + w, top + h, x + w, top + h - r); g.lineTo(x + w, top) }
  g.closePath();
}
function pill(g, text, x, y, bg, fg, align){
  var w = g.measureText(text).width + 10, h = 16, x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  g.fillStyle = bg; rrect(g, x0, y - h / 2, w, h, 4); g.fill();
  g.fillStyle = fg; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, x0 + 5, y + 0.5);
  return w;
}

/* ======================= the chart ======================= */
var RO = window.ResizeObserver ? new ResizeObserver(function(list){
  list.forEach(function(en){ var b = en.target, st = b.__ch; if (!st) return; if (!b.isConnected) { if (st.w) { RO.unobserve(b); st.ro = false } return } var w = Math.round(en.contentRect.width), h = Math.round(en.contentRect.height); if (w !== st.w || h !== st.h) schedule(b) });
}) : null;
var queued = [];
function schedule(box){
  if (queued.indexOf(box) >= 0) return;
  queued.push(box);
  (window.requestAnimationFrame || setTimeout)(function(){ var q = queued; queued = []; q.forEach(function(b){ if (!b.isConnected) return; try { paint(b) } catch(e){ console.error(e) } }) });
}
window.addEventListener('resize', function(){ document.querySelectorAll('.ch').forEach(function(b){ if (b.__ch) schedule(b) }) });

function norm(spec){
  var K0 = theme(), cats = spec.cats || null;
  var list = (spec.series || []).filter(Boolean).map(function(s, i){
    var y = s.y || s.v || [], x = s.x || s.t || (cats ? cats.map(function(_, k){ return k }) : y.map(function(_, k){ return k }));
    return {i: i, name: s.name || '', type: s.type || 'line', color: s.color || K0.blue, x: x, y: y, width: s.width || (s.type === 'line' || !s.type ? 1.8 : 1.4), dash: s.dash || null,
      axis: s.axis === 'y2' ? 2 : 1, fill: s.fill, fmt: s.fmt || null, colorFn: s.colorFn || null, dots: s.dots, tag: s.tag !== false, legend: s.legend !== false && !!s.name,
      stack: s.stack || null, raw: s.raw || null, lfmt: s.lfmt || null, r: s.r || 2, alphaFill: s.alphaFill, tipFmt: s.tipFmt || null, extremes: s.extremes, swatch: s.swatch || null, fillTo: s.fillTo};
  });
  return list;
}

function draw(box, spec){
  var st = box.__ch || (box.__ch = {hidden: {}});
  st.spec = spec || {};
  build(box, st);
  if (RO && !st.ro) { RO.observe(box); st.ro = true }
  paint(box);
  return st;
}
function sized(h, spec, cls){
  var b = el('div', 'cv ch' + (cls ? ' ' + cls : '')); b.style.flex = 'none'; b.style.height = 'max(' + h + 'px, ' + Math.round(h / 7.2) + 'vh)'; b.style.minHeight = '0';
  draw(b, spec); return b;
}
function build(box, st){
  while (box.firstChild) box.removeChild(box.firstChild);
  box.classList.add('ch');
  var spec = st.spec, list = norm(spec);
  st.list = list;
  var top = el('div', 'ch-top');
  if (spec.title) top.appendChild(el('span', 'ch-ttl', spec.title));
  st.items = [];
  var named = list.filter(function(s){ return s.legend });
  if (spec.legend !== false && named.length) {
    named.forEach(function(s){
      var it = el('span', 'ch-li' + (st.hidden[s.i] ? ' off' : '')), sw = el('i', s.type === 'bar' || s.type === 'dots' ? 'sq' : null);
      sw.style.background = s.swatch || s.color;
      if (s.dash) sw.style.background = 'repeating-linear-gradient(90deg,' + s.color + ' 0 4px,transparent 4px 6px)';
      it.appendChild(sw); it.appendChild(document.createTextNode(s.name)); var v = el('b'); it.appendChild(v);
      if (named.length > 1) it.onclick = function(){ st.hidden[s.i] = !st.hidden[s.i]; if (Object.keys(st.hidden).filter(function(k){ return st.hidden[k] }).length >= list.length) st.hidden[s.i] = false; it.classList.toggle('off', !!st.hidden[s.i]); paint(box) };
      top.appendChild(it); st.items.push({s: s, v: v});
    });
  }
  (spec.notes || []).forEach(function(n){ if (n) { var x = el('span', 'ch-note', n[0]); if (n[1]) x.style.color = n[1]; top.appendChild(x) } });
  if (top.firstChild) box.appendChild(top);
  var plot = el('div', 'ch-plot'), cv = el('canvas'), ov = el('canvas'), tip = el('div', 'ch-tip');
  plot.appendChild(cv); plot.appendChild(ov); plot.appendChild(tip); box.appendChild(plot);
  st.plot = plot; st.cv = cv; st.ov = ov; st.tip = tip;
  var move = function(e){ var r = plot.getBoundingClientRect(); st.hover = {x: e.clientX - r.left, y: e.clientY - r.top}; overlay(box) };
  plot.addEventListener('pointermove', move);
  plot.addEventListener('pointerdown', move);
  plot.addEventListener('pointerleave', function(){ st.hover = null; overlay(box) });
}

function domain(st, W, H){
  var spec = st.spec, list = st.list.filter(function(s){ return !st.hidden[s.i] }), cat = !!spec.cats;
  var x0 = Infinity, x1 = -Infinity, a = [Infinity, -Infinity], b = [Infinity, -Infinity], bars = false, stacks = {};
  list.forEach(function(s){
    var ax = s.axis === 2 ? b : a;
    if (s.type === 'bar') bars = bars || s.axis === 1;
    s.x.forEach(function(x, i){
      var y = s.y[i]; if (y == null || !isFinite(y) || x == null) return;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (s.stack) { var k = s.stack + ':' + x + ':' + (y >= 0 ? 1 : 0); stacks[k] = (stacks[k] || 0) + y; y = stacks[k] }
      if (y < ax[0]) ax[0] = y; if (y > ax[1]) ax[1] = y;
    });
  });
  if (cat) { x0 = -0.5; x1 = spec.cats.length - 0.5 }
  if (spec.xmin != null) x0 = spec.xmin; if (spec.xmax != null) x1 = spec.xmax;
  if (!(x1 >= x0)) return null;
  if (x1 === x0) { var dx = cat ? 0.5 : Math.abs(x0) * 0.01 || 1; x0 -= dx; x1 += dx }
  (spec.hl || []).forEach(function(h){ if (h && h.y != null && isFinite(h.y) && h.scale !== false && spec.hlScale !== false) { var ax = h.axis === 'y2' ? b : a; ax[0] = Math.min(ax[0], h.y); ax[1] = Math.max(ax[1], h.y) } });
  (spec.bands || []).forEach(function(h){ if (h && h.scale) { a[0] = Math.min(a[0], h.y0); a[1] = Math.max(a[1], h.y1) } });
  var fix = function(ax, zero, lo, hi){
    if (!(ax[1] >= ax[0])) return null;
    var y0 = ax[0], y1 = ax[1];
    if (zero) { y0 = Math.min(y0, 0); y1 = Math.max(y1, 0) }
    var span = y1 - y0, padv = span * (zero && spec.cats && spec.barLabels !== false ? 0.14 : 0.08) || Math.abs(y1) * 0.06 || 1;
    if (!(zero && y0 === 0)) y0 -= padv;
    if (!(zero && y1 === 0)) y1 += padv;
    if (lo != null) y0 = lo; if (hi != null) y1 = hi;
    if (y1 <= y0) y1 = y0 + 1;
    return [y0, y1];
  };
  var A = fix(a, spec.zero || bars, spec.ylo, spec.yhi), B = fix(b, spec.zero2, spec.y2lo, spec.y2hi);
  if (!A && B) { A = B; B = null }
  if (!A) return null;
  return {x0: x0, x1: x1, A: A, B: B, list: list, cat: cat};
}

function paint(box){
  var st = box.__ch; if (!st || !st.plot) return;
  var spec = st.spec, K0 = theme(), plot = st.plot;
  var W = plot.clientWidth, H = plot.clientHeight;
  st.w = Math.round(box.clientWidth); st.h = Math.round(box.clientHeight);
  if (!W || !H) return;
  var dpr = window.devicePixelRatio || 1;
  [st.cv, st.ov].forEach(function(c){ c.width = Math.round(W * dpr); c.height = Math.round(H * dpr) });
  var g = st.cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  g.font = '11px ' + K0.font; g.textBaseline = 'middle';
  var D = domain(st, W, H);
  st.geo = null;
  updateLegend(st, null);
  if (!D) { g.fillStyle = K0.faint; g.fillText(spec.empty || (T.TX ? T.TX('no_data_c') : '—'), 12, Math.min(20, H / 2)); return }
  var time = spec.x === 'time', cat = D.cat;
  var TOP = 10, BOT = spec.noX ? 8 : spec.xTitle ? 36 : 24;
  var nY = Math.max(2, Math.min(8, Math.round((H - TOP - BOT) / 44)));
  var ya = axisTicks(D.A, nY, spec.yfmt), yb = D.B ? axisTicks(D.B, nY, spec.y2fmt) : null;
  var yfa = ya.f, yfb = yb ? yb.f : null;
  var wMax = function(tk){ var m = 0; tk.lab.forEach(function(x){ m = Math.max(m, g.measureText(x).width) }); return m };
  var tagW = 0;
  D.list.forEach(function(s){ if (!s.tag || spec.tags === false) return; var lv = lastOf(s, spec); if (lv) tagW = Math.max(tagW, g.measureText(vf(s, spec, yfa, yfb)(lv[1])).width + 12) });
  var R = Math.max(wMax(ya) + 14, Math.min(tagW, 96) + 4, 34), L = D.B ? Math.max(wMax(yb) + 14, 30) : 8;
  if (spec.yTitle) TOP += 4;
  var PW = W - L - R, PH = H - TOP - BOT;
  if (PW < 20 || PH < 20) return;
  var X = cat ? function(x){ return L + (x - D.x0) / (D.x1 - D.x0) * PW } : spec.xmap ? function(x){ return L + (spec.xmap(x) - spec.xmap(D.x0)) / ((spec.xmap(D.x1) - spec.xmap(D.x0)) || 1) * PW } : function(x){ return L + (x - D.x0) / (D.x1 - D.x0) * PW };
  var YA = function(y){ return TOP + (D.A[1] - y) / (D.A[1] - D.A[0]) * PH }, YB = D.B ? function(y){ return TOP + (D.B[1] - y) / (D.B[1] - D.B[0]) * PH } : YA;
  st.geo = {L: L, R: R, TOP: TOP, BOT: BOT, PW: PW, PH: PH, W: W, H: H, X: X, YA: YA, YB: YB, D: D, yfa: yfa, yfb: yfb, time: time, cat: cat};
  var xIn = function(px){ return px >= L - 0.5 && px <= L + PW + 0.5 };

  g.fillStyle = alpha(K0.text, 0.012); g.fillRect(L, TOP, PW, PH);
  var blabs = [];
  (spec.xbands || []).forEach(function(b){
    if (!b) return; var xa = Math.max(L, X(b.x0)), xb = Math.min(L + PW, X(b.x1)); if (xb <= xa) return;
    g.fillStyle = b.color || alpha(K0.text, 0.04); g.fillRect(xa, TOP, xb - xa, PH);
    if (b.label) blabs.push([b.label, xa + 5, TOP + 8, b.text || K0.faint]);
  });
  (spec.bands || []).forEach(function(b){
    if (!b) return; var Y = b.axis === 'y2' ? YB : YA, ya_ = Math.max(TOP, Math.min(Y(b.y0), Y(b.y1))), yb_ = Math.min(TOP + PH, Math.max(Y(b.y0), Y(b.y1)));
    if (yb_ <= ya_) return; g.fillStyle = b.color || alpha(K0.blue, 0.06); g.fillRect(L, ya_, PW, yb_ - ya_);
    if (b.label) { g.fillStyle = b.text || K0.faint; g.textAlign = 'left'; g.fillText(b.label, L + 6, ya_ + 8) }
  });
  g.lineWidth = 1;
  ya.v.forEach(function(v){ var y = Math.round(YA(v)) + 0.5; if (y < TOP - 1 || y > TOP + PH + 1) return; g.strokeStyle = alpha(K0.text, 0.06); g.beginPath(); g.moveTo(L, y); g.lineTo(L + PW, y); g.stroke() });
  var xt = null, xlab = [];
  if (cat) {
    var n = spec.cats.length, every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(PW / Math.max(26, maxLabel(g, spec.cats) + 10)))));
    spec.cats.forEach(function(c, i){ if (i % every === 0 || i === n - 1 && n % every === 1) xlab.push([X(i), c]) });
    if (n > 1) for (var i = 0; i < n; i++) { var xs = Math.round(X(i - 0.5)) + 0.5; if (i) { g.strokeStyle = alpha(K0.text, 0.025); g.beginPath(); g.moveTo(xs, TOP); g.lineTo(xs, TOP + PH); g.stroke() } }
  } else if (time) {
    var maxN = Math.max(2, Math.floor(PW / (spec.intraday ? 74 : 82)));
    xt = timeTicks(D.x0, D.x1, maxN, spec.intraday);
    var prev = null;
    xt.v.forEach(function(t){ xlab.push([X(t), timeLabel(t, xt.unit, spec.intraday, prev)]); prev = t });
  } else if (spec.xticks) {
    spec.xticks.forEach(function(t){ if (t.v >= D.x0 - 1e-9 && t.v <= D.x1 + 1e-9) xlab.push([X(t.v), t.label]) });
  } else {
    var xn = ticks(D.x0, D.x1, Math.max(2, Math.floor(PW / 80))), xf = spec.xfmt || (function(dec){ return function(v){ return fmt(v, dec) } })(decOf(xn.step)), xl = tidy(xn.v.map(function(v){ return xf(v) }));
    xn.v.forEach(function(v, i){ xlab.push([X(v), xl[i]]) });
  }
  if (!cat) xlab.forEach(function(p){ var x = Math.round(p[0]) + 0.5; if (!xIn(x)) return; g.strokeStyle = alpha(K0.text, 0.035); g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + PH); g.stroke() });
  if (D.A[0] < 0 && D.A[1] > 0) { var yz = Math.round(YA(0)) + 0.5; g.strokeStyle = alpha(K0.text, 0.28); g.beginPath(); g.moveTo(L, yz); g.lineTo(L + PW, yz); g.stroke() }
  g.strokeStyle = alpha(K0.text, 0.16); g.beginPath(); g.moveTo(L + PW + 0.5, TOP); g.lineTo(L + PW + 0.5, TOP + PH); g.moveTo(L, TOP + PH + 0.5); g.lineTo(L + PW, TOP + PH + 0.5); if (D.B) { g.moveTo(L - 0.5, TOP); g.lineTo(L - 0.5, TOP + PH) } g.stroke();

  g.save(); g.beginPath(); g.rect(L, TOP - 1, PW, PH + 2); g.clip();
  var bars = D.list.filter(function(s){ return s.type === 'bar' }), groups = [];
  bars.forEach(function(s){ var k = s.stack || ('b' + s.i); if (groups.indexOf(k) < 0) groups.push(k) });
  var slot;
  if (cat) slot = PW / Math.max(1, spec.cats.length);
  else { var gap = Infinity; bars.forEach(function(s){ var px = s.x.map(X).sort(function(a, b){ return a - b }); for (var i = 1; i < px.length; i++) if (px[i] - px[i - 1] > 0.5) gap = Math.min(gap, px[i] - px[i - 1]) }); slot = isFinite(gap) ? gap : Math.min(PW / 4, 60) }
  var gw = Math.max(1, Math.min(slot * (cat ? 0.72 : 0.78), cat ? 90 : 46) / Math.max(1, groups.length)), base = {}, labelsOn = spec.barLabels !== false && cat && slot > 22;
  st.geo.slot = slot;
  bars.forEach(function(s){
    var gi = groups.indexOf(s.stack || ('b' + s.i)), Y = s.axis === 2 ? YB : YA, y0 = Y(0);
    s.x.forEach(function(x, i){
      var v = s.y[i]; if (v == null || !isFinite(v) || (s.stack && v === 0)) return;
      var cx = X(x) - gw * groups.length / 2 + gi * gw, from = 0;
      if (s.stack) { var k = s.stack + ':' + x + ':' + (v >= 0 ? 1 : 0); from = base[k] || 0; base[k] = from + v }
      var ya_ = Y(from), yb_ = Y(from + v), col = s.colorFn ? s.colorFn(v, i) : s.color;
      var gr = g.createLinearGradient(0, Math.min(ya_, yb_), 0, Math.max(ya_, yb_));
      gr.addColorStop(0, alpha(col, v >= 0 ? 0.95 : 0.6)); gr.addColorStop(1, alpha(col, v >= 0 ? 0.6 : 0.95));
      g.fillStyle = gr; barPath(g, cx + 0.5, ya_, Math.max(1, gw - (gw > 4 ? 1.5 : 0.5)), yb_, s.stack && base[s.stack + ':' + x + ':' + (v >= 0 ? 1 : 0)] !== from + v ? 0 : 2.5); g.fill();
      if (labelsOn && !s.stack && gw > 14) {
        var t = (s.lfmt || vf(s, spec, yfa, yfb))(v), tw = g.measureText(t).width;
        if (tw <= (groups.length > 1 ? gw + 1 : slot - 6)) { g.fillStyle = alpha(K0.text, 0.78); g.textAlign = 'center'; g.fillText(t, cx + gw / 2, v >= 0 ? yb_ - 8 : yb_ + 8) }
      }
    });
  });
  if (labelsOn && groups.length && bars.some(function(s){ return s.stack })) {
    var totals = {}; bars.forEach(function(s){ s.x.forEach(function(x, i){ var v = s.y[i]; if (v != null && isFinite(v)) totals[x] = (totals[x] || 0) + v }) });
    var f0 = bars[0].lfmt || vf(bars[0], spec, yfa, yfb);
    Object.keys(totals).forEach(function(x){ var v = totals[x], t = f0(v); if (g.measureText(t).width < slot + 6) { g.fillStyle = alpha(K0.text, 0.78); g.textAlign = 'center'; g.fillText(t, X(+x), YA(v) - 8) } });
  }
  var lines = D.list.filter(function(s){ return s.type !== 'bar' });
  var primary = null;
  lines.forEach(function(s){
    var Y = s.axis === 2 ? YB : YA, pts = [];
    s.x.forEach(function(x, i){ var v = s.y[i]; if (v == null || !isFinite(v) || x == null) pts.push(null); else pts.push([X(x), Y(v)]) });
    var real = pts.filter(Boolean);
    if (!real.length) return;
    if (s.type === 'dots') {
      g.fillStyle = alpha(s.color, 0.55); real.forEach(function(p){ g.beginPath(); g.arc(p[0], p[1], s.r, 0, 6.2832); g.fill() });
      return;
    }
    var path = function(){
      g.beginPath(); var on = false, last = null;
      pts.forEach(function(p){
        if (!p) { on = false; return }
        if (!on) { g.moveTo(p[0], p[1]); on = true }
        else if (s.type === 'step') { g.lineTo(p[0], last[1]); g.lineTo(p[0], p[1]) }
        else g.lineTo(p[0], p[1]);
        last = p;
      });
    };
    var fill = s.fill != null ? s.fill : (s.type === 'area' || (spec.fill !== false && lines.length === 1 && !s.dash && real.length > 2 && !spec.cats));
    if (fill && real.length > 1) {
      var bY = s.fillTo != null ? Y(s.fillTo) : (D.A[0] < 0 && D.A[1] > 0 && s.axis !== 2 ? Y(0) : TOP + PH);
      var grd = g.createLinearGradient(0, TOP, 0, TOP + PH); grd.addColorStop(0, alpha(s.color, s.alphaFill || 0.26)); grd.addColorStop(1, alpha(s.color, 0.01));
      g.beginPath(); var first = null, prevp = null, seg = function(){ if (first) { g.lineTo(prevp[0], bY); g.lineTo(first[0], bY); g.closePath() } };
      pts.forEach(function(p){ if (!p) { seg(); first = null; return } if (!first) { g.moveTo(p[0], p[1]); first = p } else g.lineTo(p[0], p[1]); prevp = p });
      seg(); g.fillStyle = grd; g.fill();
    }
    path(); g.strokeStyle = s.color; g.lineWidth = s.width; g.lineJoin = 'round'; g.setLineDash(s.dash || []); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
    var dense = PW / Math.max(1, real.length);
    if (s.dots !== false && (s.dots || (real.length <= 24 && dense >= 9))) {
      real.forEach(function(p){ g.beginPath(); g.arc(p[0], p[1], s.width > 2 ? 3 : 2.6, 0, 6.2832); g.fillStyle = K0.panel; g.fill(); g.lineWidth = 1.6; g.strokeStyle = s.color; g.stroke(); g.lineWidth = 1 });
    }
    if (!primary && !s.dash && real.length >= 12 && s.type !== 'dots' && s.extremes !== false) primary = s;
  });
  g.restore();

  var vrows = [];
  (spec.vl || []).forEach(function(v){
    if (!v || v.x == null) return; var x = Math.round(X(v.x)) + 0.5; if (!xIn(x)) return;
    g.strokeStyle = v.color || alpha(K0.text, 0.4); g.setLineDash(v.dash || [4, 4]); g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + PH); g.stroke(); g.setLineDash([]);
    if (v.label) {
      g.font = '10.5px ' + K0.font; var tw = g.measureText(v.label).width + 10, x0 = Math.max(L, Math.min(x - tw / 2, L + PW - tw)), row = 0;
      while (vrows.some(function(r){ return r[2] === row && x0 < r[1] + 4 && x0 + tw > r[0] - 4 })) row++;
      vrows.push([x0, x0 + tw, row]);
      pill(g, v.label, x0, TOP + 8 + row * 18, alpha(K0.panel, 0.94), v.color || K0.muted); g.font = '11px ' + K0.font;
    }
  });
  blabs.forEach(function(b){ var tw = g.measureText(b[0]).width; g.fillStyle = alpha(K0.panel, 0.85); g.fillRect(b[1] - 3, b[2] - 7, tw + 6, 14); g.fillStyle = b[3]; g.textAlign = 'left'; g.fillText(b[0], b[1], b[2]) });
  var tags = [];
  (spec.hl || []).forEach(function(h){
    if (!h || h.y == null || !isFinite(h.y)) return; var Y = h.axis === 'y2' ? YB : YA, y = Math.round(Y(h.y)) + 0.5; if (y < TOP - 1 || y > TOP + PH + 1) return;
    g.strokeStyle = h.color || alpha(K0.text, 0.4); g.lineWidth = h.width || 1; g.setLineDash(h.dash || [5, 4]); g.beginPath(); g.moveTo(L, y); g.lineTo(L + PW, y); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
    if (h.label) { g.fillStyle = h.color || K0.muted; g.textAlign = 'left'; var lx = h.labelX === 'right' ? L + PW - g.measureText(h.label).width - 6 : L + 6; var ly = y - 15 < TOP ? y + 3 : y - 15; g.fillStyle = alpha(K0.panel, 0.92); g.fillRect(lx - 3, ly, g.measureText(h.label).width + 6, 13); g.fillStyle = h.color ? solid(h.color) : K0.muted; g.fillText(h.label, lx, ly + 7) }
    if (h.tag !== false) tags.push({y: y, text: (h.fmt || (h.axis === 'y2' ? yfb : yfa))(h.y), bg: h.color || K0.muted, side: h.axis === 'y2' ? 'l' : 'r', dim: true});
  });
  if (primary && spec.extremes !== false && !cat) {
    var Yp = primary.axis === 2 ? YB : YA, iMax = -1, iMin = -1;
    primary.y.forEach(function(v, i){ if (v == null || !isFinite(v)) return; if (iMax < 0 || v > primary.y[iMax]) iMax = i; if (iMin < 0 || v < primary.y[iMin]) iMin = i });
    var f1 = vf(primary, spec, yfa, yfb), xlb = function(i){ var t = primary.x[i]; return time ? (spec.xunit === 'month' ? monShort(t) + ' ' + isoDay(t).slice(0, 4) : timeLabel(t, spec.intraday ? 'm' : 'd', spec.intraday, null)) : (spec.xfmt || auto)(t) };
    [[iMax, -1], [iMin, 1]].forEach(function(m){
      var i = m[0]; if (i < 0 || iMax === iMin) return;
      var x = X(primary.x[i]), y = Yp(primary.y[i]), t = f1(primary.y[i]) + ' · ' + xlb(i);
      g.fillStyle = primary.color; g.beginPath(); g.moveTo(x, y + m[1] * 3); g.lineTo(x - 4, y + m[1] * 9); g.lineTo(x + 4, y + m[1] * 9); g.closePath(); g.fill();
      g.font = '10.5px ' + K0.font; var tw = g.measureText(t).width, tx = Math.max(L + 2, Math.min(x - tw / 2, L + PW - tw - 2)), ty = Math.max(TOP + 7, Math.min(y + m[1] * 17, TOP + PH - 7));
      g.fillStyle = alpha(K0.panel, 0.78); g.fillRect(tx - 3, ty - 7, tw + 6, 14); g.fillStyle = alpha(K0.text, 0.82); g.textAlign = 'left'; g.fillText(t, tx, ty); g.font = '11px ' + K0.font;
    });
  }
  g.textAlign = 'left';
  if (spec.yTitle) { g.fillStyle = K0.faint; g.font = '10px ' + K0.font; g.textAlign = 'right'; g.fillText(spec.yTitle, W - 4, 5); g.font = '11px ' + K0.font; g.textAlign = 'left' }
  if (spec.y2Title && D.B) { g.fillStyle = K0.faint; g.font = '10px ' + K0.font; g.fillText(spec.y2Title, 4, 5); g.font = '11px ' + K0.font }
  if (!spec.noX) {
    g.textBaseline = 'top'; var lastR = -Infinity;
    xlab.forEach(function(p){
      var tw = g.measureText(p[1]).width, x = Math.max(L + tw / 2, Math.min(p[0], L + PW - tw / 2)); if (x - tw / 2 < lastR + 8) return;
      g.fillStyle = K0.faint; g.textAlign = 'center'; g.fillText(p[1], x, TOP + PH + 7); lastR = x + tw / 2;
      if (!cat) { g.strokeStyle = alpha(K0.text, 0.16); g.beginPath(); g.moveTo(Math.round(p[0]) + 0.5, TOP + PH); g.lineTo(Math.round(p[0]) + 0.5, TOP + PH + 4); g.stroke() }
    });
    if (spec.xTitle) { g.fillStyle = K0.faint; g.font = '10px ' + K0.font; g.textAlign = 'center'; g.fillText(spec.xTitle, L + PW / 2, H - 12); g.font = '11px ' + K0.font }
    g.textBaseline = 'middle'; g.textAlign = 'left';
  }
  var tagged = D.list.filter(function(s){ return s.tag && s.type !== 'dots' && !(s.type === 'bar' && cat) }).length;
  if (spec.tags !== false && (tagged <= 4 || spec.tags === true)) D.list.forEach(function(s){
    if (!s.tag || s.type === 'dots') return; var lv = lastOf(s, spec); if (!lv) return;
    var Y = s.axis === 2 ? YB : YA, y = Y(lv[1]); if (y < TOP - 4 || y > TOP + PH + 4) return;
    if (s.type !== 'bar' && !cat) { g.strokeStyle = alpha(s.color, 0.45); g.setLineDash([1, 3]); g.beginPath(); g.moveTo(X(lv[0]), Math.round(y) + 0.5); g.lineTo(L + PW, Math.round(y) + 0.5); g.stroke(); g.setLineDash([]);
      if (spec.focusX != null) { g.beginPath(); g.arc(X(lv[0]), y, 3.2, 0, 6.2832); g.fillStyle = s.color; g.fill() } }
    if (s.type === 'bar' && cat) return;
    tags.push({y: y, text: vf(s, spec, yfa, yfb)(lv[1]), bg: s.colorFn ? s.colorFn(lv[1], lv[2]) : s.color, side: s.axis === 2 ? 'l' : 'r'});
  });
  layoutTags(tags, TOP, PH);
  var near = function(y, side){ return tags.some(function(t){ return t.side === side && Math.abs(t.y - y) < 14 }) };
  ya.v.forEach(function(v, i){ var y = YA(v); if (y < TOP - 2 || y > TOP + PH + 2) return; g.strokeStyle = alpha(K0.text, 0.16); g.beginPath(); g.moveTo(L + PW, Math.round(y) + 0.5); g.lineTo(L + PW + 4, Math.round(y) + 0.5); g.stroke(); if (near(y, 'r')) return; g.fillStyle = K0.faint; g.textAlign = 'left'; g.fillText(ya.lab[i], L + PW + 8, y) });
  if (yb) { g.textAlign = 'right'; yb.v.forEach(function(v, i){ var y = YB(v); if (y < TOP - 2 || y > TOP + PH + 2 || near(y, 'l')) return; g.fillStyle = K0.faint; g.fillText(yb.lab[i], L - 7, y) }); g.textAlign = 'left' }
  drawTags(g, tags, L, PW, K0);
  st.geo.lines = lines; st.geo.bars = bars; st.geo.gw = gw; st.geo.groups = groups;
  updateLegend(st, null);
  if (st.hover) overlay(box);
}
function maxLabel(g, list){ var m = 0; list.forEach(function(c){ m = Math.max(m, g.measureText(String(c)).width) }); return m }
function lastOf(s, spec){
  if (spec && spec.focusX != null && s.x.length) { var k = nearest(s.x, s.y, spec.focusX); return k < 0 ? null : [s.x[k], s.y[k], k] }
  for (var i = s.y.length - 1; i >= 0; i--) if (s.y[i] != null && isFinite(s.y[i]) && s.x[i] != null) return [s.x[i], s.y[i], i];
  return null;
}
function vf(s, spec, yfa, yfb){ return s.fmt || (s.axis === 2 ? spec.v2fmt || yfb : spec.vfmt) || (spec.yfmt ? spec.yfmt : auto) }
function layoutTags(tags, TOP, PH){
  ['r', 'l'].forEach(function(side){
    var list = tags.filter(function(t){ return t.side === side }).sort(function(a, b){ return a.y - b.y });
    for (var i = 1; i < list.length; i++) if (list[i].y - list[i - 1].y < 17) list[i].y = list[i - 1].y + 17;
    for (var j = list.length - 1; j >= 0; j--) { var lim = j === list.length - 1 ? TOP + PH + 6 : list[j + 1].y - 17; if (list[j].y > lim) list[j].y = lim }
  });
}
function drawTags(g, tags, L, PW, K0){
  tags.forEach(function(t){
    var bg = t.dim ? alpha(t.bg, 0.85) : solid(t.bg), fg = light(t.bg) ? '#0b0d10' : '#ffffff';
    g.font = '600 10.5px ' + K0.font;
    if (t.side === 'r') pill(g, t.text, L + PW + 2, t.y, bg, fg, 'left'); else pill(g, t.text, L - 2, t.y, bg, fg, 'right');
    g.font = '11px ' + K0.font;
  });
}

/* ======================= hover ======================= */
function updateLegend(st, idx){
  (st.items || []).forEach(function(it){
    var s = it.s, v = null;
    if (!st.hidden[s.i]) {
      if (idx && idx[s.i] != null) v = s.y[idx[s.i]];
      else if (s.type === 'dots' || (st.spec.cats && st.spec.focusX == null)) v = null;
      else { var lv = lastOf(s, st.spec); v = lv ? lv[1] : null }
    }
    it.v.textContent = v == null ? '' : vf(s, st.spec, st.geo ? st.geo.yfa : auto, st.geo ? st.geo.yfb : auto)(v);
  });
}
function overlay(box){
  var st = box.__ch; if (!st || !st.ov) return;
  var G = st.geo, ov = st.ov, dpr = window.devicePixelRatio || 1, g = ov.getContext('2d'), K0 = theme(), spec = st.spec, tip = st.tip;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, ov.width, ov.height);
  var h = st.hover;
  if (!G || !h || h.x < G.L || h.x > G.L + G.PW || h.y < G.TOP - 4 || h.y > G.TOP + G.PH + 4) { tip.style.display = 'none'; updateLegend(st, null); return }
  g.font = '11px ' + K0.font; g.textBaseline = 'middle';
  var D = G.D, xv, idx = {}, rows = [], header = '', hx = h.x;
  var inv = function(px){ return D.x0 + (px - G.L) / G.PW * (D.x1 - D.x0) };
  if (G.cat) {
    var i = Math.round(inv(h.x)); if (i < 0 || i >= spec.cats.length) { tip.style.display = 'none'; return }
    hx = G.X(i); header = spec.catFull ? spec.catFull(i) : String(spec.cats[i]);
    g.fillStyle = alpha(K0.text, 0.05); g.fillRect(G.X(i - 0.5), G.TOP, G.slot, G.PH);
    D.list.forEach(function(s){ if (s.y[i] != null && isFinite(s.y[i])) idx[s.i] = i });
    xv = i;
  } else if (spec.xmap) {
    var best = null, bd = Infinity;
    D.list.forEach(function(s){ s.x.forEach(function(x, k){ if (s.y[k] == null) return; var d = Math.abs(G.X(x) - h.x); if (d < bd) { bd = d; best = x } }) });
    xv = best;
  } else xv = inv(h.x);
  if (!G.cat) {
    var dots = D.list.filter(function(s){ return s.type === 'dots' });
    if (dots.length) {
      var bp = null, bdd = Infinity;
      dots.forEach(function(s){ var Y = s.axis === 2 ? G.YB : G.YA; s.x.forEach(function(x, k){ var v = s.y[k]; if (v == null) return; var d = Math.hypot(G.X(x) - h.x, Y(v) - h.y); if (d < bdd) { bdd = d; bp = [s, k] } }) });
      if (bp && bdd < 30) idx[bp[0].i] = bp[1];
    }
    var snap = null, sd = Infinity;
    if (spec.scatter) {
      if (bp && bdd < 30) { snap = bp[0].x[bp[1]]; xv = snap }
      else snap = xv;
    }
    D.list.forEach(function(s){
      if (s.type === 'dots' || (spec.scatter && s.x.length < 3)) return;
      var k = nearest(s.x, s.y, xv); if (k < 0) return;
      idx[s.i] = k; var d = Math.abs(G.X(s.x[k]) - h.x); if (!spec.scatter && d < sd) { sd = d; snap = s.x[k] }
    });
    D.list.forEach(function(s){ if (s.type !== 'dots' && idx[s.i] != null && snap != null && Math.abs(G.X(s.x[idx[s.i]]) - G.X(snap)) > Math.max(24, G.slot || 0)) delete idx[s.i] });
    if (snap != null) { hx = spec.scatter && !(bp && bdd < 30) ? h.x : G.X(snap); xv = snap }
    header = G.time ? timeFull(xv, spec) : spec.xfull ? spec.xfull(xv) : (spec.xfmt || auto)(xv);
  }
  g.strokeStyle = alpha(K0.text, 0.35); g.setLineDash([3, 3]);
  g.beginPath(); g.moveTo(Math.round(hx) + 0.5, G.TOP); g.lineTo(Math.round(hx) + 0.5, G.TOP + G.PH); g.stroke();
  var cy = Math.max(G.TOP, Math.min(G.TOP + G.PH, h.y));
  g.beginPath(); g.moveTo(G.L, Math.round(cy) + 0.5); g.lineTo(G.L + G.PW, Math.round(cy) + 0.5); g.stroke(); g.setLineDash([]);
  var yv = D.A[1] - (cy - G.TOP) / G.PH * (D.A[1] - D.A[0]);
  g.font = '600 10.5px ' + K0.font;
  pill(g, G.yfa(yv), G.L + G.PW + 2, cy, K0.line2, K0.text, 'left');
  if (D.B) pill(g, G.yfb(D.B[1] - (cy - G.TOP) / G.PH * (D.B[1] - D.B[0])), G.L - 2, cy, K0.line2, K0.text, 'right');
  if (!spec.noX && header) { var xl = G.time ? timeLabel(xv, spec.intraday ? 'm' : 'd', spec.intraday, null) : header; if (G.time && spec.xunit === 'month') xl = monShort(xv) + ' ' + isoDay(xv).slice(0, 4); var tw = g.measureText(xl).width + 10; pill(g, xl, Math.max(G.L, Math.min(hx - tw / 2, G.L + G.PW - tw)), G.TOP + G.PH + 12, K0.line2, K0.text, 'left') }
  g.font = '11px ' + K0.font;
  D.list.forEach(function(s){
    var k = idx[s.i]; if (k == null) return; var v = s.y[k]; if (v == null || !isFinite(v)) return;
    var Y = s.axis === 2 ? G.YB : G.YA, from = 0;
    if (s.stack) D.list.forEach(function(o){ if (o.stack === s.stack && o.i < s.i && o.y[k] != null && (o.y[k] >= 0) === (v >= 0)) from += o.y[k] });
    var col = s.colorFn ? s.colorFn(v, k) : s.color;
    if (s.type !== 'bar') { var px = G.X(s.x[k]), py = Y(v + from); g.beginPath(); g.arc(px, py, 4.2, 0, 6.2832); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = K0.panel; g.stroke(); g.lineWidth = 1 }
    var main = (s.tipFmt || vf(s, spec, G.yfa, G.yfb))(v), extra = '';
    if (s.raw && s.raw[k] != null) extra = auto(s.raw[k]);
    else if (!G.cat && s.type !== 'bar' && k > 0 && spec.deltas !== false && s.y[k - 1] != null && isFinite(s.y[k - 1]) && s.y[k - 1] !== 0 && !s.flat) {
      var dv = v - s.y[k - 1], dm = /[.,](\d+)/.exec(main.replace(/[^\d.,]/g, '')), dd = dm ? dm[1].length : 0, unit = /%\s*$/.test(main) ? '%' : '';
      extra = (dv > 0 ? '+' : dv < 0 ? '−' : '') + fmt(Math.abs(dv), dd) + unit;
    }
    rows.push({c: col, n: s.name, v: main, e: extra, cls: null});
  });
  if (spec.tip) { var custom = spec.tip(G.cat ? xv : xv, idx); if (custom) { rows = custom.rows || rows; if (custom.header) header = custom.header } }
  updateLegend(st, idx);
  while (tip.firstChild) tip.removeChild(tip.firstChild);
  if (header) tip.appendChild(el('div', 'h', header));
  rows.forEach(function(r){
    var row = el('div', 'r'); var left = el('span');
    if (r.c) { var sw = el('i'); sw.style.background = r.c; left.appendChild(sw) }
    left.appendChild(document.createTextNode(r.n || '')); row.appendChild(left);
    var right = el('b', r.cls || null, r.v); row.appendChild(right);
    if (r.e) row.appendChild(el('small', null, r.e));
    tip.appendChild(row);
  });
  if (!rows.length && !header) { tip.style.display = 'none'; return }
  tip.style.display = 'block';
  var pw = st.plot.clientWidth, tw2 = tip.offsetWidth, th = tip.offsetHeight, tx = hx + 16, ty = h.y - th - 12;
  if (tx + tw2 > G.L + G.PW - 4) tx = hx - tw2 - 16;
  if (tx < 2) tx = Math.min(pw - tw2 - 2, hx + 16);
  if (ty < 2) ty = Math.min(h.y + 16, st.plot.clientHeight - th - 2);
  tip.style.left = Math.max(2, tx) + 'px'; tip.style.top = Math.max(2, ty) + 'px';
}

/* ======================= adapters used by the panels ======================= */
function constant(v){ var a = null; for (var i = 0; i < v.length; i++) { if (v[i] == null) continue; if (a == null) a = v[i]; else if (Math.abs(v[i] - a) > 1e-12 * Math.max(1, Math.abs(a))) return null } return a }
function lines(box, series, opts){
  opts = opts || {};
  var K0 = theme(), hl = [], ser = [], pctf = function(v){ return (v > 0 ? '+' : '') + fmt(v, Math.abs(v) >= 100 ? 0 : 1) + '%' };
  series.forEach(function(s){
    if (!s) return;
    var base = null; for (var i = 0; i < s.v.length && base == null; i++) if (s.v[i] != null && s.v[i] !== 0) base = s.v[i];
    var y = opts.pct ? s.v.map(function(v){ return v == null || base == null ? null : (v / base - 1) * 100 }) : s.v;
    var c = !opts.pct && series.length > 1 ? constant(s.v) : null;
    if (c != null) { hl.push({y: c, color: s.color, dash: s.dash || [4, 4], label: s.name, width: s.width || 1}); return }
    ser.push({name: s.name, color: s.color, x: s.t, y: y, width: s.width, dash: s.dash, raw: opts.pct ? s.v : null, fill: s.fill, axis: s.axis, type: s.type});
  });
  var bands = [];
  if (opts.levels && opts.levels.length === 2) bands.push({y0: opts.levels[0], y1: opts.levels[1], color: alpha(K0.violet, 0.07)});
  (opts.levels || []).forEach(function(v){ hl.push({y: v, color: alpha(K0.text, 0.3), dash: [3, 4], tag: true, scale: false}) });
  var spec = {x: 'time', intraday: !!opts.intraday, series: ser, hl: hl.concat(opts.hl || []), bands: bands, ylo: opts.lo, yhi: opts.hi, noX: !!opts.noDates, yfmt: opts.pct ? pctf : opts.yfmt,
    legend: opts.legend !== false, xunit: opts.xunit, fill: opts.fill, title: opts.title, extremes: opts.extremes, zero: opts.zero, notes: opts.notes, xbands: opts.xbands, vl: opts.vl, yTitle: opts.yTitle};
  if (opts.levels) spec.yfmt = function(v){ return fmt(v, 0) };
  return draw(box, spec);
}
function bars(rows, keys, colors, h, o){
  o = o || {};
  var cats = rows.map(function(r){ return r.label }), stacked = !!o.stack;
  var ser = keys.map(function(k, j){
    var c = colors[j];
    return {name: o.names ? o.names[j] : '', type: 'bar', y: rows.map(function(r){ return r.values[j] }), color: typeof c === 'function' ? theme().blue : c,
      colorFn: typeof c === 'function' ? function(v, i){ return c(v, rows[i]) } : null, stack: stacked ? 's' : null, lfmt: o.lfmt || compactish};
  });
  var spec = {cats: cats, series: ser, legend: !!o.names, barLabels: o.labels !== false, yfmt: o.yfmt || null, hl: o.hl, title: o.title,
    catFull: function(i){ return rows[i].full || rows[i].label },
    tip: function(i){ var r = rows[i]; if (!r) return null; return {header: r.full || r.label, rows: keys.map(function(k, j){ var v = r.values[j]; if (v == null) return null; var c = colors[j]; return {c: typeof c === 'function' ? c(v, r) : c, n: '', v: r.fmt ? r.fmt(v, j) : auto(v)} }).filter(Boolean)} }};
  return sized(h || 140, spec);
}
function compactish(v){ if (v == null) return ''; var a = Math.abs(v); return a >= 1e4 ? compact(v) : fmt(v, a >= 100 ? 0 : a >= 10 ? 1 : 2) }

window.CH = {draw: draw, sized: sized, lines: lines, bars: bars, theme: theme, alpha: alpha, compact: compact, auto: auto, ticks: ticks, fmt: fmt, timeTicks: timeTicks, timeLabel: timeLabel, redraw: paint};
})();
