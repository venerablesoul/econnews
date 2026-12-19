(function(){
'use strict';
var T = window.TERM, F = window.FN, P = window.PLUS;
if (!T || !F || !P || !P.h) return;
var H = P.h, $ = T.$, el = T.el, TX = T.TX, I = T.I, fmt = T.fmt, pct = T.pct, cls = T.cls;
var clear = F.clear, table = F.table, td = F.td, num = F.num, price = F.price, money = F.money;
var C = T.CMDS, LX = H.LX, DAY = 86400;
var stat = H.stat, chips = H.chips, cv = H.cv, wait = H.wait, xyChart = H.xyChart, saved = H.saved, keep = H.keep;

/* ======================= common ======================= */
function nm(a){ return a ? a[LX] || a[0] : '' }
function upd(d, extra){ $('alt-sub').textContent = [d && d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) : '', extra || ''].filter(Boolean).join(' · ') }
function block(box, title, right){
  var b = el('div', 'blk');
  if (title) { var h = el('h4', null, title); if (right) { var s = el('small', null, ' ' + right); s.style.color = 'var(--faint)'; h.appendChild(s) } b.appendChild(h) }
  box.appendChild(b); return b;
}
function empty(box, k){ box.appendChild(el('div', 'empty', TX(k || 'pl_data_wait'))) }
function dayT(d){ return Date.parse(String(d).slice(0, 10) + 'T00:00:00Z') / 1000 }
function isoDay(t){ return new Date(t * 1000).toISOString().slice(0, 10) }
function addDays(d, n){ return isoDay(dayT(d) + n * DAY) }
var MON_RU = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
function monthLabel(m){ return I.ru ? MON_RU[+m.slice(5, 7) - 1] + ' ' + m.slice(2, 4) : I.my(m + '-15') }
function signed(v, d){ return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), d == null ? 2 : d) }
function pp(v){ return v == null ? '—' : signed(v * 100, 1) + ' ' + TX('ad_pp') }
function out(url, text){ var a = el('a', 'ext', text || '↗'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a }
function capt(n, text){ var s = el('small', null, ' ' + text); s.style.color = 'var(--faint)'; n.appendChild(s); return n }
function svgEl(tag, attrs, parent){ var e = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.keys(attrs).forEach(function(k){ e.setAttribute(k, attrs[k]) }); if (parent) parent.appendChild(e); return e }
function spark(vals, color, w, h){
  w = w || 96; h = h || 22;
  var s = svgEl('svg', {width: w, height: h, viewBox: '0 0 ' + w + ' ' + h}), xs = [], lo = Infinity, hi = -Infinity;
  vals.forEach(function(v, i){ if (v == null || !isFinite(v)) return; xs.push([i, v]); if (v < lo) lo = v; if (v > hi) hi = v });
  if (xs.length < 2) return s;
  var n = vals.length - 1 || 1, span = hi - lo || 1;
  svgEl('polyline', {points: xs.map(function(p){ return (p[0] / n * (w - 2) + 1).toFixed(1) + ',' + (h - 2 - (p[1] - lo) / span * (h - 4)).toFixed(1) }).join(' '),
    fill: 'none', stroke: color || '#6ea8ff', 'stroke-width': 1.4, 'stroke-linejoin': 'round'}, s);
  var last = xs[xs.length - 1];
  svgEl('circle', {cx: (last[0] / n * (w - 2) + 1).toFixed(1), cy: (h - 2 - (last[1] - lo) / span * (h - 4)).toFixed(1), r: 1.8, fill: color || '#6ea8ff'}, s);
  return s;
}
var CITY_XL = {'Boston': ['Бостон', '波士顿', 'بوسطن'], 'Colorado': ['Колорадо', '科罗拉多', 'كولورادو'], 'Dubai': ['Дубай', '迪拜', 'دبي'],
  'Florida': ['Флорида', '佛罗里达', 'فلوريدا'], 'Geneva': ['Женева', '日内瓦', 'جنيف'], 'London': ['Лондон', '伦敦', 'لندن'],
  'Los Angeles': ['Лос-Анджелес', '洛杉矶', 'لوس أنجلوس'], 'New York': ['Нью-Йорк', '纽约', 'نيويورك'], 'Paris': ['Париж', '巴黎', 'باريس'],
  'Silicon Valley': ['Кремниевая долина', '硅谷', 'وادي السيليكون'], 'Texas': ['Техас', '得克萨斯', 'تكساس'], 'Washington': ['Вашингтон', '华盛顿', 'واشنطن'],
  'Zurich': ['Цюрих', '苏黎世', 'زيورخ'], 'Chicago': ['Чикаго', '芝加哥', 'شيكاغو'], 'Las Vegas': ['Лас-Вегас', '拉斯维加斯', 'لاس فيغاس']};
function cityName(c){ var x = CITY_XL[c], k = {ru: 0, zh: 1, ar: 2}[I.lang]; return x && k != null ? x[k] : c || '' }
function usd0(v){ return Math.abs(v) >= 1e6 ? money(v) : '$' + num(Math.round(v), 0) }
function meter(frac, color, label){
  var w = el('div', 'meter'); w.style.cssText = 'position:relative;height:14px;min-width:76px;background:var(--line);border-radius:3px;overflow:hidden;line-height:14px;text-align:left';
  var f = el('div'); f.style.cssText = 'position:absolute;left:0;top:0;bottom:0;width:' + Math.max(0, Math.min(100, frac * 100)).toFixed(1) + '%;background:' + (color || '#6ea8ff') + ';opacity:.85';
  w.appendChild(f);
  if (label != null) { var t = el('span', null, label); t.style.cssText = 'position:absolute;left:0;top:0;padding:0 5px;font-size:11px;line-height:14px;color:#fff;text-shadow:0 0 3px rgba(0,0,0,.8);font-variant-numeric:tabular-nums;white-space:nowrap'; w.appendChild(t) }
  return w;
}
function tdNode(node, cl){ var c = el('td', cl || null); c.appendChild(node); return c }
function clickRow(tr, fn){ tr.style.cursor = 'pointer'; tr.onclick = fn; return tr }
function search(box, value, ph, onGo){
  var f = el('form', 'frm'), i = el('input', 't'); i.value = value || ''; i.placeholder = ph; i.style.width = '200px'; i.dataset.k = 'alt-q';
  f.appendChild(i); f.onsubmit = function(e){ e.preventDefault(); onGo(i.value.trim()) };
  i.addEventListener('input', function(){ clearTimeout(i._t); i._t = setTimeout(function(){ onGo(i.value.trim()) }, 350) });
  box.appendChild(f); return f;
}
function openSym(s){ if (s) T.runSymbol(s) }
function timeBars(box, h, series, o){
  o = o || {};
  var sp = {x: 'time', series: series, yfmt: o.yf, y2fmt: o.y2f, legend: true, zero: o.zero !== false, hl: o.hl, title: o.title};
  var c = window.CH.sized(h, sp); box.appendChild(c); return c;
}
function safe(box, st, seq, fn){ return function(d){ if (st.seq !== seq) return; clear(box); try { fn(d) } catch(e){ console.error(e); F.errBox(box, e) } } }
function fail(box, st, seq){ return function(){ if (st.seq === seq) { clear(box); empty(box) } } }

/* ======================= GOVC · US government contracts ======================= */
var govc = saved('ad_govc', {days: 30, only: 'all', q: '', sk: 'a', sd: -1});
function drawGovc(box, st, seq){
  wait(box);
  F.page('govc.json', 900).then(safe(box, st, seq, function(d){
    var all = (d && d.actions) || [];
    upd(d, d && d.source);
    if (!all.length) return empty(box);
    if (st.arg) { govc.q = st.arg; st.arg = '' }
    var to = d.to || all[0].d, from = addDays(to, -govc.days), q = (govc.q || '').toLowerCase();
    var bar = el('div', 'frm'); box.appendChild(bar);
    chips(bar, [[7, '7D'], [30, '30D'], [45, '45D']], govc.days, function(v){ govc.days = v; keep('ad_govc', govc); drawGovc(clear(box), st, seq) });
    chips(bar, [['all', TX('ad_all')], ['listed', TX('ad_listed_only')]], govc.only, function(v){ govc.only = v; keep('ad_govc', govc); drawGovc(clear(box), st, seq) });
    search(bar, govc.q, TX('ad_govc_ph'), function(v){ if (v === govc.q) return; govc.q = v; keep('ad_govc', govc); paint() });
    var body = el('div'); box.appendChild(body);
    function paint(){
      clear(body);
      q = (govc.q || '').toLowerCase();
      var rows = all.filter(function(x){
        return x.d > from && x.d <= to && (govc.only === 'all' || x.tk) && (!q || (x.r + ' ' + (x.tk || '') + ' ' + x.ag + ' ' + (x.sub || '') + ' ' + (x.desc || '') + ' ' + (x.id || '')).toLowerCase().indexOf(q) >= 0);
      });
      if (!rows.length) return empty(body, 'ad_none');
      var sum = 0, listed = 0, big = rows[0], byR = {}, byA = {}, byD = {};
      rows.forEach(function(x){
        sum += x.a; if (x.tk) listed += x.a; if (x.a > big.a) big = x;
        var r = byR[x.r] || (byR[x.r] = {r: x.r, tk: x.tk, a: 0, n: 0, big: 0, ag: {}, last: ''});
        r.a += x.a; r.n++; r.big = Math.max(r.big, x.a); r.ag[x.ag] = (r.ag[x.ag] || 0) + x.a; if (x.d > r.last) r.last = x.d;
        var g = byA[x.ag] || (byA[x.ag] = {ag: x.ag, a: 0, n: 0, big: 0, sub: {}});
        g.a += x.a; g.n++; g.big = Math.max(g.big, x.a); if (x.sub) g.sub[x.sub] = (g.sub[x.sub] || 0) + x.a;
        byD[x.d] = (byD[x.d] || 0) + x.a;
      });
      var recips = Object.keys(byR).map(function(k){ return byR[k] }), agencies = Object.keys(byA).map(function(k){ return byA[k] }).sort(function(a, b){ return b.a - a.a });
      stat(body, [[TX('ad_obl'), money(sum)], [TX('ad_actions'), fmt(rows.length, 0)], [TX('ad_recips'), fmt(recips.length, 0)],
        govc.only === 'all' ? [TX('ad_to_listed'), money(listed) + ' · ' + num(listed / sum * 100, 1) + '%'] : null,
        [TX('ad_largest'), money(big.a) + ' · ' + big.r]]);
      var t = [], v = [], cum = [], run = 0;
      for (var dd = addDays(from, 1); dd <= to; dd = addDays(dd, 1)) { t.push(dayT(dd)); v.push(byD[dd] || 0); run += byD[dd] || 0; cum.push(run) }
      var b1 = block(body, TX('ad_daily_obl'));
      timeBars(b1, 200, [{type: 'bar', name: TX('ad_daily'), color: '#6ea8ff', x: t, y: v}, {type: 'line', name: TX('ad_cum'), color: '#e0b23c', x: t, y: cum, axis: 'y2'}], {yf: money, y2f: money});
      var b2 = block(body, TX('ad_by_agency')), tA = table(F.cols(TX('ad_agency_cols'), [0, 4]));
      agencies.slice(0, 12).forEach(function(g){
        var subs = Object.keys(g.sub).sort(function(a, b){ return g.sub[b] - g.sub[a] }).slice(0, 2);
        var tr = clickRow(el('tr', 'row'), function(){ govc.q = g.ag; keep('ad_govc', govc); drawGovc(clear(box), st, seq) });
        tr.appendChild(td(g.ag, 'l')); tr.appendChild(td(money(g.a), 'num')); tr.appendChild(tdNode(meter(g.a / agencies[0].a, '#6ea8ff', num(g.a / sum * 100, 1) + '%')));
        tr.appendChild(td(fmt(g.n, 0), 'num')); tr.appendChild(td(subs.join(' · '), 'l')); tA.body.appendChild(tr);
      });
      b2.appendChild(tA.t);
      var b3 = block(body, TX('ad_by_recipient')), head = TX('ad_recip_cols');
      var cols = [{t: head[0], k: 'tk', l: 1}, {t: head[1], l: 1}, {t: head[2], k: 'a'}, {t: head[3]}, {t: head[4], k: 'n'}, {t: head[5], k: 'big'}, {t: head[6], l: 1}, {t: head[7], k: 'last'}];
      var tR = table(cols.map(function(c){ return {t: c.t, k: c.k, sort: c.k && c.k !== 'tk' ? 1 : 0, l: c.l} }), {sortKey: govc.sk, sortDir: govc.sd,
        onSort: function(k){ if (govc.sk === k) govc.sd = -govc.sd; else { govc.sk = k; govc.sd = -1 } keep('ad_govc', govc); paint() }});
      recips.sort(function(a, b){ var x = a[govc.sk], y = b[govc.sk]; return (x < y ? -1 : x > y ? 1 : 0) * govc.sd });
      recips.slice(0, 40).forEach(function(r){
        var tr = el('tr', 'row'), main = Object.keys(r.ag).sort(function(a, b){ return r.ag[b] - r.ag[a] })[0];
        var tk = td(r.tk || '', 'l tkc'); if (r.tk) clickRow(tk, function(e){ e.stopPropagation(); openSym(r.tk) });
        tr.appendChild(tk); tr.appendChild(td(r.r, 'l')); tr.appendChild(td(money(r.a), 'num')); tr.appendChild(td(num(r.a / sum * 100, 1) + '%', 'num'));
        tr.appendChild(td(fmt(r.n, 0), 'num')); tr.appendChild(td(money(r.big), 'num')); tr.appendChild(td(main || '', 'l')); tr.appendChild(td(F.dmy(r.last), 'num'));
        clickRow(tr, function(){ govc.q = r.r; keep('ad_govc', govc); drawGovc(clear(box), st, seq) }); tR.body.appendChild(tr);
      });
      b3.appendChild(tR.t);
      var b4 = block(body, TX('ad_largest_actions')), tL = table(F.cols(TX('ad_action_cols'), [1, 2, 3]));
      rows.slice().sort(function(a, b){ return b.a - a.a }).slice(0, 30).forEach(function(x){
        var tr = el('tr'), who = td(x.r, 'l'); if (x.tk) { var k = el('b', 'tkc', ' ' + x.tk); k.style.cursor = 'pointer'; k.onclick = function(){ openSym(x.tk) }; who.appendChild(k) }
        var what = td(x.desc || x.type || '', 'l'); what.style.maxWidth = '420px'; what.style.whiteSpace = 'normal';
        if (x.u) { what.appendChild(document.createTextNode(' ')); what.appendChild(out('https://www.usaspending.gov/award/' + encodeURIComponent(x.u))) }
        tr.appendChild(td(F.dmy(x.d), 'num')); tr.appendChild(who); tr.appendChild(capt(td(x.ag, 'l'), x.sub || '')); tr.appendChild(what); tr.appendChild(td(money(x.a), 'num'));
        tL.body.appendChild(tr);
      });
      b4.appendChild(tL.t);
    }
    paint();
  })).catch(fail(box, st, seq));
}

/* ======================= PRED · prediction markets ======================= */
var PRED_CAT = [['fed', 'ad_c_fed'], ['prices', 'ad_c_prices'], ['growth', 'ad_c_growth'], ['jobs', 'ad_c_jobs'], ['economy', 'ad_c_economy']];
var pred = saved('ad_pred', {cat: 'all', src: 'all'});
function drawPred(box, st, seq){
  wait(box);
  F.page('pred.json', 600).then(safe(box, st, seq, function(d){
    var all = (d && d.events) || [];
    upd(d, d && d.source);
    if (!all.length) return empty(box);
    var cats = PRED_CAT.filter(function(c){ return all.some(function(e){ return e.cat === c[0] }) });
    var bar = el('div', 'frm'); box.appendChild(bar);
    chips(bar, [['all', TX('ad_all')]].concat(cats.map(function(c){ return [c[0], TX(c[1])] })), pred.cat, function(v){ pred.cat = v; keep('ad_pred', pred); drawPred(clear(box), st, seq) });
    var srcs = ['Kalshi', 'Polymarket'].filter(function(s){ return all.some(function(e){ return e.src === s }) });
    if (srcs.length > 1) chips(bar, [['all', TX('ad_all')]].concat(srcs.map(function(s){ return [s, s] })), pred.src, function(v){ pred.src = v; keep('ad_pred', pred); drawPred(clear(box), st, seq) });
    var q = String(st.arg || '').toLowerCase();
    var list = all.filter(function(e){ return (pred.cat === 'all' || e.cat === pred.cat) && (pred.src === 'all' || e.src === pred.src) && (!q || (e.t + ' ' + e.o.map(function(o){ return o.n }).join(' ')).toLowerCase().indexOf(q) >= 0) });
    if (!list.length) return empty(box, 'ad_none');
    var grid = el('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:10px'; box.appendChild(grid);
    list.forEach(function(e){
      var b = el('div', 'blk'); b.style.margin = '0';
      var h = el('h4', null, e.t); if (e.u) { h.appendChild(document.createTextNode(' ')); h.appendChild(out(e.u)) } b.appendChild(h);
      var meta = [e.src, e.end ? TX('ad_closes', F.dmy(e.end.slice(0, 10))) : '', e.v24 != null ? TX('ad_vol24', usd0(e.v24)) : '', e.vol != null ? TX('ad_vol_all', usd0(e.vol)) : ''].filter(Boolean).join(' · ');
      var m = el('div', 'sub', meta); m.style.cssText = 'color:var(--faint);font-size:12px;margin:-2px 0 6px'; b.appendChild(m);
      var tb = table(F.cols(TX('ad_pred_cols'), [0]));
      var top = e.o[0] ? e.o[0].p : 1;
      e.o.forEach(function(o){
        var tr = el('tr'); tr.appendChild(td(o.n, 'l'));
        tr.appendChild(tdNode(meter(o.p / Math.max(top, 0.01), o === e.o[0] ? '#2fbf71' : '#6ea8ff', num(o.p * 100, o.p < 0.1 ? 1 : 0) + '%')));
        tr.appendChild(td(o.ch == null ? '—' : pp(o.ch), 'num ' + cls(o.ch)));
        tr.appendChild(td(o.v24 == null ? '—' : usd0(o.v24), 'num'));
        tb.body.appendChild(tr);
      });
      b.appendChild(tb.t);
      if (e.more) b.appendChild(el('div', 'sub', TX('ad_more_outcomes', e.more)));
      grid.appendChild(b);
    });
  })).catch(fail(box, st, seq));
}

/* ======================= COT · futures positioning (CFTC) ======================= */
var COT_GRP = [['eq', 'ad_g_eq'], ['rates', 'ad_g_rates'], ['fx', 'ad_g_fx'], ['crypto', 'ad_g_crypto'], ['energy', 'ad_g_energy'], ['metals', 'ad_g_metals'], ['ags', 'ad_g_ags']];
var cotS = saved('ad_cot', {k: 'ES', grp: 'all'});
function cotHeat(p){ return p == null ? null : F.heat ? F.heat(p - 50, 50) : null }
function drawCot(box, st, seq){
  wait(box);
  F.page('cot.json', 3600).then(safe(box, st, seq, function(d){
    var ms = (d && d.markets) || [], by = {};
    upd(d, (d && d.source) + (d && d.asof ? ' · ' + TX('ad_asof', F.dmy(d.asof)) : ''));
    if (!ms.length) return empty(box);
    ms.forEach(function(m){ by[m.k] = m });
    var a = String(st.arg || '').toUpperCase().trim();
    if (a) { var hit = by[a] || ms.filter(function(m){ return m.n.some(function(n){ return n.toUpperCase().indexOf(a) >= 0 }) })[0]; if (hit) { cotS.k = hit.k; keep('ad_cot', cotS) } st.arg = '' }
    if (!by[cotS.k]) cotS.k = ms[0].k;
    var bar = el('div', 'frm'); box.appendChild(bar);
    chips(bar, [['all', TX('ad_all')]].concat(COT_GRP.filter(function(g){ return ms.some(function(m){ return m.g === g[0] }) }).map(function(g){ return [g[0], TX(g[1])] })), cotS.grp, function(v){ cotS.grp = v; keep('ad_cot', cotS); drawCot(clear(box), st, seq) });
    var s = by[cotS.k], fin = s.ds === 'tff';
    stat(box, [[nm(s.n), fmt(s.net, 0) + ' · ' + F.dmy(s.d)], [TX('ad_wk_change'), signed(s.ch, 0), cls(s.ch)], [TX('ad_pct_oi'), num(s.pct_oi, 1) + '%'],
      [TX('ad_pctile3'), s.p3 == null ? '—' : num(s.p3, 0)], [TX('ad_cot_index'), s.idx == null ? '—' : num(s.idx, 0)], [TX('ad_oi'), fmt(s.oi, 0) + ' (' + signed(s.oich, 0) + ')']]);
    var h = s.h || [], t = h.map(function(r){ return dayT(r[0]) });
    var b1 = block(box, nm(s.n), TX(fin ? 'ad_lev_funds' : 'ad_managed_money'));
    timeBars(b1, 220, [{type: 'line', name: TX(fin ? 'ad_lev_funds' : 'ad_managed_money'), color: '#e0b23c', x: t, y: h.map(function(r){ return r[1] }), width: 2},
      {type: 'line', name: TX(fin ? 'ad_asset_mgr' : 'ad_producers'), color: '#6ea8ff', x: t, y: h.map(function(r){ return r[3] }), width: 1.4},
      {type: 'bar', name: TX('ad_oi'), color: 'rgba(139,149,167,.35)', x: t, y: h.map(function(r){ return r[2] }), axis: 'y2'}],
      {zero: true, yf: function(v){ return window.CH.compact(v) }, y2f: function(v){ return window.CH.compact(v) },
        hl: [{y: s.hi, color: 'rgba(47,191,113,.5)', dash: [3, 4], label: TX('ad_3y_high')}, {y: s.lo, color: 'rgba(239,83,80,.5)', dash: [3, 4], label: TX('ad_3y_low')}]});
    var head = TX('ad_cot_cols'), tb = table(F.cols(head, [0]));
    COT_GRP.forEach(function(g){
      if (cotS.grp !== 'all' && cotS.grp !== g[0]) return;
      var part = ms.filter(function(m){ return m.g === g[0] }); if (!part.length) return;
      H.grpRow(tb, TX(g[1]), head.length);
      part.forEach(function(m){
        var tr = clickRow(el('tr', 'row' + (m.k === cotS.k ? ' me' : '')), function(){ cotS.k = m.k; keep('ad_cot', cotS); drawCot(clear(box), st, seq) });
        tr.appendChild(capt(td(nm(m.n), 'l'), m.k)); tr.appendChild(td(fmt(m.net, 0), 'num ' + cls(m.net))); tr.appendChild(td(signed(m.ch, 0), 'num ' + cls(m.ch)));
        tr.appendChild(td(num(m.pct_oi, 1) + '%', 'num'));
        var p3 = td(m.p3 == null ? '—' : num(m.p3, 0), 'num'); var hb = cotHeat(m.p3); if (hb) { p3.style.background = hb; p3.style.color = '#e6eaf0' } tr.appendChild(p3);
        tr.appendChild(td(m.p1 == null ? '—' : num(m.p1, 0), 'num'));
        tr.appendChild(td(fmt(m.oth, 0), 'num ' + cls(m.oth))); tr.appendChild(td(fmt(m.oi, 0), 'num'));
        tr.appendChild(tdNode(spark((m.h || []).slice(-52).map(function(r){ return r[1] }), m.net >= 0 ? '#2fbf71' : '#ef5350')));
        tr.appendChild(td(F.dmy(m.d), 'num'));
        tb.body.appendChild(tr);
      });
    });
    block(box, TX('ad_cot_table')).appendChild(tb.t);
  })).catch(fail(box, st, seq));
}

/* ======================= SHRT · short sale volume (FINRA) ======================= */
var shrt = saved('ad_shrt', {view: 'w', s: 'SPY', sk: 'tv', sd: -1});
function fdate(d){ return d && d.length === 8 ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) : d }
function drawShrt(box, st, seq){
  wait(box);
  F.page('shortvol.json', 1800).then(safe(box, st, seq, function(d){
    var rows = (d && d.rows) || [], dates = (d && d.dates || []).map(fdate);
    upd(d, 'FINRA · ' + (d && d.date ? F.dmy(fdate(d.date)) : ''));
    if (!rows.length) return empty(box);
    var by = {}; rows.forEach(function(r){ by[r.s] = r });
    var a = F.upSym(st.arg || ''); if (a && by[a]) { shrt.s = a; keep('ad_shrt', shrt) } st.arg = '';
    if (!by[shrt.s]) shrt.s = by.SPY ? 'SPY' : rows[0].s;
    var bar = el('div', 'frm'); box.appendChild(bar);
    chips(bar, [['w', TX('ad_sv_watch')], ['tv', TX('ad_sv_active')], ['r', TX('ad_sv_high')], ['dz', TX('ad_sv_jump')]], shrt.view, function(v){ shrt.view = v; keep('ad_shrt', shrt); drawShrt(clear(box), st, seq) });
    var sv = 0, tv = 0; rows.forEach(function(r){ sv += r.sv; tv += r.tv });
    var s = by[shrt.s];
    stat(box, [[TX('ad_sv_all'), num(sv / tv * 100, 1) + '%'], [s.s, num(s.r, 1) + '% · ' + TX('ad_sv_avg20') + ' ' + (s.r20 == null ? '—' : num(s.r20, 1) + '%')],
      [TX('ad_sv_change'), s.dz == null ? '—' : signed(s.dz, 1) + ' ' + TX('ad_pp'), cls(s.dz)], [TX('ad_sv_vol'), fmt(s.tv, 0)]]);
    var t = dates.map(dayT), avg = s.h.map(function(_, i){ var w = s.h.slice(Math.max(0, i - 20), i).filter(function(x){ return x != null }); return w.length ? w.reduce(function(a, b){ return a + b }, 0) / w.length : null });
    var b1 = block(box, s.s, TX('ad_sv_share'));
    timeBars(b1, 200, [{type: 'line', name: TX('ad_sv_share'), color: '#e0b23c', x: t, y: s.h, width: 2}, {type: 'line', name: TX('ad_sv_avg20'), color: '#6ea8ff', x: t, y: avg, dash: [5, 4]}],
      {zero: false, yf: function(v){ return num(v, 0) + '%' }});
    var list = rows.slice();
    if (shrt.view === 'w') list = list.filter(function(r){ return r.w });
    else if (shrt.view === 'tv') list = list.slice(0, 60);
    else if (shrt.view === 'r') list = list.filter(function(r){ return r.tv >= 2e6 }).sort(function(a, b){ return b.r - a.r }).slice(0, 60);
    else list = list.filter(function(r){ return r.tv >= 1e6 && r.dz != null }).sort(function(a, b){ return b.dz - a.dz }).slice(0, 60);
    if (shrt.view === 'w') list.sort(function(a, b){ var x = a[shrt.sk], y = b[shrt.sk]; if (x == null) return 1; if (y == null) return -1; return (x - y) * shrt.sd });
    var head = TX('ad_sv_cols'), keys = [null, 'sv', 'tv', 'r', 'r20', 'dz', null];
    var tb = table(head.map(function(h, i){ return {t: h, k: keys[i], sort: shrt.view === 'w' && keys[i] ? 1 : 0, l: i === 0} }), shrt.view === 'w' ? {sortKey: shrt.sk, sortDir: shrt.sd,
      onSort: function(k){ if (shrt.sk === k) shrt.sd = -shrt.sd; else { shrt.sk = k; shrt.sd = -1 } keep('ad_shrt', shrt); drawShrt(clear(box), st, seq) }} : {});
    list.forEach(function(r){
      var tr = clickRow(el('tr', 'row' + (r.s === shrt.s ? ' me' : '')), function(){ shrt.s = r.s; keep('ad_shrt', shrt); drawShrt(clear(box), st, seq) });
      tr.appendChild(td(r.s, 'l tkc')); tr.appendChild(td(fmt(r.sv, 0), 'num')); tr.appendChild(td(fmt(r.tv, 0), 'num'));
      tr.appendChild(td(num(r.r, 1) + '%', 'num')); tr.appendChild(td(r.r20 == null ? '—' : num(r.r20, 1) + '%', 'num'));
      tr.appendChild(td(r.dz == null ? '—' : signed(r.dz, 1), 'num ' + cls(r.dz))); tr.appendChild(tdNode(spark(r.h, r.dz > 0 ? '#ef5350' : '#2fbf71')));
      tb.body.appendChild(tr);
    });
    block(box, TX('ad_sv_list')).appendChild(tb.t);
  })).catch(fail(box, st, seq));
}

/* ======================= ATTN · attention (Wikipedia pageviews) ======================= */
var ATTN_GRP = [['macro', 'ad_t_macro'], ['jobs', 'ad_t_jobs'], ['policy', 'ad_t_policy'], ['markets', 'ad_t_markets'], ['stress', 'ad_t_stress'], ['assets', 'ad_t_assets']];
var attn = saved('ad_attn', {k: 'Recession', grp: 'all'});
function topicSeries(x){ var t0 = dayT(x.h0); return {t: x.h.map(function(_, i){ return t0 + i * DAY }), v: x.h} }
function drawAttn(box, st, seq){
  wait(box);
  F.page('attention.json', 3600).then(safe(box, st, seq, function(d){
    var ts = (d && d.topics) || [], by = {};
    upd(d, 'Wikimedia');
    if (!ts.length) return empty(box);
    ts.forEach(function(x){ by[x.k] = x });
    var a = String(st.arg || '').toLowerCase(); if (a) { var hit = ts.filter(function(x){ return x.n.some(function(n){ return n.toLowerCase().indexOf(a) >= 0 }) || x.k.toLowerCase().indexOf(a) >= 0 })[0]; if (hit) { attn.k = hit.k; keep('ad_attn', attn) } st.arg = '' }
    if (!by[attn.k]) attn.k = ts[0].k;
    var bar = el('div', 'frm'); box.appendChild(bar);
    chips(bar, [['all', TX('ad_all')]].concat(ATTN_GRP.map(function(g){ return [g[0], TX(g[1])] })), attn.grp, function(v){ attn.grp = v; keep('ad_attn', attn); drawAttn(clear(box), st, seq) });
    var x = by[attn.k], hot = ts.slice().sort(function(a, b){ return (b.x || 0) - (a.x || 0) })[0];
    stat(box, [[nm(x.n), fmt(x.v, 0) + ' · ' + F.dmy(x.d)], [TX('ad_at_normal'), x.med == null ? '—' : fmt(x.med, 0)], [TX('ad_at_x'), x.x == null ? '—' : '×' + num(x.x, 1), cls(x.x == null ? null : x.x - 1)],
      [TX('ad_at_peak'), fmt(x.pk, 0) + ' · ' + F.dmy(x.pkd)], hot && hot.k !== x.k ? [TX('ad_at_hottest'), nm(hot.n) + ' ×' + num(hot.x, 1)] : null]);
    var s = topicSeries(x), w7 = s.v.map(function(_, i){ var w = s.v.slice(Math.max(0, i - 6), i + 1).filter(function(v){ return v != null }); return w.length ? w.reduce(function(p, q){ return p + q }, 0) / w.length : null });
    var b1 = block(box, nm(x.n));
    timeBars(b1, 220, [{type: 'bar', name: TX('ad_at_daily'), color: 'rgba(110,168,255,.55)', x: s.t, y: s.v}, {type: 'line', name: TX('ad_at_w7'), color: '#e0b23c', x: s.t, y: w7, width: 2}],
      {yf: function(v){ return window.CH.compact(v) }, hl: x.med ? [{y: x.med, color: 'rgba(230,234,240,.45)', dash: [3, 4], label: TX('ad_at_normal')}] : null});
    var head = TX('ad_at_cols'), tb = table(F.cols(head, [0]));
    ts.filter(function(t){ return attn.grp === 'all' || t.g === attn.grp }).sort(function(a, b){ return (b.x || 0) - (a.x || 0) }).forEach(function(t){
      var tr = clickRow(el('tr', 'row' + (t.k === attn.k ? ' me' : '')), function(){ attn.k = t.k; keep('ad_attn', attn); drawAttn(clear(box), st, seq) });
      tr.appendChild(td(nm(t.n), 'l')); tr.appendChild(td(fmt(t.v, 0), 'num')); tr.appendChild(td(fmt(t.w7, 0), 'num')); tr.appendChild(td(t.med == null ? '—' : fmt(t.med, 0), 'num'));
      var xc = td(t.x == null ? '—' : '×' + num(t.x, 1), 'num'); var hb = t.x == null ? null : F.heat ? F.heat(-Math.log(t.x) * 60, 50) : null; if (hb) { xc.style.background = hb; xc.style.color = '#e6eaf0' } tr.appendChild(xc);
      tr.appendChild(td(t.x7 == null ? '—' : '×' + num(t.x7, 1), 'num'));
      tr.appendChild(td(fmt(t.pk, 0) + ' · ' + F.dmy(t.pkd), 'num')); tr.appendChild(tdNode(spark(t.h.slice(-90), (t.x || 0) >= 1.5 ? '#ef5350' : '#6ea8ff')));
      tb.body.appendChild(tr);
    });
    block(box, TX('ad_at_list')).appendChild(tb.t);
  })).catch(fail(box, st, seq));
}

/* ======================= TSA · US air travel ======================= */
function drawTsa(box, st, seq){
  wait(box);
  F.page('tsa.json', 3600).then(safe(box, st, seq, function(d){
    var days = (d && d.days) || [], by = {};
    upd(d, 'TSA' + (d && d.via && d.via !== 'tsa.gov' ? ' · ' + d.via : ''));
    if (days.length < 8) return empty(box);
    days.forEach(function(x){ by[x[0]] = x[1] });
    var last = days[days.length - 1][0], ly = function(dd){ return by[addDays(dd, -364)] };
    var avg = function(dd, n, f){ var s = 0, k = 0; for (var i = 0; i < n; i++) { var v = (f || function(x){ return by[x] })(addDays(dd, -i)); if (v == null) return null; s += v; k++ } return k ? s / k : null };
    var a7 = avg(last, 7), l7 = avg(last, 7, ly), y0 = last.slice(0, 4) + '-01-01', ytd = 0, ytdL = 0, okL = true;
    for (var dd = y0; dd <= last; dd = addDays(dd, 1)) { if (by[dd] != null) ytd += by[dd]; var q = ly(dd); if (q == null) okL = false; else ytdL += q }
    stat(box, [[F.dmy(last), fmt(by[last], 0)], [TX('ad_ts_vs_ly'), ly(last) ? pct((by[last] / ly(last) - 1) * 100, 1) : '—', ly(last) ? cls(by[last] - ly(last)) : null],
      [TX('ad_ts_7d'), a7 == null ? '—' : fmt(a7, 0)], [TX('ad_ts_7d_ly'), a7 && l7 ? pct((a7 / l7 - 1) * 100, 1) : '—', a7 && l7 ? cls(a7 - l7) : null],
      [TX('ad_ts_ytd'), money(ytd, '') + (okL && ytdL ? ' · ' + pct((ytd / ytdL - 1) * 100, 1) : ''), okL && ytdL ? cls(ytd - ytdL) : null]]);
    var t = [], cur = [], prev = [];
    for (var i = 179; i >= 0; i--) { var x = addDays(last, -i); t.push(dayT(x)); cur.push(avg(x, 7)); prev.push(avg(x, 7, ly)) }
    var b1 = block(box, TX('ad_ts_chart'));
    timeBars(b1, 220, [{type: 'line', name: TX('ad_ts_this'), color: '#e0b23c', x: t, y: cur, width: 2}, {type: 'line', name: TX('ad_ts_last'), color: '#6ea8ff', x: t, y: prev, dash: [5, 4]}],
      {zero: false, yf: function(v){ return window.CH.compact(v) }});
    var mo = [];
    days.forEach(function(x){ var m = x[0].slice(0, 7); if (mo.indexOf(m) < 0) mo.push(m) });
    var mavg = function(m, upto){ var s = 0, n = 0; days.forEach(function(x){ if (x[0].slice(0, 7) === m && (!upto || +x[0].slice(8) <= upto)) { s += x[1]; n++ } }); return n ? s / n : null };
    var rows = mo.slice(-13).map(function(m){
      var p = (+m.slice(0, 4) - 1) + m.slice(4), cur = m === last.slice(0, 7), n = days.filter(function(x){ return x[0].slice(0, 7) === m }).length;
      var upto = cur ? +last.slice(8) : 0, pv = mo.indexOf(p) >= 0 ? mavg(p, upto) : null;
      return {label: monthLabel(m), full: m + (cur && n < 28 ? ' · ' + TX('ad_ts_partial', n) : ''), values: [mavg(m), pv], fmt: function(v){ return fmt(v, 0) }};
    });
    var b2 = block(box, TX('ad_ts_months'));
    b2.appendChild(F.svgBars(rows, ['a', 'b'], ['#e0b23c', '#6ea8ff'], 190, {names: [TX('ad_ts_this'), TX('ad_ts_last')], yfmt: function(v){ return window.CH.compact(v) }}));
    var tb = table(F.cols(TX('ad_ts_cols'), [1]));
    for (var j = 0; j < 14; j++) {
      var dj = addDays(last, -j); if (by[dj] == null) continue;
      var tr = el('tr'), l = ly(dj), wd = new Date(dayT(dj) * 1000).toLocaleDateString(I.date, {weekday: 'short', timeZone: 'UTC'});
      tr.appendChild(td(F.dmy(dj), 'num')); tr.appendChild(td(wd, 'l')); tr.appendChild(td(fmt(by[dj], 0), 'num')); tr.appendChild(td(l == null ? '—' : fmt(l, 0), 'num'));
      tr.appendChild(td(l ? pct((by[dj] / l - 1) * 100, 1) : '—', 'num ' + (l ? cls(by[dj] - l) : ''))); tb.body.appendChild(tr);
    }
    block(box, TX('ad_ts_days')).appendChild(tb.t);
  })).catch(fail(box, st, seq));
}

/* ======================= BIZJ · business jets ======================= */
var MAKER = [['gulf', 'Gulfstream', '#e0b23c'], ['bomb', 'Bombardier', '#6ea8ff'], ['dass', 'Dassault', '#a78bfa'], ['emb', 'Embraer', '#2fbf71'], ['cess', 'Cessna', '#56c1d6'], ['oth', 'ad_other', '#8b95a7']];
var bizj = saved('ad_bizj', {id: 'all'});
function makers(mk){
  var w = el('div'); w.style.cssText = 'display:flex;height:12px;min-width:110px;border-radius:3px;overflow:hidden;background:var(--card2)';
  var tot = 0; MAKER.forEach(function(m){ tot += (mk || {})[m[0]] || 0 });
  if (!tot) return w;
  MAKER.forEach(function(m){ var n = (mk || {})[m[0]] || 0; if (!n) return; var s = el('div'); s.style.cssText = 'width:' + (n / tot * 100) + '%;background:' + m[2]; s.title = (m[1].indexOf('ad_') === 0 ? TX(m[1]) : m[1]) + ': ' + n; w.appendChild(s) });
  return w;
}
function drawBizj(box, st, seq){
  wait(box);
  F.page('jets.json', 900).then(safe(box, st, seq, function(d){
    var fs = (d && d.fields) || [];
    upd(d, d && d.source);
    if (!fs.length) return empty(box);
    var a = String(st.arg || '').toUpperCase(); if (a) { var hit = fs.filter(function(f){ return f.id === a || f.name.toUpperCase().indexOf(a) >= 0 || f.city.toUpperCase().indexOf(a) >= 0 || cityName(f.city).toUpperCase().indexOf(a) >= 0 })[0]; if (hit) { bizj.id = hit.id; keep('ad_bizj', bizj) } st.arg = '' }
    var now = 0, d7 = 0; fs.forEach(function(f){ now += f.now || 0; d7 += f.d7 || 0 });
    var top = fs.slice().sort(function(x, y){ return (y.now || 0) - (x.now || 0) })[0];
    var bar = el('div', 'frm'); box.appendChild(bar);
    var mb = el('button', 'btn', TX('ad_on_map')); mb.type = 'button'; mb.onclick = function(){ T.runCommand('MAP JETS') }; bar.appendChild(mb);
    stat(box, [[TX('ad_bj_now'), fmt(now, 0)], [TX('ad_bj_avg7'), num(d7, 0)], d7 ? [TX('ad_bj_vs'), pct((now / d7 - 1) * 100, 0), cls(now - d7)] : null,
      top ? [TX('ad_bj_top'), top.name + ' · ' + (top.now || 0)] : null]);
    var sel = fs.filter(function(f){ return f.id === bizj.id })[0];
    var b1 = block(box, sel ? sel.name + ' (' + sel.id + ')' : TX('ad_bj_total'), TX('ad_bj_radius', d.radius_nm || 10, fmt(d.ceiling_ft || 10000, 0)));
    var h = sel ? sel.h : d.total || [];
    timeBars(b1, 200, [{type: 'line', name: TX('ad_bj_count'), color: '#e0b23c', x: h.map(function(x){ return x[0] }), y: h.map(function(x){ return x[1] }), width: 2, fill: true}],
      {yf: function(v){ return fmt(v, 0) }});
    var tb = table(F.cols(TX('ad_bj_cols'), [0, 1]));
    var tr0 = clickRow(el('tr', 'row' + (bizj.id === 'all' ? ' me' : '')), function(){ bizj.id = 'all'; keep('ad_bizj', bizj); drawBizj(clear(box), st, seq) });
    tr0.appendChild(td(TX('ad_bj_total'), 'l')); tr0.appendChild(td('', 'l')); tr0.appendChild(td(fmt(now, 0), 'num')); tr0.appendChild(td('', 'num')); tr0.appendChild(td(num(d7, 0), 'num'));
    tr0.appendChild(td('', 'num')); tr0.appendChild(td('', 'num')); tr0.appendChild(td('')); tr0.appendChild(td('', 'num')); tb.body.appendChild(tr0);
    fs.slice().sort(function(x, y){ return (y.now || 0) - (x.now || 0) || (y.d7 || 0) - (x.d7 || 0) }).forEach(function(f){
      var tr = clickRow(el('tr', 'row' + (f.id === bizj.id ? ' me' : '')), function(){ bizj.id = f.id; keep('ad_bizj', bizj); drawBizj(clear(box), st, seq) });
      tr.appendChild(capt(td(f.name, 'l'), f.id)); tr.appendChild(td(cityName(f.city), 'l')); tr.appendChild(td(f.now == null ? '—' : fmt(f.now, 0), 'num'));
      tr.appendChild(td(f.d1 == null ? '—' : num(f.d1, 1), 'num')); tr.appendChild(td(f.d7 == null ? '—' : num(f.d7, 1), 'num'));
      var vs = f.d7 ? (f.now / f.d7 - 1) * 100 : null; tr.appendChild(td(vs == null ? '—' : pct(vs, 0), 'num ' + cls(vs)));
      tr.appendChild(td(f.mx == null ? '—' : fmt(f.mx, 0), 'num')); tr.appendChild(tdNode(makers(f.mk)));
      tr.appendChild(td(f.t ? T.hm(new Date(f.t * 1000).toISOString()) : '—', 'num'));
      tb.body.appendChild(tr);
    });
    var b2 = block(box, TX('ad_bj_fields'));
    var lg = el('div', 'legend'); MAKER.forEach(function(m){ var s = el('span'), i = el('i'); i.style.background = m[2]; s.appendChild(i); s.appendChild(document.createTextNode(m[1].indexOf('ad_') === 0 ? TX(m[1]) : m[1])); lg.appendChild(s) });
    b2.appendChild(lg); b2.appendChild(tb.t);
  })).catch(fail(box, st, seq));
}

/* ======================= GRDM · US power grid (NRG panel) ======================= */
var FUEL_COL = {NG: '#e0b23c', NUC: '#a78bfa', COL: '#8d6e63', WND: '#56c1d6', SUN: '#ffd54f', WAT: '#4f8bff', BAT: '#2fbf71', OIL: '#ef5350', OTH: '#8b95a7'};
var grdm = saved('ad_grdm', {r: 'US48'});
function gw(v){ return v == null ? '—' : num(v / 1000, 1) + ' ' + TX('ad_gw') }
function drawGrdm(box, st, seq){
  wait(box);
  F.page('grid.json', 1800).then(safe(box, st, seq, function(d){
    var us = d && d.us48, h = (us && us.h) || [];
    $('nrg-sub').textContent = [d && d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) : '', 'EIA-930'].filter(Boolean).join(' · ');
    if (h.length < 24) return empty(box);
    var lastI = h.length - 1; while (lastI > 0 && h[lastI][1] == null) lastI--;
    var cur = h[lastI], wk = h.filter(function(x){ return x[0] === cur[0] - 7 * DAY })[0], lyMap = {};
    var ly0 = (us.ly || []).filter(function(x){ return x[0] >= h[0][0] && x[0] <= h[h.length - 1][0] });
    ly0.forEach(function(x){ lyMap[x[0]] = x[1] });
    var ly = lyMap[cur[0]], day = h.filter(function(x){ return x[0] > cur[0] - DAY && x[1] != null }), peak = day.reduce(function(m, x){ return x[1] > m[1] ? x : m }, day[0]);
    stat(box, [[TX('ad_gr_now'), gw(cur[1]) + ' · ' + T.hm(new Date(cur[0] * 1000).toISOString())], cur[2] != null ? [TX('ad_gr_fc'), gw(cur[2]) + ' (' + pct((cur[1] / cur[2] - 1) * 100, 1) + ')'] : null,
      wk && wk[1] ? [TX('ad_gr_wk'), pct((cur[1] / wk[1] - 1) * 100, 1), cls(cur[1] - wk[1])] : null, ly ? [TX('ad_gr_ly'), pct((cur[1] / ly - 1) * 100, 1), cls(cur[1] - ly)] : null,
      peak ? [TX('ad_gr_peak'), gw(peak[1])] : null]);
    var t = h.map(function(x){ return x[0] });
    var ser = [{type: 'line', name: TX('ad_gr_demand'), color: '#e0b23c', x: t, y: h.map(function(x){ return x[1] }), width: 2},
      {type: 'line', name: TX('ad_gr_forecast'), color: '#6ea8ff', x: t, y: h.map(function(x){ return x[2] }), dash: [5, 4]}];
    if (ly0.length) ser.push({type: 'line', name: TX('ad_gr_year_ago'), color: 'rgba(167,139,250,.8)', x: ly0.map(function(x){ return x[0] }), y: ly0.map(function(x){ return x[1] }), dash: [2, 3], width: 1.2});
    timeBars(block(box, nm(us.n), TX('ad_gr_hourly')), 230, ser, {zero: false, yf: function(v){ return num(v / 1000, 0) + ' ' + TX('ad_gw') }});
    var mx = d.mix || {}, mh = mx.h || [], keys = mx.keys || [];
    if (mh.length) {
      var mt = mh.map(function(x){ return x[0] }), ms = keys.map(function(k, i){ return {type: 'bar', stack: 's', name: nm((mx.names || [])[i]) || k, color: FUEL_COL[k] || '#8b95a7', x: mt, y: mh.map(function(x){ return x[i + 1] || null })} })
        .filter(function(s){ return s.y.some(function(v){ return v }) });
      timeBars(block(box, TX('ad_gr_mix'), TX('ad_gr_48h')), 220, ms, {yf: function(v){ return num(v / 1000, 0) + ' ' + TX('ad_gw') }});
      var fb = table(F.cols(TX('ad_gr_fuel_cols'), [0]));
      (mx.fuels || []).slice().sort(function(a, b){ return b.v - a.v }).forEach(function(f){
        var tr = el('tr'), sw = el('i'); sw.style.cssText = 'display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:' + (FUEL_COL[f.id] || '#8b95a7');
        var c0 = el('td', 'l'); c0.appendChild(sw); c0.appendChild(document.createTextNode(nm(f.n))); tr.appendChild(c0);
        tr.appendChild(td(gw(f.v), 'num')); tr.appendChild(tdNode(meter(Math.max(0, f.sh) / 100, FUEL_COL[f.id], num(f.sh, 1) + '%'))); fb.body.appendChild(tr);
      });
      block(box, TX('ad_gr_mix_now'), mx.t ? T.hm(new Date(mx.t * 1000).toISOString()) : '').appendChild(fb.t);
    }
    var regs = d.regions || [];
    if (regs.length) {
      var rb = table(F.cols(TX('ad_gr_reg_cols'), [0]));
      regs.slice().sort(function(a, b){ return b.d - a.d }).forEach(function(r){
        var tr = el('tr'); tr.appendChild(td(nm(r.n), 'l')); tr.appendChild(td(gw(r.d), 'num')); tr.appendChild(td(r.df == null ? '—' : gw(r.df), 'num'));
        var w = r.wk ? (r.d / r.wk - 1) * 100 : null; tr.appendChild(td(w == null ? '—' : pct(w, 1), 'num ' + cls(w)));
        tr.appendChild(td(r.pk == null ? '—' : gw(r.pk), 'num')); tr.appendChild(tdNode(spark((r.h || []).map(function(x){ return x[1] }), '#e0b23c')));
        rb.body.appendChild(tr);
      });
      block(box, TX('ad_gr_regions')).appendChild(rb.t);
    }
  })).catch(fail(box, st, seq));
}

