(function(){
'use strict';
var T = window.TERM, F = window.FN, P = window.PLUS;
if (!T || !F || !P || !P.h || !F.My) return;
var H = P.h, $ = T.$, el = T.el, TX = T.TX, I = T.I, fmt = T.fmt, pct = T.pct, cls = T.cls, store = T.store;
var clear = F.clear, table = F.table, td = F.td, num = F.num, price = F.price, money = F.money;
var C = T.CMDS, LX = H.LX, My = F.My, DAY = 86400;
var stat = H.stat, chips = H.chips, saved = H.saved, keep = H.keep;
function nm(a){ return a ? a[LX] || a[0] : '' }
function isoDay(t){ return new Date(t * 1000).toISOString().slice(0, 10) }
function dayT(d){ return Date.parse(String(d).slice(0, 10) + 'T00:00:00Z') / 1000 }

/* ======================= RPLY · trade past markets ======================= */
var EPISODES = [
  {k: '1987', a: '1987-06-01', b: '1988-06-30', n: ['The 1987 crash (Black Monday)', 'Крах 1987 года (чёрный понедельник)', '1987年股灾（黑色星期一）', 'انهيار 1987 (الاثنين الأسود)']},
  {k: '1990', a: '1990-04-02', b: '1991-03-28', n: ['The 1990 Gulf War bear market', 'Медвежий рынок 1990 года (война в Заливе)', '1990年海湾战争熊市', 'السوق الهابطة في 1990 (حرب الخليج)']},
  {k: '1998', a: '1998-04-01', b: '1999-01-29', n: ['1998: LTCM and the Russian default', '1998: LTCM и дефолт России', '1998年：长期资本管理公司与俄罗斯违约', '1998: صندوق LTCM والتخلف الروسي عن السداد']},
  {k: '2000', a: '2000-01-03', b: '2003-06-30', n: ['The dot-com bust', 'Крах доткомов', '互联网泡沫破裂', 'انفجار فقاعة الإنترنت']},
  {k: '2008', a: '2007-07-02', b: '2009-12-31', n: ['The 2008 financial crisis', 'Финансовый кризис 2008 года', '2008年金融危机', 'الأزمة المالية في 2008']},
  {k: '2011', a: '2011-04-01', b: '2012-02-29', n: ['2011: the US downgrade and the euro crisis', '2011: понижение рейтинга США и кризис евро', '2011年：美国评级下调与欧债危机', '2011: خفض تصنيف أمريكا وأزمة اليورو']},
  {k: '2015', a: '2015-06-01', b: '2016-06-30', n: ['2015–16: China and the oil slump', '2015–16: Китай и обвал нефти', '2015–16年：中国与油价暴跌', '2015–16: الصين وانهيار النفط']},
  {k: '2018', a: '2018-08-01', b: '2019-04-30', n: ['The late-2018 sell-off', 'Распродажа конца 2018 года', '2018年末抛售潮', 'موجة البيع أواخر 2018']},
  {k: '2020', a: '2020-01-02', b: '2020-12-31', n: ['The COVID crash and the rebound', 'Ковидный обвал и отскок', '新冠暴跌与反弹', 'انهيار كوفيد والارتداد']},
  {k: '2022', a: '2021-11-01', b: '2023-06-30', n: ['The 2022 bear market', 'Медвежий рынок 2022 года', '2022年熊市', 'السوق الهابطة في 2022']}
];
var START = 100000, SPREAD = 0.0002, FEE = 0.0002, FEE_MIN = 1, WARM = 60;
var R = {mode: 'crash', sym: '', name: '', bars: null, i: 0, a: 0, b: 0, cash: START, q: 0, trades: [], eq: [], bh: [], speed: 5, timer: null, done: false, ep: null, guess: null, opts: null, rebase: 1, err: ''};
var rec = saved('rp_rec', {n: 0, beat: 0, right: 0, best: null});
function px(i){ return R.bars.c[i] * R.rebase }
function equity(i){ return R.cash + R.q * px(i) }
function calDay(n){ var y = Math.floor(n / 252), m = Math.floor((n % 252) / 21); return TX('rp_cal', y + 1, m + 1, n % 252 % 21 + 1) }
function loadCrash(){
  return F.page('replay.json', 86400).then(function(d){
    var t0 = dayT(d.d0), bars = {t: d.t.map(function(x){ return t0 + x * DAY }), o: d.o, h: d.h, l: d.l, c: d.c};
    var have = EPISODES.filter(function(e){ return bars.t[0] <= dayT(e.a) - WARM * 1.5 * DAY && bars.t[bars.t.length - 1] >= dayT(e.b) });
    if (!have.length) throw new Error(TX('pl_data_wait'));
    var last = store('rp_last'), pool = have.filter(function(e){ return e.k !== last }), ep = (pool.length ? pool : have)[Math.floor(Math.random() * (pool.length || have.length))];
    store('rp_last', ep.k);
    var a = bars.t.findIndex(function(t){ return t >= dayT(ep.a) }), b = -1;
    for (var i = bars.t.length - 1; i >= 0; i--) if (bars.t[i] <= dayT(ep.b)) { b = i; break }
    setup(bars, Math.max(0, a - WARM), a, b, 'S&P 500', ep);
    R.rebase = 100 / bars.c[a];
  });
}
function loadSym(sym){
  sym = F.upSym(sym || 'SPY');
  return F.history(sym, '2y').then(function(h){
    var n = (h.c || []).length;
    if (n < 300) throw new Error(TX('rp_short_hist', sym));
    var bars = {t: h.t, o: h.o || h.c, h: h.h || h.c, l: h.l || h.c, c: h.c};
    var span = 250, a = 40 + Math.floor(Math.random() * Math.max(1, n - span - 41));
    setup(bars, a - 40, a, Math.min(n - 1, a + span), sym, null);
    R.rebase = 1;
  });
}
function setup(bars, w, a, b, name, ep){
  clearInterval(R.timer);
  R.bars = bars; R.i = a; R.a = a; R.b = b; R.w = w; R.name = name; R.ep = ep; R.cash = START; R.q = 0; R.trades = []; R.eq = [START]; R.bh = [START];
  R.done = false; R.guess = null; R.opts = null; R.timer = null; R.err = '';
}
function trade(target){
  if (!R.bars || R.done) return;
  var p = px(R.i), eq = equity(R.i), want = Math.round(target * eq / p * 1000) / 1000, dq = want - R.q;
  if (Math.abs(dq) * p < 1) return;
  var fill = p * (1 + (dq > 0 ? SPREAD : -SPREAD) / 2), fee = Math.max(FEE_MIN, Math.abs(dq) * fill * FEE);
  R.cash -= dq * fill + fee; R.q = want;
  R.trades.push({i: R.i, q: dq, px: fill, fee: fee});
  paint();
}
function step(){
  if (!R.bars || R.done) return;
  if (R.i >= R.b) return finish();
  R.i++;
  R.eq.push(equity(R.i)); R.bh.push(START * px(R.i) / px(R.a));
  if (R.i >= R.b) finish(); else paint();
}
function play(on){
  clearInterval(R.timer); R.timer = null;
  if (on && !R.done) R.timer = setInterval(function(){ if (!F.visible('p-my') || My.state.tab !== 'RPLY') return play(false); step() }, 1000 / R.speed);
  paint();
}
function finish(){
  play(false); R.done = true;
  var ret = R.eq[R.eq.length - 1] / START - 1, bh = R.bh[R.bh.length - 1] / START - 1;
  rec.n++; if (ret > bh) rec.beat++; if (rec.best == null || ret > rec.best) rec.best = ret; keep('rp_rec', rec);
  if (R.ep) {
    var others = EPISODES.filter(function(e){ return e.k !== R.ep.k }).sort(function(){ return Math.random() - 0.5 }).slice(0, 3);
    R.opts = others.concat([R.ep]).sort(function(){ return Math.random() - 0.5 });
  }
  paint();
}
function dd(list){ var pk = -Infinity, m = 0; list.forEach(function(v){ if (v > pk) pk = v; m = Math.min(m, v / pk - 1) }); return m }
function candles(box){
  var wrap = el('div', 'cv'); wrap.style.cssText = 'position:relative;height:max(300px,38vh);flex:none'; box.appendChild(wrap);
  var c = el('canvas'); c.style.cssText = 'width:100%;height:100%;display:block'; wrap.appendChild(c);
  function draw(){
    var W = wrap.clientWidth || 600, Hh = wrap.clientHeight || 300, dpr = window.devicePixelRatio || 1;
    c.width = Math.round(W * dpr); c.height = Math.round(Hh * dpr);
    var g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Hh);
    var K = window.CH.theme(), n = Math.min(140, R.i - R.w + 1), i0 = R.i - n + 1, L = 8, Rr = 58, Tp = 10, Bt = 20, pw = W - L - Rr, ph = Hh - Tp - Bt;
    var lo = Infinity, hi = -Infinity, sma = function(k, i){ if (i - k + 1 < 0) return null; var s = 0; for (var j = i - k + 1; j <= i; j++) s += R.bars.c[j]; return s / k * R.rebase };
    for (var i = i0; i <= R.i; i++) { lo = Math.min(lo, R.bars.l[i] * R.rebase); hi = Math.max(hi, R.bars.h[i] * R.rebase) }
    var pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    var X = function(i){ return L + (i - i0 + 0.5) / n * pw }, Y = function(v){ return Tp + (hi - v) / (hi - lo) * ph }, bw = Math.max(1, pw / n * 0.62);
    g.font = '11px system-ui,-apple-system,Segoe UI,sans-serif'; g.textBaseline = 'middle';
    window.CH.ticks(lo, hi, 5).v.forEach(function(v){ var y = Y(v); g.strokeStyle = K.line; g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke(); g.fillStyle = K.muted; g.fillText(price(v), L + pw + 6, y) });
    if (R.a >= i0) { var xa = X(R.a) - pw / n / 2; g.fillStyle = window.CH.alpha(K.text, 0.05); g.fillRect(L, Tp, xa - L, ph) }
    g.save(); g.beginPath(); g.rect(L, Tp, pw, ph); g.clip();
    for (var j = i0; j <= R.i; j++) {
      var o = R.bars.o[j] * R.rebase, h = R.bars.h[j] * R.rebase, l = R.bars.l[j] * R.rebase, cl = R.bars.c[j] * R.rebase, up = cl >= o, x = X(j);
      g.strokeStyle = g.fillStyle = up ? K.up : K.down; g.beginPath(); g.moveTo(x, Y(h)); g.lineTo(x, Y(l)); g.stroke();
      var y1 = Y(Math.max(o, cl)), y2 = Y(Math.min(o, cl)); g.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    }
    [[20, '#e0b23c'], [50, '#6ea8ff']].forEach(function(m){
      g.strokeStyle = m[1]; g.lineWidth = 1.3; g.beginPath(); var on = false;
      for (var j = i0; j <= R.i; j++) { var v = sma(m[0], j); if (v == null) continue; if (!on) { g.moveTo(X(j), Y(v)); on = true } else g.lineTo(X(j), Y(v)) }
      g.stroke();
    });
    R.trades.forEach(function(tr){
      if (tr.i < i0) return; var x = X(tr.i), y = tr.q > 0 ? Y(R.bars.l[tr.i] * R.rebase) + 9 : Y(R.bars.h[tr.i] * R.rebase) - 9;
      g.fillStyle = tr.q > 0 ? K.up : K.down; g.beginPath();
      if (tr.q > 0) { g.moveTo(x, y - 5); g.lineTo(x - 5, y + 4); g.lineTo(x + 5, y + 4) } else { g.moveTo(x, y + 5); g.lineTo(x - 5, y - 4); g.lineTo(x + 5, y - 4) }
      g.closePath(); g.fill();
    });
    g.restore();
    var last = px(R.i), yl = Y(last); g.fillStyle = K.blue; g.fillRect(L + pw + 2, yl - 8, Rr - 4, 16); g.fillStyle = '#fff'; g.fillText(price(last), L + pw + 6, yl);
    g.fillStyle = K.muted; g.textAlign = 'center';
    [i0, Math.round((i0 + R.i) / 2), R.i].forEach(function(j){ g.fillText(calDay(j - R.w), Math.min(Math.max(X(j), L + 40), L + pw - 40), Hh - 8) });
    g.textAlign = 'left';
    var lg = [['SMA 20', '#e0b23c'], ['SMA 50', '#6ea8ff']], lx = L + 6;
    lg.forEach(function(x){ g.fillStyle = x[1]; g.fillRect(lx, Tp + 4, 10, 3); g.fillStyle = K.muted; g.fillText(x[0], lx + 14, Tp + 6); lx += 70 });
  }
  draw();
  return draw;
}
var drawCandles = null;
function paint(){
  var box = $('my-body');
  if (!box || My.state.tab !== 'RPLY' || !F.visible('p-my')) return;
  if (box.__rp && drawCandles && !R.done && R.bars) { refresh(box); return }
  render(box);
}
function refresh(box){
  drawCandles();
  var s = box.querySelector('.rp-stat'); if (s) s.parentNode.replaceChild(stats(), s);
  var e = box.querySelector('.rp-eq'); if (e) e.parentNode.replaceChild(eqChart(), e);
  var p = box.querySelector('.rp-play'); if (p) p.textContent = R.timer ? '❚❚' : '▶';
}
function stats(){
  var eq = equity(R.i), ret = eq / START - 1, bh = px(R.i) / px(R.a) - 1, expo = R.q * px(R.i) / eq;
  var s = el('div', 'stat rp-stat');
  [[R.ep ? TX('rp_rebased') : R.name, price(px(R.i)) + ' · ' + calDay(R.i - R.w)], [TX('rp_left'), fmt(Math.max(0, R.b - R.i), 0)], [TX('pp_equity'), money(eq)],
   [TX('rp_ret'), pct(ret * 100, 2), cls(ret)], [TX('rp_bh'), pct(bh * 100, 2), cls(bh)], [TX('rp_expo'), num(expo * 100, 0) + '%'], [TX('pp_trades'), fmt(R.trades.length, 0)]]
    .forEach(function(x){ var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', x[2] || null, x[1])); s.appendChild(sp) });
  return s;
}
function eqChart(){
  var t = [], k0 = R.a;
  for (var i = 0; i < R.eq.length; i++) t.push(R.bars.t[k0 + i] || 0);
  var b = el('div', 'blk rp-eq');
  b.appendChild(window.CH.sized(170, {x: 'time', noX: true, legend: true, series: [{type: 'line', name: TX('rp_you'), color: '#e0b23c', x: t, y: R.eq, width: 2},
    {type: 'line', name: TX('rp_bh'), color: '#6ea8ff', x: t, y: R.bh, dash: [5, 4]}], yfmt: function(v){ return money(v) }}));
  return b;
}
function render(box){
  clear(box); box.__rp = true;
  var bar = el('div', 'frm'); box.appendChild(bar);
  chips(bar, [['crash', TX('rp_m_crash')], ['sym', TX('rp_m_sym')]], R.mode, function(v){ R.mode = v; R.bars = null; render(box) });
  if (R.mode === 'sym') {
    var inp = el('input', 't'); inp.value = R.sym || ''; inp.placeholder = TX('ticker'); inp.style.width = '110px'; inp.dataset.k = 'rp-sym'; bar.appendChild(inp);
    inp.onkeydown = function(e){ if (e.key === 'Enter') go.onclick() };
  }
  var go = el('button', 'btn solid', TX(R.bars ? 'rp_new' : 'rp_start')); go.type = 'button'; bar.appendChild(go);
  go.onclick = function(){
    var si = box.querySelector('[data-k=rp-sym]');
    if (R.mode === 'sym') R.sym = F.upSym(si ? si.value : R.sym) || 'SPY';
    play(false); R.bars = null; R.err = '';
    clear(box).appendChild(el('div', 'loading', TX('loading')));
    var p = R.mode === 'sym' ? loadSym(R.sym) : loadCrash();
    p.then(function(){ render(box) }, function(e){ R.err = e && e.message || String(e); render(box) });
  };
  if (rec.n) { var rs = el('div', 'stat'); [[TX('rp_games'), fmt(rec.n, 0)], [TX('rp_beat'), fmt(rec.beat, 0)], rec.best != null ? [TX('rp_best'), pct(rec.best * 100, 1), cls(rec.best)] : null, rec.right ? [TX('rp_named'), fmt(rec.right, 0)] : null]
    .forEach(function(x){ if (!x) return; var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', x[2] || null, x[1])); rs.appendChild(sp) }); box.appendChild(rs) }
  if (R.err) box.appendChild(el('div', 'err', R.err));
  if (!R.bars) return;
  box.appendChild(stats());
  var ctl = el('div', 'frm');
  var b = function(text, fn, cl){ var x = el('button', 'btn' + (cl ? ' ' + cl : ''), text); x.type = 'button'; x.onclick = fn; ctl.appendChild(x); return x };
  if (!R.done) {
    var pl = b(R.timer ? '❚❚' : '▶', function(){ play(!R.timer) }); pl.classList.add('rp-play');
    b(TX('rp_step'), function(){ play(false); step() });
    chips(ctl, [[1, '1×'], [2, '2×'], [5, '5×'], [10, '10×'], [20, '20×']], R.speed, function(v){ R.speed = v; if (R.timer) play(true); else render(box) });
    [[-0.5, '−50%'], [0, '0'], [0.25, '25%'], [0.5, '50%'], [1, '100%']].forEach(function(x){ b(TX('rp_to', x[1]), function(){ trade(x[0]) }, x[0] > 0 ? 'up' : x[0] < 0 ? 'down' : '') });
    b(TX('rp_end'), function(){ while (!R.done) step() });
  }
  box.appendChild(ctl);
  drawCandles = candles(box);
  if (R.done) {
    var ret = R.eq[R.eq.length - 1] / START - 1, bh = R.bh[R.bh.length - 1] / START - 1, res = el('div', 'blk');
    res.appendChild(el('h4', null, TX(ret > bh ? 'rp_won' : 'rp_lost')));
    var s = el('div', 'stat');
    [[TX('rp_ret'), pct(ret * 100, 2), cls(ret)], [TX('rp_bh'), pct(bh * 100, 2), cls(bh)], [TX('rp_dd'), pct(dd(R.eq) * 100, 1)], [TX('rp_dd_bh'), pct(dd(R.bh) * 100, 1)],
     [TX('rp_costs'), money(R.trades.reduce(function(a, x){ return a + x.fee + Math.abs(x.q) * x.px * SPREAD / 2 }, 0))]]
      .forEach(function(x){ var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', x[2] || null, x[1])); s.appendChild(sp) });
    res.appendChild(s);
    if (R.ep && !R.guess) {
      res.appendChild(el('div', 'sec', TX('rp_which')));
      var q = el('div', 'frm'); R.opts.forEach(function(e){ var x = el('button', 'btn', nm(e.n)); x.type = 'button'; x.onclick = function(){ R.guess = e.k; if (e.k === R.ep.k) { rec.right++; keep('rp_rec', rec) } render(box) }; q.appendChild(x) });
      res.appendChild(q);
    } else if (R.ep) {
      res.appendChild(el('div', R.guess === R.ep.k ? 'up' : 'down', TX(R.guess === R.ep.k ? 'rp_right' : 'rp_wrong')));
      res.appendChild(el('div', 'sec', nm(R.ep.n) + ' · ' + F.dmy(isoDay(R.bars.t[R.a])) + ' — ' + F.dmy(isoDay(R.bars.t[R.b]))));
    } else res.appendChild(el('div', 'sec', R.name + ' · ' + F.dmy(isoDay(R.bars.t[R.a])) + ' — ' + F.dmy(isoDay(R.bars.t[R.b]))));
    box.appendChild(res);
  }
  box.appendChild(eqChart());
  if (R.trades.length) {
    var tb = table(F.cols(TX('rp_tr_cols'), [1]));
    R.trades.slice(-20).reverse().forEach(function(x){
      var tr = el('tr'); tr.appendChild(td(calDay(x.i - R.w), 'num')); tr.appendChild(td(TX(x.q > 0 ? 'buy' : 'sell'), 'l ' + (x.q > 0 ? 'up' : 'down')));
      tr.appendChild(td(fmt(Math.abs(x.q), Math.abs(x.q) % 1 ? 3 : 0), 'num')); tr.appendChild(td(price(x.px), 'num')); tr.appendChild(td(money(x.fee), 'num')); tb.body.appendChild(tr);
    });
    var hb = el('div', 'blk'); hb.appendChild(el('h4', null, TX('pp_hist'))); hb.appendChild(tb.t); box.appendChild(hb);
  }
}
My.ext.RPLY = function(box){ render(box) };

/* ======================= LEAG · weekly practice league ======================= */
var L = {d: null, msg: '', p: null, at: 0};
function lgLoad(force){
  if (L.p) return L.p;
  if (!force && L.d && Date.now() - L.at < 30000) return Promise.resolve(L.d);
  L.p = F.api('/api/league' + (I.q ? '?' + I.q : ''), {allowError: true, fresh: true}).then(function(d){ L.d = d || null; L.msg = d ? '' : TX('load_fail') + 'LEAG'; return L.d },
    function(e){ L.msg = e.message || String(e); return L.d }).then(function(d){ L.at = Date.now(); L.p = null; return d });
  return L.p;
}
function lgPost(body){
  return F.api('/api/league' + (I.q ? '?' + I.q : ''), {method: 'POST', body: body, allowError: true}).then(function(d){
    if (d && d.ok === false) throw new Error(d.error || 'error');
    L.d = d; L.at = Date.now(); L.msg = ''; return d;
  });
}
function lgRender(box){
  clear(box);
  if (!T.api()) return box.appendChild(el('div', 'empty', TX('srv_not_set_e')));
  if (!T.hasIdentity()) return box.appendChild(el('div', 'empty', TX('lg_need_tg')));
  if (!L.d) {
    if (L.msg && !L.p) { box.appendChild(el('div', 'err', L.msg)); return }
    box.appendChild(el('div', 'loading', TX('loading')));
    lgLoad().then(function(){ if (My.state.tab === 'LEAG' && F.visible('p-my')) lgRender($('my-body')) });
    return;
  }
  var d = L.d;
  if (L.msg) box.appendChild(el('div', 'err', L.msg));
  if (d.ok === false) { box.appendChild(el('div', 'err', d.error || TX('load_fail'))); return }
  var wk = d.week || {};
  var head = el('div', 'stat');
  [[TX('lg_week'), (wk.start ? F.dmy(wk.start) : '') + ' — ' + (wk.end ? F.dmy(wk.end) : '')], [TX('lg_players'), fmt(d.players || 0, 0)], [TX('lg_start'), money(d.start || START)]]
    .forEach(function(x){ var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', null, x[1])); head.appendChild(sp) });
  box.appendChild(head);
  var me = d.me || {};
  if (!me.joined) {
    var f = el('form', 'frm'), lab = el('label', null, TX('lg_nick')), inp = el('input', 't');
    inp.maxLength = 20; inp.style.width = '160px'; inp.dataset.k = 'lg-nick'; inp.value = me.nick || ''; lab.appendChild(inp); f.appendChild(lab);
    var jb = el('button', 'btn solid', TX('lg_join')); jb.type = 'submit'; f.appendChild(jb);
    f.onsubmit = function(e){ e.preventDefault(); lgPost({op: 'join', nick: inp.value.trim()}).then(function(){ lgRender(box) }, function(err){ L.msg = err.message; lgRender(box) }) };
    box.appendChild(f);
  } else {
    var s = el('div', 'stat');
    [[me.nick, '#' + (me.rank || '—') + ' / ' + fmt(d.players || 0, 0)], [TX('pp_equity'), money(me.eq)], [TX('rp_ret'), pct(me.ret, 2), cls(me.ret)], [TX('pp_cash'), money(me.cash)], [TX('pp_trades'), fmt(me.trades || 0, 0)]]
      .forEach(function(x){ var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', x[2] || null, x[1])); s.appendChild(sp) });
    box.appendChild(s);
    var tf = el('form', 'frm'), ti = el('input', 't'), ta = el('input', 'n');
    ti.placeholder = TX('ticker'); ti.style.width = '100px'; ti.dataset.k = 'lg-s'; ta.placeholder = TX('pp_amt'); ta.style.width = '110px'; ta.dataset.k = 'lg-a';
    tf.appendChild(ti); tf.appendChild(ta);
    var buy = el('button', 'btn solid', TX('buy')), sell = el('button', 'btn', TX('sell')); buy.type = 'submit'; sell.type = 'button';
    tf.appendChild(buy); tf.appendChild(sell);
    var go = function(side){ if (!ti.value.trim() || !ta.value.trim()) { L.msg = TX('pp_need'); return lgRender(box) }
      lgPost({op: 'trade', s: F.upSym(ti.value), amt: ta.value.trim(), side: side}).then(function(){ lgRender(box) }, function(err){ L.msg = err.message; lgRender(box) }) };
    tf.onsubmit = function(e){ e.preventDefault(); go(1) }; sell.onclick = function(){ go(-1) };
    box.appendChild(tf);
    if ((me.pos || []).length) {
      var pt = table(F.cols(TX('pp_cols')));
      me.pos.forEach(function(r){
        var tr = el('tr', 'row'); tr.appendChild(td(r.s, 'l tkc')); tr.appendChild(td(fmt(r.q, r.q % 1 ? 4 : 0), 'num')); tr.appendChild(td(price(r.c), 'num')); tr.appendChild(td(price(r.px), 'num'));
        tr.appendChild(F.chg(r.ch)); tr.appendChild(td(money(r.val), 'num')); tr.appendChild(td(r.pl == null ? '—' : (r.pl >= 0 ? '+' : '') + money(r.pl), 'num ' + cls(r.pl)));
        tr.appendChild(F.chg(r.c ? (r.px / r.c - 1) * 100 : null, 1)); pt.body.appendChild(tr);
      });
      box.appendChild(pt.t);
    }
  }
  var rows = d.table || [];
  if (rows.length) {
    var b1 = el('div', 'blk'); b1.appendChild(el('h4', null, TX('lg_table')));
    var top = rows.slice(0, 20);
    if (top.length > 1 && top.some(function(r){ return Math.abs(r.ret) >= 0.005 })) b1.appendChild(F.svgBars(top.map(function(r){ return {label: r.nick, values: [r.ret], fmt: function(v){ return pct(v, 2) }} }), ['r'], [function(v){ return v >= 0 ? '#2fbf71' : '#ef5350' }], 170, {yfmt: function(v){ return num(v, 1) + '%' }}));
    var tb = table(F.cols(TX('lg_cols'), [1]));
    rows.forEach(function(r){
      var tr = el('tr', r.me ? 'me' : null); tr.appendChild(td(String(r.rank), 'num')); tr.appendChild(td(r.nick, 'l')); tr.appendChild(td(money(r.eq), 'num'));
      tr.appendChild(td(pct(r.ret, 2), 'num ' + cls(r.ret))); tr.appendChild(td(fmt(r.trades || 0, 0), 'num')); tr.appendChild(td(r.top || '', 'l tkc')); tb.body.appendChild(tr);
    });
    b1.appendChild(tb.t); box.appendChild(b1);
  }
  if ((d.season || []).length) {
    var b2 = el('div', 'blk'); b2.appendChild(el('h4', null, TX('lg_season')));
    var sb = table(F.cols(TX('lg_season_cols'), [1]));
    d.season.forEach(function(r, i){
      var tr = el('tr', r.me ? 'me' : null); tr.appendChild(td(String(i + 1), 'num')); tr.appendChild(td(r.nick, 'l')); tr.appendChild(td(fmt(r.pts, 0), 'num'));
      tr.appendChild(td(fmt(r.weeks, 0), 'num')); tr.appendChild(td(fmt(r.wins || 0, 0), 'num')); tr.appendChild(td(pct(r.best, 2), 'num ' + cls(r.best))); sb.body.appendChild(tr);
    });
    b2.appendChild(sb.t); box.appendChild(b2);
  }
  if ((me.past || []).length) {
    var b3 = el('div', 'blk'); b3.appendChild(el('h4', null, TX('lg_record')));
    var rb = table(F.cols(TX('lg_record_cols'), [0]));
    me.past.forEach(function(r){ var tr = el('tr'); tr.appendChild(td(F.dmy(r.start) + ' — ' + F.dmy(r.end), 'l')); tr.appendChild(td('#' + r.rank + ' / ' + r.n, 'num')); tr.appendChild(td(pct(r.ret, 2), 'num ' + cls(r.ret))); tr.appendChild(td(fmt(r.pts, 0), 'num')); rb.body.appendChild(tr) });
    b3.appendChild(rb.t); box.appendChild(b3);
  }
}
My.ext.LEAG = function(box){
  if (T.api() && T.hasIdentity() && (Date.now() - L.at > 30000 || (L.d && L.d.ok === false)))
    lgLoad(true).then(function(){ if (My.state.tab === 'LEAG' && F.visible('p-my')) lgRender($('my-body')) });
  lgRender(box);
};

C.RPLY = function(){ My.open('RPLY') }; C.REPLAY = C.RPLY; C.PANIC = C.RPLY; C['ИСТОРИЯРЫНКА'] = C.RPLY; C['ТРЕНАЖЁР'] = C.RPLY; C['ТРЕНАЖЕР'] = C.RPLY;
C.LEAG = function(){ My.open('LEAG') }; C.LEAGUE = C.LEAG; C['ЛИГА'] = C.LEAG;
window.REPLAY = {state: R, episodes: EPISODES, trade: trade, step: step, finish: finish, equity: equity, setup: setup, league: L};
})();
