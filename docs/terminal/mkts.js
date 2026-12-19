(function(){
'use strict';
var T = window.TERM, F = window.FN;
if (!T || !F) return;
var $ = T.$, el = T.el, TX = T.TX, I = T.I, fmt = T.fmt, pct = T.pct, cls = T.cls;
var C = T.CMDS, PAGE = 100;
var GECKO = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=1h,24h,7d';
var CAPS = [['', 0, 0], ['mega', 2e11, 0], ['large', 1e10, 2e11], ['mid', 2e9, 1e10], ['small', 3e8, 2e9], ['micro', 0, 3e8]];
var ST = {tab: 'US', q: '', x: '', sec: '', cap: '', cc: '', sk: 'mc', sd: -1, n: PAGE, seq: 0};
var DATA = {};

/* ---------- data ---------- */
function rowsOf(d){ var c = d.cols || []; return (d.rows || []).map(function(r){ var o = {}; c.forEach(function(k, i){ o[k] = r[i] }); return o }) }
function same(x, name){ return !F.peek || x === F.peek(name) }
function loadUS(){
  if (DATA.us && Date.now() - DATA.us.at < 240e3 && same(DATA.us.raw, 'universe/us.json') && same(DATA.us.raw2, 'universe/us_spark.json')) return Promise.resolve(DATA.us);
  return Promise.all([F.page('universe/us.json', 240), F.page('universe/us_spark.json', 3600).catch(function(){ return {d: {}} })]).then(function(a){
    var sp = a[1].d || {};
    var rows = rowsOf(a[0]).map(function(r){ var c = (sp[r.s] || []).slice(); if (c.length && Math.abs(c[c.length - 1] / r.px - 1) > 1e-6) c.push(r.px); r.cl = c; r.kind = 'us'; return r });
    DATA.us = {rows: rows, updated: a[0].updated, src: a[0].source || 'Nasdaq', at: Date.now(), raw: a[0], raw2: a[1]};
    return DATA.us;
  });
}
function loadWorld(){
  if (DATA.world && Date.now() - DATA.world.at < 240e3 && same(DATA.world.raw, 'universe/world.json')) return Promise.resolve(DATA.world);
  return F.page('universe/world.json', 240).then(function(d){
    var eu = d.europe || [];
    var rows = rowsOf(d).map(function(r){ r.kind = 'w'; r.eu = eu.indexOf(r.cc) >= 0; return r });
    DATA.world = {rows: rows, updated: d.updated, src: 'Yahoo Finance', at: Date.now(), raw: d};
    return DATA.world;
  });
}
function geckoRows(arr){
  return (arr || []).filter(function(x){ return x && x.symbol && x.current_price != null }).map(function(x){
    var sp = (x.sparkline_in_7d && x.sparkline_in_7d.price) || [], st = Math.max(1, Math.floor(sp.length / 42)), cl = [];
    for (var i = 0; i < sp.length; i += st) if (sp[i] != null) cl.push(sp[i]);
    if (sp.length && sp[sp.length - 1] != null && cl[cl.length - 1] !== sp[sp.length - 1]) cl.push(sp[sp.length - 1]);
    return {s: String(x.symbol).toUpperCase(), n: x.name, px: x.current_price, c1h: x.price_change_percentage_1h_in_currency,
      c24h: x.price_change_percentage_24h_in_currency != null ? x.price_change_percentage_24h_in_currency : x.price_change_percentage_24h,
      c7d: x.price_change_percentage_7d_in_currency, mc: x.market_cap, v: x.total_volume, rank: x.market_cap_rank, id: x.id, cl: cl, kind: 'c'};
  });
}
var BN_HOSTS = ['https://data-api.binance.vision/api/v3', 'https://api.binance.com/api/v3'], bnTry = 0;
function loadPairs(){
  if (window.BN_USDT || bnTry >= BN_HOSTS.length) return;
  fetch(BN_HOSTS[bnTry] + '/ticker/price').then(function(r){ if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() }).then(function(a){
    var set = {}; (a || []).forEach(function(x){ var m = /^([A-Z0-9]+)USDT$/.exec(x && x.symbol || ''); if (m) set[m[1]] = 1 });
    if (Object.keys(set).length > 100) window.BN_USDT = set; else throw new Error('few');
  }).catch(function(){ bnTry++; loadPairs() });
}
function loadCrypto(){
  loadPairs();
  if (DATA.crypto && Date.now() - DATA.crypto.at < 50e3) return Promise.resolve(DATA.crypto);
  var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, tm = setTimeout(function(){ if (ctl) ctl.abort() }, 9000);
  return fetch(GECKO, ctl ? {signal: ctl.signal} : {}).then(function(r){ if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() }).then(function(arr){
    clearTimeout(tm); var rows = geckoRows(arr); if (rows.length < 50) throw new Error('few');
    DATA.crypto = {rows: rows, updated: new Date().toISOString(), src: 'CoinGecko', live: true, at: Date.now()};
    return DATA.crypto;
  }).catch(function(){
    clearTimeout(tm);
    return F.page('universe/crypto.json', 120).then(function(d){
      var rows = rowsOf(d).map(function(r){ r.kind = 'c'; return r });
      DATA.crypto = {rows: rows, updated: d.updated, src: 'CoinGecko', at: Date.now()};
      return DATA.crypto;
    });
  });
}

/* ---------- small helpers ---------- */
function spark(vals, up){
  var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), W = 64, H = 16;
  s.setAttribute('width', W); s.setAttribute('height', H); s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); s.setAttribute('class', 'mk-sp');
  var v = (vals || []).filter(function(x){ return x != null && isFinite(x) });
  if (v.length < 2) return s;
  var lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), r = hi - lo || 1, d = '';
  v.forEach(function(x, i){ d += (i ? 'L' : 'M') + (i / (v.length - 1) * (W - 2) + 1).toFixed(1) + ' ' + (H - 2 - (x - lo) / r * (H - 4)).toFixed(1) });
  var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke-width', '1.4');
  p.setAttribute('stroke', (up == null ? v[v.length - 1] >= v[0] : up) ? '#2fbf71' : '#ef5350'); s.appendChild(p);
  return s;
}
function big(v){ return v == null || !isFinite(v) || v <= 0 ? '—' : F.money(v, '') }
var SECS = ['Technology', 'Health Care', 'Finance', 'Consumer Discretionary', 'Industrials', 'Real Estate', 'Energy', 'Utilities', 'Basic Materials', 'Consumer Staples', 'Telecommunications', 'Miscellaneous'];
function secName(k){ var i = SECS.indexOf(k); return i < 0 ? k : TX('mk_secs')[i] || k }
function vol(v){ return v == null || !isFinite(v) || v <= 0 ? '—' : v >= 1e4 ? F.money(v, '') : T.fmt(Math.round(v), 0) }
function capOk(r){ if (!ST.cap) return true; var c = CAPS.filter(function(x){ return x[0] === ST.cap })[0]; return r.mc != null && r.mc >= c[1] && (!c[2] || r.mc < c[2]) }
function chOf(r){ return r.kind === 'c' ? r.c24h : r.ch }
var regDN = (function(){ try { return new Intl.DisplayNames([I.lang], {type: 'region'}) } catch(e){ return null } })();
function country(cc){ try { var n = regDN && regDN.of(cc); return n ? n.charAt(0).toLocaleUpperCase() + n.slice(1) : cc } catch(e){ return cc } }
function chartSym(r){ return r.kind === 'c' ? r.s + '-USD' : r.kind === 'us' && r.x ? r.x + ':' + r.s : r.s }
function opt(sel, v, label){ var o = new Option(label, v); sel.appendChild(o); return o }