/* ======================= panel and commands ======================= */
var PALT = H.Panel('p-alt', 'alt', {GOVC: drawGovc, PRED: drawPred, COT: drawCot, SHRT: drawShrt, ATTN: drawAttn, TSA: drawTsa, BIZJ: drawBizj});
['GOVC', 'PRED', 'COT', 'SHRT', 'ATTN', 'TSA', 'BIZJ'].forEach(function(k){ C[k] = function(a){ PALT.open(k, a) } });
C.CONTRACTS = C.GOVC; C.AWARDS = C.GOVC; C['ГОСКОНТРАКТЫ'] = C.GOVC; C['КОНТРАКТЫ'] = C.GOVC;
C.ODDS = C.PRED; C.POLY = C.PRED; C.KALSHI = C.PRED; C['ВЕРОЯТНОСТИ'] = C.PRED; C['ПРЕДСКАЗАНИЯ'] = C.PRED;
C.CFTC = C.COT; C['ПОЗИЦИИ'] = C.COT;
C.SHORTVOL = C.SHRT; C['ШОРТОБЪЁМ'] = C.SHRT; C['ШОРТОБЪЕМ'] = C.SHRT;
C.ATTENTION = C.ATTN; C.WIKI = C.ATTN; C['ВНИМАНИЕ'] = C.ATTN;
C.AIR = C.TSA; C['АВИА'] = C.TSA; C['ПЕРЕЛЁТЫ'] = C.TSA; C['ПЕРЕЛЕТЫ'] = C.TSA;
C.BJETS = C.BIZJ; C['ДЖЕТЫ'] = C.BIZJ; C['БИЗНЕСДЖЕТЫ'] = C.BIZJ;
if (C.GRDM) { C.POWER = C.GRDM; C['ЭНЕРГОСИСТЕМА'] = C.GRDM; C['ЭЛЕКТРИЧЕСТВО'] = C.GRDM }

window.ALT = {panel: PALT, spark: spark, meter: meter, addDays: addDays, dayT: dayT, drawGrdm: drawGrdm};
})();