/* ---------- panel ---------- */
function render(){
  if (!F.visible('p-all')) return;
  $('all-code').textContent = 'SCAN'; $('all-sub').textContent = '';
  var box = F.clear($('all-body')), seq = ++ST.seq;
  F.loading(box); ST.live = null;
  var load = F.within ? F.within('p-all', refresh, pick) : pick();
  load.then(function(d){ if (seq !== ST.seq) return; draw(F.clear(box), d) })
    .catch(function(){ if (seq === ST.seq) F.clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}
function base(d){
  if (ST.tab === 'EU') return d.rows.filter(function(r){ return r.eu });
  if (ST.tab === 'AS') return d.rows.filter(function(r){ return !r.eu });
  return d.rows;
}
function subLine(d){ $('all-sub').textContent = (d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) + ' · ' : '') + d.src }
function draw(box, d){
  var all = base(d), crypto = ST.tab === 'CR', us = ST.tab === 'US', tab = ST.tab, seq = ST.seq;
  subLine(d);
  var f = el('form', 'frm'); f.autocomplete = 'off'; f.onsubmit = function(e){ e.preventDefault() };
  var q = el('input', 't'); q.placeholder = TX(crypto ? 'mk_ph_c' : 'mk_ph'); q.value = ST.q; q.style.width = '170px'; f.appendChild(q);
  var sels = [];
  if (us) {
    var x = el('select'); opt(x, '', TX('mk_all_x')); ['NASDAQ', 'NYSE', 'AMEX'].forEach(function(k){ opt(x, k, k) }); x.value = ST.x; x.onchange = function(){ ST.x = x.value; ST.n = PAGE; paint() }; sels.push(x);
    var secs = {}; all.forEach(function(r){ if (r.sec) secs[r.sec] = (secs[r.sec] || 0) + 1 });
    var sc = el('select'); opt(sc, '', TX('mk_all_sec')); Object.keys(secs).sort(function(a, b){ return secName(a).localeCompare(secName(b)) }).forEach(function(k){ opt(sc, k, secName(k)) }); sc.value = ST.sec; sc.onchange = function(){ ST.sec = sc.value; ST.n = PAGE; paint() }; sels.push(sc);
    var cp = el('select'); var cl = TX('mk_caps'); CAPS.forEach(function(c, i){ opt(cp, c[0], cl[i]) }); cp.value = ST.cap; cp.onchange = function(){ ST.cap = cp.value; ST.n = PAGE; paint() }; sels.push(cp);
  } else if (!crypto) {
    var ccs = {}; all.forEach(function(r){ ccs[r.cc] = 1 });
    var cs = el('select'); opt(cs, '', TX('mk_all_cc')); Object.keys(ccs).forEach(function(k){ opt(cs, k, country(k)) }); if (!ccs[ST.cc]) ST.cc = ''; cs.value = ST.cc; cs.onchange = function(){ ST.cc = cs.value; ST.n = PAGE; paint() }; sels.push(cs);
  }
  sels.forEach(function(s){ s.style.maxWidth = '200px'; f.appendChild(s) });
  box.appendChild(f);
  var quick = el('div', 'frm'), qs = TX('mk_quick');
  var Q = crypto ? [['g', qs[0], 'c24h', -1], ['l', qs[1], 'c24h', 1], ['a', qs[2], 'v', -1], ['b', qs[3], 'mc', -1]]
    : us ? [['g', qs[0], 'ch', -1], ['l', qs[1], 'ch', 1], ['a', qs[2], 'v', -1], ['b', qs[3], 'mc', -1]] : [['g', qs[0], 'ch', -1], ['l', qs[1], 'ch', 1]];
  Q.forEach(function(z){
    var b = el('button', 'chipbtn' + (ST.sk === z[2] && ST.sd === z[3] ? ' on' : ''), z[1]); b.type = 'button';
    b.onclick = function(){ ST.sk = z[2]; ST.sd = z[3]; ST.n = PAGE; paint(); [].forEach.call(quick.children, function(c){ c.classList.toggle('on', c === b) }) };
    quick.appendChild(b);
  });
  box.appendChild(quick);
  var stat = el('div', 'stat'); box.appendChild(stat);
  var out = el('div'); box.appendChild(out);
  var timer = null;
  q.oninput = function(){ clearTimeout(timer); timer = setTimeout(function(){ ST.q = q.value; ST.n = PAGE; paint() }, 200) };
  function paint(){
    var needle = ST.q.trim().toLowerCase();
    var list = all.filter(function(r){
      if (needle && r.s.toLowerCase().indexOf(needle) !== 0 && String(r.n || '').toLowerCase().indexOf(needle) < 0) return false;
      if (us && ST.x && r.x !== ST.x) return false;
      if (us && ST.sec && r.sec !== ST.sec) return false;
      if (us && !capOk(r)) return false;
      if (!us && !crypto && ST.cc && r.cc !== ST.cc) return false;
      return true;
    });
    var up = 0, dn = 0, ch = [];
    list.forEach(function(r){ var c = chOf(r); if (c == null) return; ch.push(c); if (c > 0) up++; else if (c < 0) dn++ });
    ch.sort(function(a, b){ return a - b });
    var h = ch.length >> 1, med = !ch.length ? null : ch.length % 2 ? ch[h] : (ch[h - 1] + ch[h]) / 2;
    F.clear(stat);
    [[TX('mk_n'), fmt(list.length, 0)], [TX('mk_up'), fmt(up, 0), 'up'], [TX('mk_dn'), fmt(dn, 0), 'down'], [TX('mk_flat'), fmt(ch.length - up - dn, 0)],
     [TX('mk_med'), med == null ? '—' : pct(med, 2), cls(med)]].forEach(function(x){ var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', x[2] || null, x[1])); stat.appendChild(sp) });
    var key = ST.sk, dir = ST.sd, val = function(r){ var v = key === 'ch' || key === 'c24h' ? chOf(r) : r[key]; return v == null || v === '' ? null : v };
    if (!us && !crypto && (key === 'mc' || key === 'v')) key = ST.sk = 'ch';
    list.sort(function(a, b){
      var x = val(a), y = val(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      if (typeof x === 'string') return x.localeCompare(y) * dir;
      return (x - y) * dir;
    });
    F.clear(out);
    if (!list.length) return out.appendChild(el('div', 'empty', TX('nothing')));
    var head = crypto ? [{t: '#', k: 'rank'}, {t: TX('mk_c')[0], k: 's', l: 1}, {t: TX('mk_c')[1], l: 1}, {t: TX('mk_c')[2], k: 'px'}, {t: TX('mk_per')[0], k: 'c1h'}, {t: TX('mk_per')[1], k: 'c24h'}, {t: TX('mk_per')[2], k: 'c7d'}, {t: TX('mk_c')[3]}, {t: TX('mk_c')[4], k: 'mc'}, {t: TX('mk_c')[5], k: 'v'}]
      : us ? [{t: TX('mk_c')[0], k: 's', l: 1}, {t: TX('mk_c')[1], l: 1}, {t: TX('mk_c')[2], k: 'px'}, {t: TX('mk_c')[6], k: 'ch'}, {t: TX('mk_c')[3]}, {t: TX('mk_c')[4], k: 'mc'}, {t: TX('mk_c')[5], k: 'v'}, {t: TX('mk_c')[7], l: 1}, {t: TX('mk_c')[8], l: 1}]
      : [{t: TX('mk_c')[0], k: 's', l: 1}, {t: TX('mk_c')[1], l: 1}, {t: TX('mk_c')[2], k: 'px'}, {t: TX('mk_c')[6], k: 'ch'}, {t: TX('mk_c')[3]}, {t: TX('mk_c')[9], l: 1}, {t: TX('mk_c')[10], l: 1}];
    var tb = F.table(head.map(function(h){ return {t: h.t, k: h.k, sort: h.k ? 1 : 0, l: h.l} }), {sortKey: ST.sk, sortDir: ST.sd, onSort: function(k){ if (ST.sk === k) ST.sd = -ST.sd; else { ST.sk = k; ST.sd = k === 's' || k === 'rank' ? 1 : -1 } ST.n = PAGE; paint() }});
    list.slice(0, ST.n).forEach(function(r){
      var tr = el('tr', 'row'), c = chOf(r); tr.style.cursor = 'pointer';
      var td = function(t, k){ var x = F.td(t, k); tr.appendChild(x); return x };
      if (crypto) td(r.rank == null ? '' : String(r.rank), 'num');
      td(r.s, 'l tkc'); var nm = td(r.n || '', 'l'); nm.style.maxWidth = '220px'; nm.style.overflow = 'hidden'; nm.style.textOverflow = 'ellipsis';
      var pc = td(r.px == null ? '—' : F.price(r.px), 'num'); if (r.cur && r.px != null) pc.appendChild(el('small', 'mk-cur', r.cur));
      if (crypto) { [r.c1h, r.c24h, r.c7d].forEach(function(v){ td(v == null ? '—' : pct(v, 2), 'num ' + cls(v)) }) }
      else td(c == null ? '—' : pct(c, 2), 'num ' + cls(c));
      var sp = el('td'); sp.appendChild(spark(r.cl, crypto ? (r.c7d == null ? null : r.c7d >= 0) : null)); tr.appendChild(sp);
      if (crypto || us) { td(big(r.mc), 'num'); td(vol(r.v), 'num') }
      if (us) { td(r.sec ? secName(r.sec) : '', 'l'); td(r.x || '', 'l') }
      if (!us && !crypto) { td(country(r.cc), 'l'); td(r.ix || '', 'l') }
      tr.onclick = function(){ T.runSymbol(chartSym(r)) };
      tb.body.appendChild(tr);
    });
    out.appendChild(tb.t);
    if (list.length > ST.n) {
      var more = el('button', 'btn', TX('mk_more', Math.min(PAGE, list.length - ST.n), list.length - ST.n)); more.type = 'button'; more.style.margin = '8px 0';
      more.onclick = function(){ ST.n += PAGE; paint() };
      out.appendChild(more);
    }
  }
  paint();
  ST.live = {tab: tab, seq: seq, d: d, set: function(nd){ d = nd; all = base(nd); subLine(nd); paint() }};
}
function pick(){ return ST.tab === 'US' ? loadUS() : ST.tab === 'CR' ? loadCrypto() : loadWorld() }
function refresh(){
  var L = ST.live;
  if (!L || L.tab !== ST.tab || L.seq !== ST.seq || !F.visible('p-all') || document.hidden) return;
  pick().then(function(nd){
    if (ST.live === L && L.seq === ST.seq && nd !== L.d && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#all-body select'))) L.set(nd);
  }).catch(function(){});
}
setInterval(refresh, 60000);
F.tabs($('all-tabs'), 't', function(t){ ST.tab = t; ST.q = ''; ST.cc = ''; ST.n = PAGE; ST.sk = t === 'EU' || t === 'AS' ? 'ch' : 'mc'; ST.sd = -1; render() });
F.RENDER['p-all'] = function(){ if (!$('all-body').firstChild) render() };
function open(tab, q){
  ST.tab = tab; ST.q = q || ''; ST.cc = ''; ST.n = PAGE;
  ST.sk = tab === 'EU' || tab === 'AS' ? 'ch' : 'mc'; ST.sd = -1;
  F.setTab($('all-tabs'), 't', tab); F.clear($('all-body')); T.show('p-all'); if (!$('all-body').firstChild) render();
}
var TABS = {US: 'US', USA: 'US', EU: 'EU', EUROPE: 'EU', 'ЕВРОПА': 'EU', ASIA: 'AS', AS: 'AS', 'АЗИЯ': 'AS', CRYPTO: 'CR', CR: 'CR', COINS: 'CR', 'КРИПТА': 'CR'};
C.SCAN = function(a){
  var w = String(a || '').trim().split(/\s+/).filter(Boolean), t = TABS[(w[0] || '').toUpperCase()];
  open(t || 'US', (t ? w.slice(1) : w).join(' '));
};
C['ВСЕ'] = C.SCAN; C.ALLX = C.SCAN;

/* ---------- search across everything for TK ---------- */
window.MKTS = {
  search: function(q){
    q = String(q || '').trim().toLowerCase(); if (!q) return Promise.resolve([]);
    return Promise.all([loadUS().catch(function(){ return {rows: []} }), loadWorld().catch(function(){ return {rows: []} }), loadCrypto().catch(function(){ return {rows: []} })]).then(function(a){
      var out = [];
      a.forEach(function(d, k){
        d.rows.forEach(function(r){
          var s = r.s.toLowerCase(), n = String(r.n || '').toLowerCase(), score = s === q ? 0 : s.indexOf(q) === 0 ? 1 : n.indexOf(q) === 0 ? 2 : n.indexOf(q) >= 0 ? 3 : -1;
          if (score >= 0) out.push({s: chartSym(r), t: r.s, n: r.n, type: k === 2 ? 'crypto' : k === 1 ? (r.ix || 'world') : (r.x || 'us'), score: score, mc: r.mc || 0});
        });
      });
      out.sort(function(x, y){ return x.score - y.score || y.mc - x.mc });
      return out.slice(0, 25);
    });
  },
  line: function(sym){
    var hit = null;
    ['crypto', 'us', 'world'].forEach(function(k){ (DATA[k] && DATA[k].rows || []).forEach(function(r){ if (!hit && chartSym(r) === sym) hit = r }) });
    return hit && hit.cl && hit.cl.length > 1 ? hit.cl.slice() : null;
  },
  geckoRows: geckoRows, spark: spark, state: ST
};
})();
