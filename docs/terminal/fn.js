(function(){
'use strict';
var T = window.TERM;
if (!T) return;
var $ = T.$, el = T.el, fmt = T.fmt, pct = T.pct, cls = T.cls, store = T.store, I = T.I, TX = T.TX;
if (!T.wjson) T.wjson = function(path, o){
  o = o || {};
  var init = {cache: 'no-store', headers: o.headers || {}}, ac = window.AbortController ? new AbortController() : null, t = null;
  if (o.method) { init.method = o.method; init.body = o.body }
  if (ac) { init.signal = ac.signal; t = setTimeout(function(){ ac.abort() }, o.timeout || 15000) }
  return fetch(T.api() + path, init).then(function(r){ clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() },
    function(e){ clearTimeout(t); throw e && e.name === 'AbortError' ? new Error(TX('srv_slow')) : e });
};

/* ======================= utilities ======================= */
function clear(n){ while (n && n.firstChild) n.removeChild(n.firstChild); return n }
function txt(n, t){ n.textContent = t; return n }
function money(v, cur){
  cur = cur == null ? '$' : cur;
  if (v == null || isNaN(v)) return '—';
  var a = Math.abs(v), s = v < 0 ? '−' : '';
  var u = I.scale(a, 2);
  if (u) return s + cur + fmt(u.x, u.rank === 4 ? 2 : u.x >= 100 ? 0 : 1) + u.s;
  return s + cur + fmt(a, a >= 1e4 ? 0 : 2);
}
function dg(p){ var a = Math.abs(p || 0); return a >= 1000 ? 0 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6 }
function price(v){ return v == null ? '—' : fmt(v, dg(v)) }
var MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function dmy(d){ return I.dmy(d) }
function dmShort(d){ return I.my(d) }
function num(v, d){ return v == null || isNaN(v) ? '—' : fmt(v, d == null ? 2 : d) }
function upSym(s){ return String(s || '').trim().toUpperCase().replace(/\s+(US\s+)?EQUITY$/, '').replace(/\s+US$/, '') }
var ETF = {SPY: 1, QQQ: 1, DIA: 1, IWM: 1, VOO: 1, VTI: 1, GLD: 1, TLT: 1};
function isStock(s){
  s = upSym(s);
  if (/^(MOEX|NASDAQ|NYSE|AMEX):/.test(s)) return true;
  if (ETF[s] || (T.ALIAS[s] && T.ALIAS[s] !== s) || T.COINS.some(function(c){ return c[0] === s })) return false;
  return /^[A-Z][A-Z0-9]{0,6}([.\-][A-Z])?$/.test(s);
}
function noApi(box, what){
  clear(box).appendChild(el('div', 'empty', TX('no_api', what)));
}
function errBox(box, e){ clear(box).appendChild(el('div', 'err', TX('load_fail') + (e && e.message || e))) }
function loading(box, t){ clear(box).appendChild(el('div', 'loading', t || TX('loading'))) }

/* ======================= saved answers ======================= */
var Keep = (function(){
  var mem = {}, db = null, opening = null, LIFE = 14 * 864e5, MAX = 400;
  function open(){
    if (!opening) opening = new Promise(function(done){
      var t = setTimeout(function(){ done() }, 2000);
      try {
        var rq = window.indexedDB ? indexedDB.open('econ-data', 1) : null;
        if (!rq) { clearTimeout(t); return done() }
        rq.onupgradeneeded = function(){ rq.result.createObjectStore('a', {keyPath: 'k'}).createIndex('at', 'at') };
        rq.onsuccess = function(){ clearTimeout(t); db = rq.result; db.onversionchange = function(){ try { db.close() } catch(e){} db = null }; done() };
        rq.onerror = rq.onblocked = function(){ clearTimeout(t); done() };
      } catch(e){ clearTimeout(t); done() }
    });
    return opening.then(function(){ return db });
  }
  function ask(mode, fn){
    return open().then(function(d){
      if (!d) return null;
      return new Promise(function(done){
        try { var r = fn(d.transaction('a', mode).objectStore('a')); r.onsuccess = function(){ done(r.result) }; r.onerror = function(){ done(null) } } catch(e){ done(null) }
      });
    });
  }
  function get(k){
    if (mem[k]) return Promise.resolve(mem[k]);
    var read = ask('readonly', function(s){ return s.get(k) }).then(function(x){
      if (x && x.at && !mem[k] && Date.now() - x.at < LIFE) mem[k] = {at: x.at, v: x.v};
      return mem[k] || null;
    });
    return Promise.race([read, new Promise(function(done){ setTimeout(function(){ done(mem[k] || null) }, 400) })]);
  }
  function put(k, v, disk){
    var e = mem[k] = {at: Date.now(), v: v};
    if (disk) ask('readwrite', function(s){ return s.put({k: k, at: e.at, v: v}) });
    return e;
  }
  function sweep(){
    open().then(function(d){
      if (!d) return;
      try {
        var s = d.transaction('a', 'readwrite').objectStore('a'), n = s.count();
        n.onsuccess = function(){
          var extra = n.result - MAX, old = Date.now() - LIFE, c = s.index('at').openKeyCursor();
          c.onsuccess = function(){ var x = c.result; if (x && (x.key < old || extra > 0)) { extra--; s.delete(x.primaryKey); x.continue() } };
        };
      } catch(e){}
    });
  }
  return {get: get, put: put, sweep: sweep, peek: function(k){ return mem[k] || null }};
})();

var views = {}, cur = null, redraws = {}, flying = {}, STALE = 3 * 864e5;
function within(pid, redraw, fn){
  var v = {pid: pid, redraw: redraw}, prev = cur;
  views[pid] = v; cur = v;
  try { return fn() } finally { cur = prev }
}
function redrawLater(v){
  if (!v || v.t || views[v.pid] !== v) return;
  var go = function(){
    v.t = 0;
    if (views[v.pid] !== v) return;
    if (!visible(v.pid)) { v.dirty = true; return }
    if (document.hidden) { v.t = setTimeout(go, 1000); return }
    var p = $(v.pid), a = document.activeElement, now = Date.now();
    if (p && a && p.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return;
    var r = redraws[v.pid] = (redraws[v.pid] || []).filter(function(t){ return now - t < 15000 });
    if (r.length >= 4) return;
    r.push(now);
    var body = p && p.querySelector('.pb'), top = body ? body.scrollTop : 0;
    try { v.redraw() } catch(e){ console.error(e) }
    if (body && top) [0, 80, 250].forEach(function(ms){ setTimeout(function(){ if (body.scrollTop < top) body.scrollTop = top }, ms) });
  };
  v.t = setTimeout(go, 40);
}
function renderPanel(pid){
  var v = views[pid];
  if (v && v.dirty) { v.dirty = false; return redrawLater(v) }
  if (RENDER[pid]) RENDER[pid]();
}
function fetchOnce(key, disk, load){
  if (flying[key]) return flying[key];
  return flying[key] = Promise.resolve().then(load).then(function(d){
    delete flying[key];
    if (d != null && !(d.ok === false && d.error)) Keep.put(key, d, disk);
    return d;
  }, function(e){ delete flying[key]; throw e });
}
function same(a, b){ try { return JSON.stringify(a) === JSON.stringify(b) } catch(e){ return false } }
function cachedGet(key, ttl, disk, load, keep){
  var v = cur, m = Keep.peek(key), fresh = function(e){ return e && Date.now() - e.at < ttl * 1000 }, old = keep ? keep * 1000 : STALE;
  if (fresh(m)) return Promise.resolve(m.v);
  return (m || !disk ? Promise.resolve(m) : Keep.get(key)).then(function(e){
    if (fresh(e)) return e.v;
    if (e && v && Date.now() - e.at < old) {
      fetchOnce(key, disk, load).then(function(d){ if (d != null && !same(d, e.v)) redrawLater(v) }, function(){});
      return e.v;
    }
    return fetchOnce(key, disk, load).catch(function(err){ if (e && Date.now() - e.at < old) return e.v; throw err });
  });
}
var KEEP_API = /^\/api\/(perf|history|company|corr|ipo|search)(\?|$)/;
function api(path, opts){
  opts = opts || {};
  var base = T.api();
  if (!base) return Promise.reject(new Error(TX('srv_not_set_e')));
  var net = function(){
    var h = T.authHeaders();
    var o = {headers: h, timeout: (opts.timeout || 15) * 1000, hedge: opts.hedge || 8000};
    if (opts.method) { o.method = opts.method; h['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body || {}); o.timeout = (opts.timeout || 30) * 1000 }
    var go = function(){ return T.wjson(path, o) };
    return go().catch(function(e){
      if (opts.method || !T.pickApi) throw e;
      return T.pickApi(true).then(function(b){ if (b && b !== base) return go(); throw e });
    }).then(function(d){
      if (d && d.ok === false && d.error && !opts.allowError) throw new Error(d.error);
      return d;
    });
  };
  if (opts.method || !opts.ttl) return net();
  if (opts.fresh) return fetchOnce('a:' + path, KEEP_API.test(path), net);
  return cachedGet('a:' + path, opts.ttl, KEEP_API.test(path), net, opts.keep);
}
function page(name, ttl){
  return cachedGet('p:' + name, ttl || 120, true, function(){
    var ac = window.AbortController ? new AbortController() : null, t = ac ? setTimeout(function(){ ac.abort() }, 30000) : 0;
    return fetch('../' + name + '?t=' + Math.floor(Date.now() / 60000), ac ? {cache: 'no-store', signal: ac.signal} : {cache: 'no-store'}).then(function(r){
      if (!r.ok) throw new Error(name + ': HTTP ' + r.status); return r.json();
    }).then(function(d){ clearTimeout(t); return d }, function(e){ clearTimeout(t); throw e && e.name === 'AbortError' ? new Error(name + ': ' + TX('srv_slow')) : e });
  });
}
function peek(name){ var e = Keep.peek('p:' + name); return e ? e.v : undefined }
function mskDay(t){ return new Date(t + 3 * 3600e3).toISOString().slice(0, 10) }
function stamp(iso){ var t = Date.parse(iso); if (!isFinite(t)) return ''; var d = mskDay(t); return (d === mskDay(Date.now()) ? '' : I.dm(d) + ' ') + T.hm(iso) }

/* ---------- returns over periods ---------- */
var PERF_FILE = 'perf.json';
function perfSite(d, list){
  if (!d || !d.rows || !d.updated || !(Date.now() - when(d) < 36 * 3600e3)) return null;
  var by = {}, rows = [], miss = 0;
  d.rows.forEach(function(r){ by[r.s] = r });
  for (var i = 0; i < list.length; i++) {
    var r = by[list[i]];
    if (r && r.r) rows.push(r);
    else if (++miss > Math.floor(list.length / 10)) return null;
    else rows.push({s: list[i], r: null});
  }
  return {ok: true, rows: rows, updated: d.updated, site: true};
}
function when(d){ var t = d ? Date.parse(d.updated) : NaN; return isFinite(t) ? t : 0 }
function perf(syms, o){
  o = o || {};
  var list = [], ttl = o.ttl || 300, v = cur;
  (syms || []).forEach(function(s){ s = String(s == null ? '' : s).trim(); if (s && list.indexOf(s) < 0) list.push(s) });
  var path = '/api/perf?s=' + list.map(encodeURIComponent).join(','), opt = {ttl: ttl, timeout: o.timeout || 45, allowError: true, hedge: 3000};
  var site = perfSite(peek(PERF_FILE), list), live = (Keep.peek('a:' + path) || {}).v;
  if (!(live && live.rows)) live = null;
  var best = !site ? live : !live ? site : when(live) >= when(site) ? live : site;
  if (best && Date.now() - when(best) < ttl * 1000) return Promise.resolve(best);
  return new Promise(function(resolve, reject){
    var shown = null, left = 0, errs = [], retried = false;
    function take(d){
      if (!d) return;
      if (!shown) { shown = d; resolve(d) }
      else if (when(d) > when(shown)) { shown = d; redrawLater(v) }
    }
    function end(){ if (--left === 0 && !shown) reject(errs[0] || new Error(TX('no_data_yet'))) }
    function onLive(d){
      if (!(d && d.rows)) { errs.unshift(new Error((d && d.error) || 'old server')); return end() }
      take(d);
      if (d.stale && !retried && T.api()) {
        retried = true; left++;
        setTimeout(function(){ api(path, Object.assign({fresh: true}, opt)).then(function(x){ if (x && x.rows) take(x); end() }, function(){ end() }) }, 4000);
      }
      end();
    }
    if (best && v) take(best);
    var prev = cur; cur = v;
    try {
      left++;
      page(PERF_FILE, 60).then(function(d){ take(perfSite(d, list)); end() }, function(e){ errs.push(e); end() });
      if (T.api()) { left++; api(path, opt).then(onLive, function(e){ errs.unshift(e); end() }) }
    } finally { cur = prev }
  });
}
function table(cols, opts){
  opts = opts || {};
  var t = el('table', 'tbl'), thead = el('thead'), tr = el('tr');
  cols.forEach(function(c, i){
    var th = el('th', c.sort ? 'sort' : null, c.t);
    if (c.l) th.style.textAlign = 'left';
    if (opts.sortKey && c.k === opts.sortKey) { th.classList.add('on'); th.textContent += opts.sortDir > 0 ? ' ▲' : ' ▼' }
    if (c.sort && opts.onSort) th.onclick = function(){ opts.onSort(c.k) };
    tr.appendChild(th);
  });
  thead.appendChild(tr); t.appendChild(thead);
  var tb = el('tbody'); t.appendChild(tb);
  return {t: t, body: tb};
}
function td(text, cl){ return el('td', cl || null, text) }
function cols(names, left){ return names.map(function(t, i){ return {t: t, l: (left || []).indexOf(i) >= 0} }) }
function locName(x){ return I.dn(x) }
function chg(c, d){ return el('td', 'num ' + cls(c), pct(c, d)) }
function sma(v, n){
  var out = [], sum = 0;
  for (var i = 0; i < v.length; i++) { sum += v[i]; if (i >= n) sum -= v[i - n]; out.push(i >= n - 1 ? sum / n : null) }
  return out;
}
function rsi(v, n){
  var out = v.map(function(){ return null }), gain = 0, loss = 0;
  if (v.length <= n) return out;
  for (var i = 1; i <= n; i++) { var d = v[i] - v[i - 1]; if (d > 0) gain += d; else loss -= d }
  gain /= n; loss /= n;
  out[n] = loss ? 100 - 100 / (1 + gain / loss) : 100;
  for (var j = n + 1; j < v.length; j++) {
    var dd = v[j] - v[j - 1];
    gain = (gain * (n - 1) + Math.max(dd, 0)) / n; loss = (loss * (n - 1) + Math.max(-dd, 0)) / n;
    out[j] = loss ? 100 - 100 / (1 + gain / loss) : 100;
  }
  return out;
}
function downloadText(name, text, mime){
  try {
    var blob = new Blob(['﻿' + text], {type: mime || 'text/csv;charset=utf-8'});
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove() }, 1000);
    return true;
  } catch(e){ return false }
}
function copyText(text){
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
  return Promise.reject(new Error(TX('no_clip')));
}
function tabs(box, attr, onPick){
  box.addEventListener('click', function(e){
    var b = e.target.closest('button[data-' + attr + ']'); if (!b) return;
    box.querySelectorAll('button[data-' + attr + ']').forEach(function(x){ x.classList.toggle('on', x === b) });
    onPick(b.getAttribute('data-' + attr));
  });
}
function setTab(box, attr, val){
  box.querySelectorAll('button[data-' + attr + ']').forEach(function(x){
    var on = x.getAttribute('data-' + attr) === val; x.classList.toggle('on', on);
    if (on && box.scrollWidth > box.clientWidth) { var br = box.getBoundingClientRect(), xr = x.getBoundingClientRect(); box.scrollLeft += (xr.left - br.left) - (br.width - xr.width) / 2 }
  });
}
document.querySelectorAll('.ptabs').forEach(function(tb){
  tb.addEventListener('wheel', function(e){ if (tb.scrollWidth > tb.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { tb.scrollLeft += e.deltaY; e.preventDefault() } }, {passive: false});
});
function visible(pid){
  var p = $(pid); if (!p) return false;
  if (T.isMobile()) return p.classList.contains('show');
  return !p.classList.contains('off');
}
var COLORS = ['#e0b23c', '#6ea8ff', '#2fbf71', '#ef5350', '#a78bfa', '#f2cc60', '#56c1d6'];

/* ======================= layouts ======================= */
var PANELS = [
  {id:'p-mkt', code:'WEI', name:TX('fn_mkt')}, {id:'p-chart', code:'GP', name:TX('fn_chart')},
  {id:'p-crypto', code:'CRYPTO', name:TX('fn_crypto')}, {id:'p-news', code:'N', name:TX('fn_news')},
  {id:'p-eco', code:'ECO', name:TX('fn_eco')}, {id:'p-trd', code:'TRD', name:TX('fn_trd')},
  {id:'p-des', code:'DES', name:TX('fn_des')}, {id:'p-hp', code:'HP', name:TX('fn_hp')},
  {id:'p-eqs', code:'EQS', name:TX('fn_eqs')}, {id:'p-imap', code:'IMAP', name:TX('fn_imap')},
  {id:'p-gc', code:'GC', name:TX('fn_gc')}, {id:'p-my', code:'W', name:TX('fn_my')}, {id:'p-ana', code:'ECST', name:TX('fn_ana')},
  {id:'p-tech', code:'TECH', name:TX('fn_tech')}, {id:'p-mon', code:'MOV', name:TX('fn_mon')}, {id:'p-map', code:'MAP', name:TX('fn_map')},
  {id:'p-gex', code:'GEX', name:TX('fn_gex')}, {id:'p-flow', code:'FLOW', name:TX('fn_flow')},
  {id:'p-calc', code:'OVME', name:TX('fn_calc')}, {id:'p-nrg', code:'NRG', name:TX('fn_nrg')}, {id:'p-glob', code:'WF', name:TX('fn_glob')}, {id:'p-lab', code:'EQBT', name:TX('fn_lab')},
  {id:'p-all', code:'SCAN', name:TX('fn_all')}, {id:'p-fi', code:'FWCV', name:TX('fn_fi')}, {id:'p-wld', code:'CBQ', name:TX('fn_wld')}
];
var LAYOUTS = {
  '1': {cols:'minmax(330px,26%) 1fr minmax(320px,25%)', rows:'62% 38%', areas:'"a b c" "a d e"', slots:['a','b','c','d','e'],
        def:['p-mkt','p-chart','p-crypto','p-news','p-eco'],
        pref:{'p-des':'c','p-gc':'c','p-my':'c','p-crypto':'c','p-hp':'b','p-eqs':'b','p-imap':'b','p-ana':'b','p-chart':'b','p-news':'d','p-eco':'e','p-trd':'e','p-mkt':'a',
              'p-tech':'b','p-mon':'b','p-map':'b','p-gex':'b','p-flow':'b',
              'p-calc':'c','p-nrg':'b','p-glob':'b','p-lab':'b','p-all':'b','p-fi':'b','p-wld':'b'}},
  '4': {cols:'1fr 1fr', rows:'1fr 1fr', areas:'"a b" "c d"', slots:['a','b','c','d'], def:['p-chart','p-des','p-news','p-mkt'],
        pref:{'p-chart':'a','p-hp':'a','p-imap':'a','p-ana':'a','p-eqs':'c','p-des':'b','p-gc':'b','p-my':'d','p-mkt':'d','p-news':'c','p-eco':'d','p-trd':'d','p-crypto':'d',
              'p-tech':'a','p-mon':'c','p-map':'a','p-gex':'a','p-flow':'c',
              'p-calc':'b','p-nrg':'a','p-glob':'a','p-lab':'a','p-all':'a','p-fi':'a','p-wld':'a'}},
  '6': {cols:'1fr 1fr 1fr', rows:'1fr 1fr', areas:'"a b c" "d e f"', slots:['a','b','c','d','e','f'],
        def:['p-mkt','p-chart','p-des','p-news','p-eqs','p-my'],
        pref:{'p-mkt':'a','p-chart':'b','p-hp':'b','p-des':'c','p-news':'d','p-eqs':'e','p-imap':'e','p-ana':'e','p-my':'f','p-gc':'f','p-eco':'f','p-trd':'f','p-crypto':'a',
              'p-tech':'b','p-mon':'e','p-map':'b','p-gex':'b','p-flow':'e',
              'p-calc':'c','p-nrg':'b','p-glob':'e','p-lab':'b','p-all':'b','p-fi':'b','p-wld':'e'}},
  't': {cols:'minmax(300px,40%) 1fr', rows:'55% 45%', areas:'"a b" "c d"', slots:['a','b','c','d'], def:['p-mkt','p-chart','p-crypto','p-news'],
        pref:{'p-mkt':'a','p-chart':'b','p-hp':'b','p-imap':'b','p-eqs':'b','p-ana':'b','p-des':'c','p-gc':'c','p-my':'c','p-crypto':'c','p-news':'d','p-eco':'d','p-trd':'d',
              'p-tech':'b','p-mon':'b','p-map':'b','p-gex':'b','p-flow':'b',
              'p-calc':'c','p-nrg':'b','p-glob':'b','p-lab':'b','p-all':'b','p-fi':'b','p-wld':'b'}}
};
var RENDER = {};
var FN_ALL = [
  ['WEI', TX('fn_mkt'), 'p-mkt'], ['GP', TX('fn_chart'), 'p-chart'], ['CRYPTO', TX('fn_crypto'), 'p-crypto'], ['N', TX('fn_news'), 'p-news'],
  ['ECO', TX('fn_eco'), 'p-eco'], ['TRD', TX('m_trd'), 'p-trd'], ['DES', TX('m_des'), 'p-des'], ['HP', TX('m_hp'), 'p-hp'],
  ['COMP', TX('m_comp'), 'p-hp', 'COMP'], ['EQS', TX('m_eqs'), 'p-eqs'], ['IMAP', TX('m_imap'), 'p-imap', 'IMAP'], ['IMAP RU', TX('m_imap_ru'), 'p-imap', 'IMAP RU'],
  ['ECST', TX('m_ecst'), 'p-ana', 'ECST'], ['FXC', TX('m_fxc'), 'p-ana', 'FXC'], ['CORR', TX('m_corr'), 'p-ana', 'CORR'], ['OMON', TX('m_opt'), 'p-ana', 'OMON'],
  ['IPO', TX('m_ipo'), 'p-ana', 'IPO'], ['GC', TX('m_gc'), 'p-gc'],
  ['CB', TX('m_cb'), 'p-gc', 'CB'], ['WIRP', TX('m_wirp'), 'p-gc', 'WIRP'], ['W', TX('m_w'), 'p-my', 'W'],
  ['PORT', TX('m_port'), 'p-my', 'PORT'], ['PAPR', TX('m_papr'), 'p-my', 'PAPR'], ['ALRT', TX('m_alrt'), 'p-my', 'ALRT'],
  ['TECH', TX('m_tech'), 'p-tech', 'TECH'], ['VAP', TX('m_vap'), 'p-tech', 'VAP'], ['TRA', TX('m_tra'), 'p-tech', 'TRA'], ['TRAY', TX('m_tray'), 'p-tech', 'TRAY'],
  ['MOV', TX('m_mov'), 'p-mon', 'MOV'], ['MOST', TX('m_most'), 'p-mon', 'MOST'], ['MEMB', TX('m_memb'), 'p-mon', 'MEMB'], ['WPE', TX('m_wpe'), 'p-mon', 'WPE'],
  ['BI', TX('m_bi'), 'p-mon', 'BI'], ['FPC', TX('m_fpc'), 'p-mon', 'FPC'], ['CDR', TX('m_cdr'), 'p-mon', 'CDR'],
  ['WB', TX('m_wb'), 'p-gc', 'WB'], ['BTMM', TX('m_btmm'), 'p-gc', 'BTMM'], ['MMR', TX('m_mmr'), 'p-gc', 'MMR'], ['SRCH', TX('m_srch'), 'p-gc', 'SRCH'],
  ['MAP', TX('m_map'), 'p-map', 'MAP'], ['STORM', TX('m_storm'), 'p-map', 'STORM'], ['SHIP', TX('m_ship'), 'p-map', 'SHIP'],
  ['WETR', TX('m_wetr'), 'p-map', 'WETR'], ['MAP ECO', TX('m_mapeco'), 'p-map', 'MAP ECO'],
  ['GEX', TX('m_gex'), 'p-gex', 'GEX'], ['LVL', TX('m_lvl'), 'p-gex', 'LVL'], ['VOLS', TX('m_vols'), 'p-gex', 'VOLS'], ['GRK', TX('m_grk'), 'p-gex', 'GRK'],
  ['GEXH', TX('m_gexh'), 'p-gex', 'GEXH'], ['OBH', TX('m_obh'), 'p-flow', 'OBH'], ['BOOK', TX('m_book'), 'p-flow', 'BOOK'], ['FOOT', TX('m_foot'), 'p-flow', 'FOOT'],
  ['CVD', TX('m_cvd'), 'p-flow', 'CVD'], ['SPLC', TX('m_splc'), 'p-map', 'SPLC'], ['TANKERS', TX('m_tankers'), 'p-map', 'TANKERS'], ['SAT', TX('m_sat'), 'p-map', 'SAT'],
  ['OVME', TX('m_ovme'), 'p-calc', 'OVME'], ['YAS', TX('m_yas'), 'p-calc', 'YAS'], ['FXCA', TX('m_fxca'), 'p-calc', 'FXCA'], ['BETA', TX('m_beta'), 'p-calc', 'BETA'],
  ['NRG', TX('m_nrg'), 'p-nrg', 'NRG'], ['NGAS', TX('m_ngas'), 'p-nrg', 'NGAS'], ['IFMO', TX('m_ifmo'), 'p-nrg', 'IFMO'], ['WIRA', TX('m_wira'), 'p-nrg', 'WIRA'],
  ['FOMC', TX('m_fomc'), 'p-gc', 'FOMC'], ['WF', TX('m_wf'), 'p-glob', 'WF'], ['GMM', TX('m_gmm'), 'p-glob', 'GMM'], ['WCR', TX('m_wcr'), 'p-glob', 'WCR'],
  ['WBG', TX('m_wbg'), 'p-glob', 'WBG'], ['EQBT', TX('m_eqbt'), 'p-lab', 'EQBT'], ['HS', TX('m_hs'), 'p-lab', 'HS'], ['GF', TX('m_gf'), 'p-lab', 'GF'],
  ['TK', TX('m_tk'), 'p-lab', 'TK'], ['LAST', TX('m_last'), 'p-lab', 'LAST'], ['GRAB', TX('m_grab'), null, 'GRAB'],
  ['SCAN', TX('m_scan'), 'p-all', 'SCAN'], ['SCAN EU', TX('m_scan_eu'), 'p-all', 'SCAN EU'], ['SCAN ASIA', TX('m_scan_as'), 'p-all', 'SCAN ASIA'],
  ['SCAN CRYPTO', TX('m_scan_cr'), 'p-all', 'SCAN CRYPTO'],
  ['FWCV', TX('m_fwcv'), 'p-fi', 'FWCV'], ['WBI', TX('m_wbi'), 'p-fi', 'WBI'], ['DDIS', TX('m_ddis'), 'p-fi', 'DDIS'], ['FRD', TX('m_frd'), 'p-fi', 'FRD'],
  ['CCRV', TX('m_ccrv'), 'p-fi', 'CCRV'], ['CBQ', TX('m_cbq'), 'p-wld', 'CBQ'], ['OECD', TX('m_oecd'), 'p-wld', 'OECD'], ['HIVG', TX('m_hivg'), 'p-wld', 'HIVG'],
  ['EMI', TX('m_emi'), 'p-wld', 'EMI'],
  ['HELP', TX('m_help'), null, 'HELP']
];
var Layout = (function(){
  var st = {mode: '1', assign: {}, size: {}, float: {}};
  try { var saved = JSON.parse(store('layout2') || 'null'); if (saved && saved.assign) st = saved } catch(e){}
  if (!st.size || typeof st.size !== 'object') st.size = {};
  if (!st.float || typeof st.float !== 'object') st.float = {};
  Object.keys(st.float).forEach(function(pid){
    var f = st.float[pid], ok = PANELS.some(function(p){ return p.id === pid }) && f && ['x', 'y', 'w', 'h'].every(function(k){ return typeof f[k] === 'number' && isFinite(f[k]) });
    if (!ok || !(f.w > 0 && f.h > 0)) delete st.float[pid]; else f.z = typeof f.z === 'number' && isFinite(f.z) ? Math.min(f.z, 10000) : 30;
  });
  if (!LAYOUTS[st.mode] || st.mode === 't') st.mode = '1';
  var activeSlot = null, gut = [];
  function mode(){ return window.matchMedia('(max-width:1100px)').matches ? 't' : st.mode }
  function assign(m){
    var L = LAYOUTS[m], a = st.assign[m];
    if (!a || a.length !== L.slots.length || a.some(function(p){ return p && !$(p) })) a = st.assign[m] = L.def.slice();
    return a;
  }
  function save(){ store('layout2', JSON.stringify(st)) }
  function grid(L){ return L.areas.match(/"[^"]*"/g).map(function(r){ return r.slice(1, -1).trim().split(/\s+/) }) }
  function sizes(m){
    var s = st.size[m], g = grid(LAYOUTS[m]);
    return s && s.cols && s.rows && s.cols.length === g[0].length && s.rows.length === g.length ? s : null;
  }
  function fr(x){ return 'minmax(0,' + Math.max(1, Math.round(x)) + 'fr)' }
  function apply(){
    var main = $('main');
    clearGutters();
    [].slice.call(main.querySelectorAll('.slot-empty')).forEach(function(n){ n.remove() });
    if (T.isMobile()) {
      var shown = [].slice.call(document.querySelectorAll('.panel.show'));
      var keep = shown.length === 1 ? shown[0] : (document.querySelector('.panel.focus') || $('p-mkt'));
      document.querySelectorAll('.panel').forEach(function(p){ unfloatNode(p); p.classList.remove('off'); p.style.gridArea = ''; p.classList.toggle('show', p === keep) });
      document.querySelectorAll('#tabs button[data-p]').forEach(function(b){ b.classList.toggle('on', b.dataset.p === keep.id) });
      return;
    }
    var m = mode(), L = LAYOUTS[m], a = assign(m), sz = sizes(m);
    a.forEach(function(pid, i){ if (pid && st.float[pid]) a[i] = null });
    main.style.gridTemplateColumns = sz ? sz.cols.map(fr).join(' ') : L.cols;
    main.style.gridTemplateRows = sz ? sz.rows.map(fr).join(' ') : L.rows;
    main.style.gridTemplateAreas = L.areas;
    PANELS.forEach(function(p){
      var node = $(p.id), i = a.indexOf(p.id);
      if (!node) return;
      if (st.float[p.id]) { floatNode(node, st.float[p.id]); return }
      unfloatNode(node);
      if (i >= 0) { node.style.gridArea = L.slots[i]; node.classList.remove('off'); node.classList.add('show'); node.dataset.slot = L.slots[i] }
      else { node.classList.add('off'); node.style.gridArea = ''; delete node.dataset.slot }
    });
    var allEmpty = a.every(function(p){ return !p });
    L.slots.forEach(function(s, i){ if (!a[i]) main.appendChild(emptySlot(s, allEmpty)) });
    document.querySelectorAll('#lay button[data-l]').forEach(function(b){ b.classList.toggle('on', b.dataset.l === st.mode) });
    a.concat(Object.keys(st.float)).forEach(function(pid){ if (pid) try { renderPanel(pid) } catch(e){ console.error(e) } });
    drawGutters();
    clearTimeout(apply._t); apply._t = setTimeout(sizeChanged, 60);
  }
  function sizeChanged(){ Layout._internal = true; try { window.dispatchEvent(new Event('resize')) } finally { Layout._internal = false } }

  function emptySlot(s, allEmpty){
    var d = el('div', 'slot-empty'); d.style.gridArea = s; d.dataset.slot = s;
    d.appendChild(el('div', 'h', TX('empty_slot')));
    var b = el('button', 'add', TX('add_fn')); b.type = 'button';
    b.onclick = function(e){ e.stopPropagation(); pickFn(b, s) };
    d.appendChild(b);
    if (allEmpty) { var r = el('button', 'reset', TX('reset_link')); r.type = 'button'; r.onclick = function(){ reset() }; d.appendChild(r) }
    d.addEventListener('mousedown', function(){ activeSlot = s });
    return d;
  }

  function clearGutters(){ gut.forEach(function(g){ g.remove() }); gut = [] }
  function drawGutters(){
    clearGutters();
    if (T.isMobile()) return;
    var main = $('main'), cs = getComputedStyle(main), g = grid(LAYOUTS[mode()]);
    var cw = cs.gridTemplateColumns.split(' ').map(parseFloat), rh = cs.gridTemplateRows.split(' ').map(parseFloat);
    if (cw.length !== g[0].length || rh.length !== g.length || cw.some(isNaN) || rh.some(isNaN)) return;
    var gx = parseFloat(cs.columnGap) || 0, gy = parseFloat(cs.rowGap) || 0, px = parseFloat(cs.paddingLeft) || 0, py = parseFloat(cs.paddingTop) || 0;
    var x0 = [], y0 = [], acc = px;
    cw.forEach(function(w){ x0.push(acc); acc += w + gx });
    acc = py; rh.forEach(function(h){ y0.push(acc); acc += h + gy });
    function segments(n, differs){ var out = [], from = -1; for (var j = 0; j <= n; j++) { if (j < n && differs(j)) { if (from < 0) from = j } else if (from >= 0) { out.push([from, j - 1]); from = -1 } } return out }
    for (var k = 0; k < cw.length - 1; k++) segments(g.length, function(j){ return g[j][k] !== g[j][k + 1] }).forEach(function(sg){
      add('v', k, x0[k + 1] - gx / 2, y0[sg[0]], y0[sg[1]] + rh[sg[1]] - y0[sg[0]]);
    });
    for (var r = 0; r < rh.length - 1; r++) segments(g[0].length, function(j){ return g[r][j] !== g[r + 1][j] }).forEach(function(sg){
      add('h', r, y0[r + 1] - gy / 2, x0[sg[0]], x0[sg[1]] + cw[sg[1]] - x0[sg[0]]);
    });
    function add(kind, k, at, from, len){
      var d = el('div', 'gutter ' + kind); d.dataset.k = k;
      if (kind === 'v') { d.style.left = at + 'px'; d.style.top = from + 'px'; d.style.height = len + 'px' }
      else { d.style.top = at + 'px'; d.style.left = from + 'px'; d.style.width = len + 'px' }
      d.addEventListener('pointerdown', function(e){ startResize(e, d, kind, k) });
      d.addEventListener('dblclick', function(){ delete st.size[mode()]; save(); apply() });
      main.appendChild(d); gut.push(d);
    }
  }
  function startResize(e, d, kind, k){
    if (e.button !== 0) return;
    e.preventDefault();
    var main = $('main'), cs = getComputedStyle(main);
    var cols = cs.gridTemplateColumns.split(' ').map(parseFloat), rows = cs.gridTemplateRows.split(' ').map(parseFloat);
    var v = kind === 'v', start = (v ? cols : rows).slice(), pos0 = v ? e.clientX : e.clientY, MIN = v ? 160 : 90, now = start, t = 0, moved = false;
    d.classList.add('drag'); document.body.classList.add(v ? 'resizing-v' : 'resizing-h');
    try { d.setPointerCapture(e.pointerId) } catch(err){}
    function move(ev){
      if (!moved && Math.abs((v ? ev.clientX : ev.clientY) - pos0) < 3) return;
      moved = true;
      var pair = start[k] + start[k + 1], x = Math.max(MIN, Math.min(pair - MIN, start[k] + (v ? ev.clientX : ev.clientY) - pos0));
      now = start.slice(); now[k] = x; now[k + 1] = pair - x;
      main.style[v ? 'gridTemplateColumns' : 'gridTemplateRows'] = now.map(fr).join(' ');
      if (!t) t = setTimeout(function(){ t = 0; sizeChanged() }, 120);
    }
    function up(){
      d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-v', 'resizing-h');
      d.classList.remove('drag');
      if (!moved) return;
      st.size[mode()] = {cols: v ? now : cols, rows: v ? rows : now};
      save(); drawGutters(); sizeChanged();
    }
    d.addEventListener('pointermove', move); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
  }

  /* ---------- floating windows: over the grid, moved by the title, sized by the corner ---------- */
  var topZ = 30;
  Object.keys(st.float).forEach(function(pid){ topZ = Math.max(topZ, st.float[pid].z || 30) });
  function fit(f){
    var main = $('main'), W = main.clientWidth, H = main.clientHeight;
    f.w = Math.max(Math.min(300, W), Math.min(W, f.w)); f.h = Math.max(Math.min(200, H), Math.min(H, f.h));
    f.x = Math.max(0, Math.min(W - f.w, f.x)); f.y = Math.max(0, Math.min(H - f.h, f.y));
    return f;
  }
  function floatNode(node, f){
    fit(f);
    node.classList.add('floating', 'show'); node.classList.remove('off'); node.style.gridArea = ''; delete node.dataset.slot;
    node.style.left = f.x + 'px'; node.style.top = f.y + 'px'; node.style.width = f.w + 'px'; node.style.height = f.h + 'px'; node.style.zIndex = f.z || 30;
    var b = node.querySelector('.ph .pfloat'); if (b) b.textContent = '▣';
  }
  function unfloatNode(node){
    if (!node.classList.contains('floating')) return;
    node.classList.remove('floating'); ['left', 'top', 'width', 'height', 'zIndex'].forEach(function(k){ node.style[k] = '' });
    var b = node.querySelector('.ph .pfloat'); if (b) b.textContent = '⧉';
  }
  function raise(pid){
    var f = st.float[pid], node = $(pid); if (!f || !node) return;
    if ((f.z || 0) < topZ) { f.z = ++topZ; node.style.zIndex = f.z; save() }
  }
  function float(pid){
    if (T.isMobile()) return;
    var node = $(pid), main = $('main'); if (!node || st.float[pid]) return;
    var r = node.classList.contains('off') ? null : node.getBoundingClientRect(), mr = main.getBoundingClientRect();
    var f = r ? {x: r.left - mr.left + 24, y: r.top - mr.top + 24, w: r.width, h: r.height} : {x: mr.width * 0.2, y: mr.height * 0.12, w: mr.width * 0.5, h: mr.height * 0.6};
    f.z = ++topZ; st.float[pid] = fit(f);
    save(); apply(); focus(pid);
  }
  function dock(pid, slot){
    if (!st.float[pid]) return;
    delete st.float[pid];
    unfloatNode($(pid)); $(pid).classList.add('off');
    place(pid, slot);
  }
  function moveFloat(pid, x, y){ var f = st.float[pid]; if (!f) return; f.x = x; f.y = y; fit(f); var n = $(pid); n.style.left = f.x + 'px'; n.style.top = f.y + 'px' }
  function sizeFloat(pid, w, h){ var f = st.float[pid]; if (!f) return; f.w = w; f.h = h; fit(f); var n = $(pid); n.style.width = f.w + 'px'; n.style.height = f.h + 'px' }
  function isFloat(pid){ return !!st.float[pid] }

  function focus(pid){
    var p = $(pid); if (!p) return;
    p.classList.add('focus'); setTimeout(function(){ p.classList.remove('focus') }, 1200);
    if (p.dataset.slot) activeSlot = p.dataset.slot;
  }
  function place(pid, slot){
    if (T.isMobile()) return;
    if (st.float[pid] && !slot) { raise(pid); focus(pid); renderPanel(pid); return }
    if (st.float[pid]) { delete st.float[pid]; unfloatNode($(pid)) }
    var m = mode(), L = LAYOUTS[m], a = assign(m);
    if (a.indexOf(pid) >= 0 && !slot) { focus(pid); renderPanel(pid); return }
    var empty = L.slots.filter(function(s, i){ return !a[i] });
    var target = slot || (empty.length ? [L.pref[pid], activeSlot].filter(function(s){ return empty.indexOf(s) >= 0 })[0] || empty[0]
      : L.pref[pid] || activeSlot || L.slots[1]);
    var ti = L.slots.indexOf(target); if (ti < 0) ti = 1;
    var cur = a.indexOf(pid);
    if (cur >= 0) a[cur] = a[ti];
    a[ti] = pid;
    save(); apply(); focus(pid);
    if (pid === 'p-chart' && !$('ownc')) T.openChart(T.curChart(), null, true);
  }
  function close(pid){
    if (st.float[pid]) { delete st.float[pid]; var n = $(pid); unfloatNode(n); n.classList.add('off'); n.classList.remove('show'); save(); return }
    var a = assign(mode()), i = a.indexOf(pid);
    if (i < 0) return;
    a[i] = null; save(); apply();
  }
  function closeAll(){ var a = assign(mode()); for (var i = 0; i < a.length; i++) a[i] = null; st.float = {}; save(); apply() }
  function reset(){ var m = mode(); st.assign[m] = LAYOUTS[m].def.slice(); delete st.size[m]; st.float = {}; save(); apply() }
  function swap(s1, s2){
    var m = mode(), L = LAYOUTS[m], a = assign(m), i = L.slots.indexOf(s1), j = L.slots.indexOf(s2);
    if (i < 0 || j < 0 || i === j) return;
    var x = a[i]; a[i] = a[j]; a[j] = x; save(); apply();
    if (a[j]) focus(a[j]);
  }
  function setMode(m){ if (!LAYOUTS[m] || m === 't') return; st.mode = m; save(); apply() }
  function slotOf(pid){ var p = $(pid); return p && p.dataset.slot }
  return {apply: apply, place: place, setMode: setMode, focus: focus, slotOf: slotOf, mode: function(){ return st.mode },
    setActive: function(s){ activeSlot = s }, close: close, closeAll: closeAll, reset: reset, swap: swap, drawGutters: drawGutters,
    float: float, dock: dock, raise: raise, isFloat: isFloat, moveFloat: moveFloat, sizeFloat: sizeFloat, saveFloat: save, fitAll: function(){ Object.keys(st.float).forEach(function(pid){ var n = $(pid); if (n) floatNode(n, st.float[pid]) }) },
    floatState: function(pid){ return st.float[pid] ? JSON.parse(JSON.stringify(st.float[pid])) : null }};
})();
window.Layout = Layout;

function pickFn(anchor, slot){
  var items = FN_ALL.filter(function(f){ return f[2] }).map(function(f){ return {code: f[0], name: f[1], pid: f[2], cmd: f[3]} });
  openMenu(anchor, items, function(it){
    if (slot) Layout.place(it.pid, slot);
    if (it.cmd) T.runCommand(it.cmd); else T.show(it.pid);
  }, TX('pick_head'));
}

function openMenu(anchor, items, onPick, head){
  closeMenu();
  var m = el('div', 'menu'); m.id = 'fnmenu';
  if (head) m.appendChild(el('div', 'mh', head));
  items.forEach(function(it){
    var b = el('button'); b.appendChild(el('b', null, it.code)); b.appendChild(el('span', null, it.name));
    b.onclick = function(e){ e.stopPropagation(); closeMenu(); onPick(it) }; m.appendChild(b);
  });
  document.body.appendChild(m);
  var r = anchor.getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(r.left, window.innerWidth - m.offsetWidth - 4)) + 'px';
  m.style.top = Math.max(4, Math.min(r.bottom + 2, window.innerHeight - m.offsetHeight - 4)) + 'px';
  setTimeout(function(){ document.addEventListener('click', closeMenu, {once: true}) }, 0);
}
function closeMenu(){ var m = $('fnmenu'); if (m) m.remove() }
document.querySelectorAll('.panel').forEach(function(p){
  var ph = p.querySelector('.ph'); if (!ph) return;
  var b = el('button', 'pick', '▾');
  var code = ph.querySelector('.code');
  if (code && code.nextSibling) ph.insertBefore(b, code.nextSibling); else ph.appendChild(b);
  b.onclick = function(e){ e.stopPropagation(); pickFn(b, p.dataset.slot) };
  var fl = el('button', 'pfloat', '⧉'); fl.type = 'button';
  fl.onclick = function(e){ e.stopPropagation(); if (Layout.isFloat(p.id)) Layout.dock(p.id); else Layout.float(p.id) };
  ph.appendChild(fl);
  var x = el('button', 'pclose', '✕'); x.type = 'button';
  x.onclick = function(e){ e.stopPropagation(); Layout.close(p.id) };
  ph.appendChild(x);
  var rz = el('div', 'fresize'); p.appendChild(rz);
  rz.addEventListener('pointerdown', function(e){
    if (!Layout.isFloat(p.id) || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    var f = Layout.floatState(p.id), x0 = e.clientX, y0 = e.clientY, t = 0;
    try { rz.setPointerCapture(e.pointerId) } catch(err){}
    document.body.classList.add('fsizing');
    function move(ev){ Layout.sizeFloat(p.id, f.w + ev.clientX - x0, f.h + ev.clientY - y0); if (!t) t = setTimeout(function(){ t = 0; window.dispatchEvent(new Event('resize')) }, 120) }
    function up(){ rz.removeEventListener('pointermove', move); rz.removeEventListener('pointerup', up); rz.removeEventListener('pointercancel', up);
      document.body.classList.remove('fsizing'); Layout.saveFloat(); window.dispatchEvent(new Event('resize')) }
    rz.addEventListener('pointermove', move); rz.addEventListener('pointerup', up); rz.addEventListener('pointercancel', up);
  });
  p.addEventListener('pointerdown', function(){ if (Layout.isFloat(p.id)) Layout.raise(p.id) }, true);
  p.addEventListener('mousedown', function(){ if (p.dataset.slot) Layout.setActive(p.dataset.slot) });
  ph.addEventListener('pointerdown', function(e){
    if (!Layout.isFloat(p.id) || e.button !== 0 || e.target.closest('button, input, select, a, textarea, label')) return;
    var f = Layout.floatState(p.id), x0 = e.clientX, y0 = e.clientY;
    document.body.classList.add('fmoving');
    function move(ev){ Layout.moveFloat(p.id, f.x + ev.clientX - x0, f.y + ev.clientY - y0) }
    function up(){ document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.body.classList.remove('fmoving'); Layout.saveFloat() }
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
  ph.addEventListener('dblclick', function(e){ if (Layout.isFloat(p.id) && !e.target.closest('button, input, select, a')) Layout.dock(p.id) });
  ph.addEventListener('pointerdown', function(e){
    if (T.isMobile() || e.button !== 0 || !p.dataset.slot || e.target.closest('button, input, select, a, textarea, label')) return;
    var x0 = e.clientX, y0 = e.clientY, dragging = false, over = null;
    function target(ev){
      var n = document.elementFromPoint(ev.clientX, ev.clientY);
      n = n && n.closest('.panel[data-slot], .slot-empty');
      return n && n !== p ? n : null;
    }
    function move(ev){
      if (!dragging && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 8) return;
      if (!dragging) { dragging = true; p.classList.add('dragging'); document.body.classList.add('moving') }
      var t = target(ev);
      if (t !== over) { if (over) over.classList.remove('drop'); over = t; if (over) over.classList.add('drop') }
    }
    function up(){
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      if (!dragging) return;
      p.classList.remove('dragging'); document.body.classList.remove('moving');
      if (over) { over.classList.remove('drop'); Layout.swap(p.dataset.slot, over.dataset.slot) }
    }
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
});
var phStyle = document.createElement('style');
phStyle.textContent = '@media (max-width:760px){ .ph .pick{display:none} }';
document.head.appendChild(phStyle);
document.querySelectorAll('#lay button').forEach(function(b){
  b.onclick = function(){
    if (b.dataset.l) Layout.setMode(b.dataset.l);
    else if (b.dataset.act === 'close') Layout.closeAll();
    else if (b.dataset.act === 'reset') Layout.reset();
  };
});
document.querySelectorAll('.ph .swap').forEach(function(b){
  b.onclick = function(e){ e.stopPropagation(); var p = b.closest('.panel'); if (!T.isMobile() && p.dataset.slot) Layout.place(b.dataset.to, p.dataset.slot); else T.show(b.dataset.to) };
});
var rzT = null, rzReal = false;
window.addEventListener('resize', function(){
  if (!Layout._internal) rzReal = true;
  clearTimeout(rzT); rzT = setTimeout(function(){
    var was = Layout._mob, real = rzReal; Layout._mob = T.isMobile(); rzReal = false;
    if (real && (was !== Layout._mob || !Layout._mob)) { Layout.apply() }
    else if (!Layout._mob) Layout.fitAll();
    redrawCanvases();
    if (visible('p-imap')) renderImap();
  }, 150);
});

(function(){
  var list = $('fnlist');
  var FN = FN_ALL;
  FN.forEach(function(f){
    var b = el('button'); b.appendChild(el('b', null, f[0])); b.appendChild(el('span', null, f[1]));
    b.onclick = function(){ $('ov-fn').classList.remove('on'); if (f[3]) T.runCommand(f[3]); else T.show(f[2]) };
    list.appendChild(b);
  });
  $('b-more').onclick = function(){ T.openOverlay('ov-fn') };
})();

(function(){
  var bar = $('fbar'); if (!bar) return;
  var FAV = [['WEI', 'fn_mkt'], ['GP', 'fn_chart'], ['N', 'fn_news'], ['ECO', 'fn_eco'], ['TECH', 'fn_tech'], ['GEX', 'm_gex'], ['LVL', 'm_lvl'], ['VOLS', 'm_vols'],
    ['HEAT BTC', 'm_obh'], '|', ['FOOT BTC', 'm_foot'], ['CVD BTC', 'm_cvd'], ['DES', 'fn_des'], ['EQS', 'm_eqs'], ['MAP', 'm_map'], ['SPLC', 'm_splc'], ['PAPR', 'm_papr'], ['HELP', 'm_help']];
  var n = 0;
  FAV.forEach(function(f){
    if (f === '|') { bar.appendChild(el('span', 'sep')); return }
    var b = el('button', null, f[0].replace(/ BTC$/, '')); b.type = 'button';
    if (n < 9) b.appendChild(el('i', null, String(n + 1)));
    b.onclick = function(){ T.runCommand(f[0]) };
    bar.appendChild(b); n++;
  });
  var keys = FAV.filter(function(f){ return f !== '|' }).slice(0, 9);
  document.addEventListener('keydown', function(e){
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    var m = /^Digit([1-9])$/.exec(e.code || ''); if (!m) return;
    var f = keys[+m[1] - 1]; if (!f) return;
    e.preventDefault(); T.runCommand(f[0]);
  });
})();

/* ======================= DES: company ======================= */
var des = {sym: '', tab: 'DES', data: null, faMode: 'q', loadingSym: ''};
var MOEX_TABS = {};
function openDes(sym, tab){
  sym = upSym(sym || des.sym);
  if (tab) des.tab = tab;
  setTab($('des-tabs'), 't', des.tab);
  T.show('p-des');
  if (!sym) return renderDes();
  if (sym !== des.sym || !des.data) { des.sym = sym; des.data = null; loadDes() } else renderDes();
}
function loadDes(){ return within('p-des', loadDes, loadDes0) }
function loadDes0(){
  var box = $('des-body'), sym = des.sym;
  $('des-title').textContent = TX('company_x', sym);
  if (!T.api()) return noApi(box, TX('co_card'));
  loading(box, TX('loading_x', sym));
  des.loadingSym = sym;
  api('/api/company?s=' + encodeURIComponent(sym) + (I.q ? '&' + I.q : ''), {ttl: 120, keep: 6 * 3600}).then(function(d){
    if (des.sym !== sym) return;
    des.data = d; des.sym = (d.s || sym); renderDes();
  }).catch(function(e){
    if (des.sym !== sym) return;
    siteCompany(sym).then(function(d){
      if (des.sym !== sym) return;
      d.offlineWhy = e && e.message || ''; des.data = d; renderDes();
    }).catch(function(){ errBox(box, e) });
  });
}
function siteCompany(sym){
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) return Promise.reject(new Error('no file'));
  var opt = function(name){ return page(name, 600).catch(function(){ return null }) };
  return Promise.all([page('co/' + sym + '.json', 600), opt('fin/' + sym + '.json'), opt('opt/' + sym + '.json'), opt('stocks.json')]).then(function(a){
    var co = a[0], row = ((a[3] || {}).stocks || []).filter(function(x){ return x.s === sym })[0] || {}, cp = co.profile || {}, nx = co.next;
    var m = {};
    ['pe', 'fpe', 'ps', 'pb', 'dy', 'beta', 'eps', 'epsg', 'revg', 'roe', 'nm', 'gm', 'de', 'h52', 'l52', 'r5d', 'r13w', 'r52', 'rytd', 'mcap'].forEach(function(k){ if (row[k] != null) m[k] = row[k] });
    return {ok: true, s: sym, kind: 'us', offline: true, co: co, fin: a[1] || undefined, opt: a[2] || undefined, m: m,
      profile: {name: cp.name || row.n || sym, ind: row.sec ? I.sector(row.sec) : '', web: cp.website || cp.web || ''},
      quote: row.px != null ? {px: row.px, ch: row.ch} : {},
      next: nx && nx.date ? {date: nx.date, eps_e: nx.eps && nx.eps.avg, rev_e: nx.rev && nx.rev.avg} : null};
  });
}
tabs($('des-tabs'), 't', function(t){ des.tab = t; renderDes() });
function symAsk(box, go){
  var f = el('form', 'frm'), i = el('input', 't'); f.autocomplete = 'off';
  i.placeholder = TX('ticker'); i.style.width = '170px'; f.appendChild(i);
  var b = el('button', 'btn solid', 'GO'); b.type = 'submit'; f.appendChild(b);
  f.onsubmit = function(e){ e.preventDefault(); if (i.value.trim()) go(i.value.trim()) };
  clear(box).appendChild(f);
  setTimeout(function(){ if (!T.isMobile()) i.focus() }, 0);
}
function renderDes(){
  var box = $('des-body');
  var d = des.data;
  if (!d) { if (!des.sym) symAsk(box, function(s){ openDes(s) }); return }
  var p = d.profile || {}, q = d.quote || {};
  $('des-title').textContent = (p.name || d.s) + ' · ' + d.s;
  $('des-sub').textContent = q.px != null ? (d.kind === 'moex' ? '' : '$') + price(q.px) + (d.kind === 'moex' ? ' ₽' : '') + ' ' + pct(q.ch) : '';
  clear(box);
  if (d.kind === 'moex' && des.tab !== 'DES' && !MOEX_TABS[des.tab]) { box.appendChild(el('div', 'empty', TX('moex_only_des'))); return }
  if (d.offline) { var off = el('div', 'note', TX('co_offline') + (d.offlineWhy ? ' (' + d.offlineWhy + ')' : '')); off.style.color = 'var(--amber, #f5a623)'; box.appendChild(off) }
  (DES_TABS[des.tab] || desMain)(box, d);
  if (des.scrollTo) { var target = $(des.scrollTo); des.scrollTo = null; if (target) target.scrollIntoView({block: 'start'}) }
}
var DES_TABS = {DES: desMain, FA: desFa, ERN: desErn, EE: desEe, ANR: desAnr, CN: desCn, HDS: desHds, DVD: desDvd, OMON: desOmon, RV: desRv, CF: desCf};
function kv(box, pairs){
  var g = el('div', 'kv');
  pairs.forEach(function(x){ if (!x) return; var c = el('div'); c.appendChild(el('span', null, x[0])); var b = el('b', x[2] || null, x[1]); c.appendChild(b); if (x[3]) c.title = x[3]; g.appendChild(c) });
  box.appendChild(g);
}
function consensus(anr){
  var r = anr && anr[0]; if (!r) return null;
  var n = r.sb + r.b + r.h + r.s + r.ss; if (!n) return null;
  var sc = (r.sb * 5 + r.b * 4 + r.h * 3 + r.s * 2 + r.ss) / n;
  return {n: n, score: sc, word: TX('rec')[sc >= 4.2 ? 0 : sc >= 3.6 ? 1 : sc >= 2.8 ? 2 : sc >= 2.2 ? 3 : 4], r: r};
}
var ANR_COL = ['#0f7a3e', '#2fbf71', '#8b95a7', '#e07a3c', '#ef5350'];
function anrBar(r, n){
  var bar = el('div', 'anr-bar');
  [r.sb, r.b, r.h, r.s, r.ss].forEach(function(v, i){ if (!v) return; var x = el('i'); x.style.width = (v / n * 100) + '%'; x.style.background = ANR_COL[i]; x.title = v; bar.appendChild(x) });
  return bar;
}
function desMain(box, d){
  var p = d.profile || {}, q = d.quote || {}, m = d.m || {};
  var head = el('div', 'co-head');
  head.appendChild(el('span', 'tk', d.s)); head.appendChild(el('span', 'nm', p.name || ''));
  if (q.px != null) { head.appendChild(el('span', 'px', (d.kind === 'moex' ? '' : '$') + price(q.px) + (d.kind === 'moex' ? ' ₽' : ''))); head.appendChild(el('span', cls(q.ch), pct(q.ch) + TX('today_ch'))) }
  var meta = el('div', 'meta', [p.ind, p.exch && String(p.exch).replace(/ - .*$/, ''), p.country, p.ipo ? 'IPO ' + dmy(p.ipo) : '', p.isin ? 'ISIN ' + p.isin : '', p.type].filter(Boolean).join(' · '));
  if (/^https?:\/\//i.test(p.web || '')) { var a = el('a', null, ' ' + p.web.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')); a.href = p.web; a.target = '_blank'; a.rel = 'noopener'; meta.appendChild(document.createTextNode(' · ')); meta.appendChild(a) }
  head.appendChild(meta); box.appendChild(head);
  var co = d.co || {}, cp = co.profile || {}, wk = (co.wiki || {})[I.ru ? 'ru' : 'en'];
  var about = (wk && wk.x) || cp.summary;
  if (about) {
    var ab = el('div', 'about', about.length > 700 ? about.slice(0, 700).replace(/\s+\S*$/, '') + '…' : about);
    var src = el('span', 'src', '— ');
    if (wk && /^https?:\/\//i.test(wk.url || '')) { var wa = el('a', null, TX('wiki_src')); wa.href = wk.url; wa.target = '_blank'; wa.rel = 'noopener'; src.appendChild(wa) } else src.appendChild(document.createTextNode(TX('about_src')));
    ab.appendChild(src); box.appendChild(ab);
  }
  if (d.kind === 'moex') {
    kv(box, [[TX('k_lot'), p.lot ? p.lot + TX('k_pcs') : '—'], [TX('k_issue'), p.issue ? fmt(p.issue, 0) + TX('k_pcs') : '—'], [TX('k_mcap'), p.issue && q.px ? money(p.issue * q.px, '₽') : '—'],
      [TX('k_list'), p.list ? TX('k_level', p.list) : '—'], [TX('k_dayhi'), price(q.h)], [TX('k_daylo'), price(q.l)]]);
  } else {
    kv(box, [
      [TX('k_mcap'), money((m.mcap || p.mcap) * 1e6)], ['P/E', num(m.pe, 1)], [TX('k_fpe'), num(m.fpe, 1)],
      ['P/S', num(m.ps, 1)], ['P/B', num(m.pb, 1)], ['EV/EBITDA', num(m.evebitda, 1)],
      [TX('k_div'), m.dy ? num(m.dy, 2) + '%' : TX('k_none')], [TX('k_beta'), num(m.beta, 2)], [TX('k_eps'), m.eps != null ? '$' + num(m.eps, 2) : '—'],
      [TX('k_revg'), pct(m.revg, 1), cls(m.revg)], [TX('k_epsg'), pct(m.epsg, 1), cls(m.epsg)], ['ROE', m.roe != null ? num(m.roe, 1) + '%' : '—'],
      [TX('k_gm'), m.gm != null ? num(m.gm, 1) + '%' : '—'], [TX('k_om'), m.om != null ? num(m.om, 1) + '%' : '—'], [TX('k_nm'), m.nm != null ? num(m.nm, 1) + '%' : '—'],
      [TX('k_de'), num(m.de, 2)], [TX('k_cr'), num(m.cr, 2)], [TX('k_shares'), p.shares ? fmt(p.shares, 0) + TX('k_mln') : '—'],
      [TX('k_5d'), pct(m.r5d), cls(m.r5d)], [TX('k_3m'), pct(m.r13w), cls(m.r13w)], [TX('k_ytd'), pct(m.rytd), cls(m.rytd)], [TX('k_1y'), pct(m.r52), cls(m.r52)]
    ]);
    if (m.h52 && m.l52 && q.px) {
      var r = el('div', 'r52'), pos = Math.max(0, Math.min(1, (q.px - m.l52) / ((m.h52 - m.l52) || 1)));
      r.appendChild(el('div', null, TX('r52_title')));
      var bar = el('div', 'bar'), mark = el('i'); mark.style.left = 'calc(' + (pos * 100) + '% - 1px)'; bar.appendChild(mark); r.appendChild(bar);
      var ends = el('div', 'ends'); ends.appendChild(el('span', null, '$' + price(m.l52) + (m.l52d ? ' · ' + dmShort(m.l52d) : ''))); ends.appendChild(el('span', null, '$' + price(m.h52) + (m.h52d ? ' · ' + dmShort(m.h52d) : ''))); r.appendChild(ends);
      box.appendChild(r);
    }
    var c = consensus(d.anr);
    var blk = el('div', 'blk');
    if (c) {
      blk.appendChild(el('h4', null, TX('anr_line', c.word, fmt(c.score, 1), c.n)));
      blk.appendChild(anrBar(c.r, c.n));
    }
    if (co.targets && co.targets.mean && q.px) blk.appendChild(targetBar(co.targets, q.px));
    if (d.next) blk.appendChild(el('div', null, TX('next_rep') + dmy(d.next.date) + (d.next.hour === 'bmo' ? TX('bmo') : d.next.hour === 'amc' ? TX('amc') : '') +
      (d.next.eps_e != null ? TX('eps_fcst') + num(d.next.eps_e, 2) : '') + (d.next.rev_e ? TX('rev_fcst') + money(d.next.rev_e) : '')));
    if (blk.childNodes.length) box.appendChild(blk);
  }
  var act = el('div', 'actions');
  [[TX('a_chart'), function(){ T.openChart(d.s, d.s) }], ['HP', function(){ openHP(d.s) }], [TX('a_watch'), function(){ My.addWatch([d.s]); My.open('W') }],
   [TX('a_alert'), function(){ My.open('ALRT', d.s + ' > ' + (q.px ? String(+(q.px * 1.05).toPrecision(4)) : '')) }],
   [TX('a_port'), function(){ My.open('PORT', d.s) }]].forEach(function(x){ var b = el('button', null, x[0]); b.onclick = x[1]; act.appendChild(b) });
  box.appendChild(act);
  if (d.peers && d.peers.length) {
    var pb = el('div', 'chips'); pb.appendChild(el('span', 'note', TX('peers')));
    d.peers.forEach(function(s){ var b = el('button', 'chipbtn', s); b.onclick = function(){ openDes(s) }; pb.appendChild(b) });
    box.appendChild(pb);
  }
  if (cp.employees || co.stats) {
    var st = co.stats || {};
    kv(box, [cp.employees ? [TX('k_emp'), fmt(cp.employees, 0)] : null, st.ev ? [TX('k_ev'), money(st.ev)] : null, st.peg != null ? [TX('k_peg'), num(st.peg, 2)] : null,
      st.fcf != null ? [TX('k_fcf'), money(st.fcf)] : null, st.cash != null ? [TX('k_cash'), money(st.cash)] : null, st.debt != null ? [TX('k_debt'), money(st.debt)] : null,
      st.roa != null ? [TX('k_roa'), num(st.roa, 1) + '%'] : null, st.float ? [TX('k_float'), money(st.float, '')] : null]);
  }
  if ((cp.officers || []).length) {
    var mg = el('div', 'blk'); mg.id = 'mgmt'; mg.appendChild(el('h4', null, TX('mgmt_head'))); box.appendChild(mg);
    var mt = table(cols(TX('mgmt_cols'), [0, 1]));
    cp.officers.forEach(function(o){ var tr = el('tr'); tr.appendChild(td(o.n, 'l')); tr.appendChild(td(o.t || '', 'l')); tr.appendChild(td(o.age ? String(o.age) : '—', 'num')); tr.appendChild(td(o.pay ? money(o.pay) : '—', 'num')); mt.body.appendChild(tr) });
    box.appendChild(mt.t);
  }
  if (d.errors && d.errors.length) box.appendChild(el('div', 'note', TX('part_fail') + d.errors.join('; ')));
}
function targetBar(t, px){
  var r = el('div', 'r52'), lo = Math.min(t.low, px), hi = Math.max(t.high, px), w = (hi - lo) || 1;
  r.appendChild(el('div', null, TX('pt_head', t.n || '—') + ' · ' + TX('pt_mean').toLowerCase() + ' $' + num(t.mean, 2) + ' (' + pct((t.mean / px - 1) * 100, 1) + ')'));
  var bar = el('div', 'bar'), m1 = el('i'), m2 = el('i');
  m1.style.left = 'calc(' + ((px - lo) / w * 100) + '% - 1px)'; m1.title = TX('pt_now') + ' $' + price(px);
  m2.style.left = 'calc(' + ((t.mean - lo) / w * 100) + '% - 1px)'; m2.style.background = 'var(--amber)'; m2.title = TX('pt_mean') + ' $' + num(t.mean, 2);
  bar.appendChild(m1); bar.appendChild(m2); r.appendChild(bar);
  var ends = el('div', 'ends'); ends.appendChild(el('span', null, TX('pt_low') + ' $' + num(t.low, 0))); ends.appendChild(el('span', null, TX('pt_high') + ' $' + num(t.high, 0))); r.appendChild(ends);
  return r;
}
function noDeep(box, d){ box.appendChild(el('div', 'empty', TX('no_deep', d.s))) }
function h4(box, text){ var b = el('div', 'blk'); b.appendChild(el('h4', null, text)); box.appendChild(b); return b }
function desEe(box, d){
  var co = d.co;
  if (!co || !(co.est || []).length) return noDeep(box, d);
  if (co.next && co.next.date) h4(box, TX('ee_next', dmy(co.next.date), co.next.estimated));
  var P = TX('ee_p'), tb = table(cols(TX('ee_cols')));
  co.est.forEach(function(e){
    var eps = e.eps || {}, rv = e.rev || {}, tr = el('tr');
    tr.appendChild(td(P[e.p] || e.p, 'l')); tr.appendChild(td(dmy(e.end), 'num'));
    tr.appendChild(td(eps.avg != null ? '$' + num(eps.avg, 2) : '—', 'num')); tr.appendChild(td(num(eps.low, 2), 'num')); tr.appendChild(td(num(eps.high, 2), 'num'));
    tr.appendChild(td(eps.n != null ? String(eps.n) : '—', 'num')); tr.appendChild(chg(eps.g, 1));
    tr.appendChild(td(money(rv.avg), 'num')); tr.appendChild(chg(rv.g, 1));
    var r30 = el('td', 'num'); r30.appendChild(el('span', 'up', '↑' + (e.up30 || 0))); r30.appendChild(document.createTextNode(' ')); r30.appendChild(el('span', 'down', '↓' + (e.dn30 || 0))); tr.appendChild(r30);
    tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
  h4(box, TX('ee_trend'));
  var t2 = table(cols(TX('ee_tcols')));
  co.est.forEach(function(e){
    var t = e.trend || {}, tr = el('tr'); tr.appendChild(td(P[e.p] || e.p, 'l'));
    ['now', 'd7', 'd30', 'd60', 'd90'].forEach(function(k, i){ var c = td(t[k] != null ? '$' + num(t[k], 2) : '—', 'num'); if (i && t[k] != null && t.now != null) c.className = 'num ' + cls(t.now - t[k]); tr.appendChild(c) });
    t2.body.appendChild(tr);
  });
  box.appendChild(t2.t);
  if ((co.hist || []).length) {
    h4(box, TX('ee_hist'));
    var t3 = table(cols(TX('ee_hcols')));
    co.hist.forEach(function(h){ var tr = el('tr'); tr.appendChild(td(dmy(h.q), 'l')); tr.appendChild(td('$' + num(h.act, 2), 'num ' + (h.act >= h.est ? 'up' : 'down'))); tr.appendChild(td('$' + num(h.est, 2), 'num')); tr.appendChild(chg(h.sp, 1)); t3.body.appendChild(tr) });
    box.appendChild(t3.t);
  }
}
function ownTable(box, title, rows){
  if (!(rows || []).length) return;
  h4(box, title);
  var tb = table(cols(TX('own_cols'), [0]));
  rows.forEach(function(o){ var tr = el('tr'), n = td(o.n, 'l nm'); n.title = o.n; tr.appendChild(n); tr.appendChild(td(num(o.pct, 2) + '%', 'num')); tr.appendChild(td(fmt(o.sh, 0), 'num'));
    tr.appendChild(td(money(o.val), 'num')); tr.appendChild(chg(o.chg, 1)); tr.appendChild(td(dmy(o.d), 'num')); tb.body.appendChild(tr) });
  box.appendChild(tb.t);
}
function desDvd(box, d){
  var dv = (d.co && d.co.div) || {}, hist = dv.hist || (d.dvd && d.dvd.hist) || [], splits = dv.splits || (d.dvd && d.dvd.splits) || [];
  if (!hist.length) box.appendChild(el('div', 'empty', TX('dvd_none')));
  else {
    if (dv.rate || dv.ex) kv(box, [[TX('d_rate'), dv.rate ? '$' + num(dv.rate, 2) : '—'], [TX('d_yield'), dv.yield != null ? num(dv.yield, 2) + '%' : '—'],
      [TX('d_payout'), dv.payout != null ? num(dv.payout, 0) + '%' : '—'], [TX('d_avg5'), dv.avg5y != null ? num(dv.avg5y, 2) + '%' : '—'],
      [TX('d_ex'), dmy(dv.ex)], [TX('d_pay'), dmy(dv.pay)]]);
    var years = {};
    hist.forEach(function(x){ var y = x[0].slice(0, 4); years[y] = (years[y] || 0) + x[1] });
    var ys = Object.keys(years).sort().slice(-12);
    var cw = h4(box, TX('d_years'));
    cw.appendChild(svgBars(ys.map(function(y){ return {label: "'" + y.slice(2), values: [years[y]], fmt: function(v){ return y + ': $' + num(v, 2) }} }), ['y'], ['#e0b23c'], 110));
    var tb = table(cols(TX('d_cols')));
    hist.slice(0, 40).forEach(function(x, i){ var tr = el('tr'), prev = hist[i + 1]; tr.appendChild(td(dmy(x[0]), 'l')); tr.appendChild(td('$' + fmt(x[1], x[1] < 1 ? 4 : 2), 'num'));
      tr.appendChild(prev ? chg((x[1] / prev[1] - 1) * 100, 1) : td('', 'num')); tb.body.appendChild(tr) });
    box.appendChild(tb.t);
  }
  if (splits.length) box.appendChild(el('div', 'note', TX('d_splits') + splits.map(function(x){ return x[1] + ' (' + dmy(x[0]) + ')' }).join(', ')));
}
var omon = {i: 0};
function desOmon(box, d){
  var o = d.opt;
  if (!o) { box.appendChild(el('div', 'empty', TX('omon_none'))); return }
  kv(box, [[TX('o_px'), '$' + price(o.px)], [TX('o_iv'), num(o.iv30, 1) + '%'], [TX('o_ivch'), (o.iv30_chg > 0 ? '+' : '') + num(o.iv30_chg, 2), cls(o.iv30_chg)],
    o.lite ? null : [TX('o_pcv'), num(o.pcr_vol, 2)], o.lite ? null : [TX('o_pco'), num(o.pcr_oi, 2)], o.lite ? null : [TX('o_cv'), fmt(o.c_vol, 0)],
    o.lite ? null : [TX('o_pv'), fmt(o.p_vol, 0)], [TX('o_ts'), o.ts ? o.ts.slice(0, 16) : '—']]);
  if (o.lite) { box.appendChild(el('div', 'note', TX('omon_lite'))); return }
  var ch = o.chains || [];
  if (omon.i >= ch.length) omon.i = 0;
  var pt = el('div', 'ptabs');
  ch.forEach(function(c, i){ var b = el('button', i === omon.i ? 'on' : null, I.dm(c.d)); b.onclick = function(){ omon.i = i; renderDes() }; pt.appendChild(b) });
  pt.appendChild(el('span', 'sp')); box.appendChild(pt);
  var c = ch[omon.i];
  if (c) {
    var t = el('table', 'tbl chain'), th = el('thead'), r1 = el('tr'), r2 = el('tr');
    var g1 = el('th', 'grp', TX('o_calls')); g1.colSpan = 7; var g2 = el('th', 'grp', ''); var g3 = el('th', 'grp', TX('o_puts')); g3.colSpan = 7;
    r1.appendChild(g1); r1.appendChild(g2); r1.appendChild(g3);
    var cc = TX('o_ccols');
    cc.concat([TX('o_strike')], cc).forEach(function(x){ r2.appendChild(el('th', null, x)) });
    th.appendChild(r1); th.appendChild(r2); t.appendChild(th);
    var tb = el('tbody');
    c.rows.forEach(function(r){
      var tr = el('tr');
      var cell = function(v, i, itm){ var f = i === 3 ? (v != null ? num(v, 1) : '—') : i === 4 ? num(v, 2) : i >= 5 ? (v ? fmt(v, 0) : '—') : num(v, 2); return td(f, 'num' + (itm ? ' itm' : '')) };
      for (var i = 1; i <= 7; i++) tr.appendChild(cell(r[i], i - 1, r[0] < o.px));
      tr.appendChild(td(fmt(r[0], r[0] % 1 ? 1 : 0), 'k'));
      for (var j = 8; j <= 14; j++) tr.appendChild(cell(r[j], j - 8, r[0] > o.px));
      tb.appendChild(tr);
    });
    t.appendChild(tb); box.appendChild(t);
  }
  h4(box, TX('o_exp'));
  var et = table(cols(TX('o_ecols')));
  (o.exp || []).forEach(function(e){ var tr = el('tr'); tr.appendChild(td(dmy(e.d), 'l')); tr.appendChild(td(String(e.dte), 'num')); tr.appendChild(td(e.iv != null ? num(e.iv, 1) + '%' : '—', 'num'));
    tr.appendChild(td(e.move != null ? '±$' + num(e.move, 2) + ' (' + num(e.move_pct, 1) + '%)' : '—', 'num')); tr.appendChild(td('$' + fmt(e.pain, e.pain % 1 ? 1 : 0), 'num'));
    [e.c_vol, e.p_vol, e.c_oi, e.p_oi].forEach(function(v){ tr.appendChild(td(fmt(v, 0), 'num')) }); et.body.appendChild(tr) });
  box.appendChild(et.t);
  if ((o.top_oi || []).length) box.appendChild(el('div', 'note', TX('o_top') + o.top_oi.slice(0, 8).map(function(x){ return dmShort(x[0]) + ' $' + fmt(x[1], x[1] % 1 ? 1 : 0) + ' ' + (x[2] === 'C' ? 'call' : 'put') + ' ' + fmt(x[3], 0) }).join(' · ')));
}
var RV_COLS = ['s', 'n', 'mcap', 'pe', 'fpe', 'ps', 'pb', 'dy', 'revg', 'epsg', 'gm', 'nm', 'roe', 'r52'];
function desRv(box, d){
  var rv = d.rv;
  if (!rv || !rv.in_list || (rv.rows || []).length < 2) { box.appendChild(el('div', 'empty', TX('rv_none', d.s))); return }
  var names = TX('rv_cols'), tb = table(RV_COLS.map(function(k){ return {t: names[k], l: k === 'n'} }));
  var cellOf = function(r, k){
    var v = r[k];
    if (k === 's' || k === 'n') return td(v || '', k === 's' ? 'l tkc' : 'l nm');
    if (k === 'mcap') return td(v ? money(v * 1e6) : '—', 'num');
    if (k === 'revg' || k === 'epsg' || k === 'r52') return chg(v, 0);
    if (k === 'dy' || k === 'gm' || k === 'nm' || k === 'roe') return td(v != null ? num(v, 1) + '%' : '—', 'num');
    return td(num(v, 1), 'num');
  };
  rv.rows.forEach(function(r, i){ var tr = el('tr', 'row' + (i === 0 ? ' me' : '')); tr.dataset.s = r.s; RV_COLS.forEach(function(k){ tr.appendChild(cellOf(r, k)) }); tb.body.appendChild(tr) });
  var foot = el('tfoot'), fr = el('tr'); fr.appendChild(td(TX('rv_median'), 'l')); fr.lastChild.colSpan = 2;
  RV_COLS.slice(2).forEach(function(k){ fr.appendChild(cellOf(rv.median || {}, k)) }); foot.appendChild(fr); tb.t.appendChild(foot);
  tb.t.onclick = function(e){ var tr = e.target.closest('tr.row'); if (tr && tr.dataset.s !== d.s) openDes(tr.dataset.s, 'RV') };
  box.appendChild(tb.t);
}
function desCf(box, d){
  var list = (d.co && d.co.filings) || d.cf || [];
  if (!list.length) { box.appendChild(el('div', 'empty', TX('cf_none'))); return }
  var types = TX('cf_types'), tb = table(cols(TX('cf_cols'), [1, 2]));
  list.forEach(function(f){
    var tr = el('tr'); tr.appendChild(td(dmy(f.d), 'l')); tr.appendChild(td(f.type, 'l tkc'));
    var c = el('td', 'l'), what = (types[f.type] || f.title || f.type) + ' ↗';
    if (/^https:\/\//.test(f.url || '')) { var a = el('a', null, what); a.href = f.url; a.target = '_blank'; a.rel = 'noopener'; c.appendChild(a) } else c.textContent = what;
    tr.appendChild(c); tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
function svgBars(rows, keys, colors, h){
  var NS = 'http://www.w3.org/2000/svg', W = 600, H = h || 130, pad = 24;
  var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); s.setAttribute('class', 'gc-svg'); s.style.height = H + 'px';
  var vals = []; rows.forEach(function(r){ r.values.forEach(function(v){ if (v != null) vals.push(v) }) });
  if (!vals.length) return s;
  var hi = Math.max(0, Math.max.apply(null, vals)), lo = Math.min(0, Math.min.apply(null, vals)), sp = (hi - lo) || 1;
  var Y = function(v){ return 6 + (hi - v) / sp * (H - pad - 6) };
  var bw = (W - 10) / rows.length, gw = bw * 0.8 / keys.length;
  var zero = document.createElementNS(NS, 'line'); zero.setAttribute('x1', 0); zero.setAttribute('x2', W); zero.setAttribute('y1', Y(0)); zero.setAttribute('y2', Y(0)); zero.setAttribute('stroke', '#2c3542'); s.appendChild(zero);
  rows.forEach(function(r, i){
    r.values.forEach(function(v, k){
      if (v == null) return;
      var rect = document.createElementNS(NS, 'rect');
      var x = 5 + i * bw + bw * 0.1 + k * gw, y = Math.min(Y(v), Y(0)), hh = Math.max(1, Math.abs(Y(v) - Y(0)));
      rect.setAttribute('x', x); rect.setAttribute('y', y); rect.setAttribute('width', Math.max(1, gw - 2)); rect.setAttribute('height', hh);
      rect.setAttribute('fill', typeof colors[k] === 'function' ? colors[k](v, r) : colors[k]);
      var t = document.createElementNS(NS, 'title'); t.textContent = r.label + ': ' + r.fmt(v, k); rect.appendChild(t);
      s.appendChild(rect);
    });
    var lb = document.createElementNS(NS, 'text'); lb.setAttribute('x', 5 + i * bw + bw / 2); lb.setAttribute('y', H - 7); lb.setAttribute('text-anchor', 'middle');
    lb.setAttribute('fill', '#8b95a7'); lb.setAttribute('font-size', '11'); lb.textContent = r.label; s.appendChild(lb);
  });
  return s;
}
function desFa(box, d){
  var fin = d.fin && d.fin.quarterly && d.fin.quarterly.length ? d.fin : null;
  var t = el('div', 'ptabs'), bq = el('button', des.faMode === 'q' ? 'on' : null, TX('quarters')), ba = el('button', des.faMode === 'a' ? 'on' : null, TX('years'));
  bq.onclick = function(){ des.faMode = 'q'; renderDes() }; ba.onclick = function(){ des.faMode = 'a'; renderDes() };
  t.appendChild(bq); t.appendChild(ba); t.appendChild(el('span', 'sp'));
  box.appendChild(t);
  if (fin) {
    var rows = (des.faMode === 'q' ? fin.quarterly : fin.annual) || [];
    var chart = svgBars(rows.slice(0, 8).reverse().map(function(r){ return {label: des.faMode === 'q' ? dmShort(r.end) : r.end.slice(0, 4), values: [r.rev, r.ni], fmt: function(v, k){ return TX(k ? 'profit' : 'revenue_') + money(v) }} }),
      ['rev', 'ni'], ['#6ea8ff', function(v){ return v >= 0 ? '#2fbf71' : '#ef5350' }], 140);
    var cw = el('div', 'blk'); var lg = el('div', 'legend'); [['#6ea8ff', TX('revenue')], ['#2fbf71', TX('net_income')]].forEach(function(x){ var s = el('span'); var i = el('i'); i.style.background = x[0]; s.appendChild(i); s.appendChild(document.createTextNode(x[1])); lg.appendChild(s) });
    cw.appendChild(lg); cw.appendChild(chart); box.appendChild(cw);
    var tb = table(cols(TX('fa_cols')));
    rows.forEach(function(r){
      var tr = el('tr'); tr.appendChild(td(des.faMode === 'q' ? dmy(r.end) : r.end.slice(0, 4) + ' (' + dmShort(r.end) + ')', 'l'));
      [r.rev, r.gp, r.op, r.ni].forEach(function(v){ tr.appendChild(td(money(v), 'num' + (v < 0 ? ' down' : ''))) });
      tr.appendChild(td(r.eps != null ? '$' + num(r.eps, 2) : '—', 'num'));
      [r.ocf, r.fcf, r.cash, r.debt].forEach(function(v){ tr.appendChild(td(money(v), 'num' + (v < 0 ? ' down' : ''))) });
      tb.body.appendChild(tr);
    });
    box.appendChild(tb.t);
  } else {
    var fs = d.faSeries || {}, rows2 = (des.faMode === 'q' ? fs.quarterly : fs.annual) || [];
    if (!rows2.length) { box.appendChild(el('div', 'empty', TX('fa_none'))); return }
    var tb2 = table(cols(TX('fa_fh_cols')));
    rows2.forEach(function(r){
      var tr = el('tr'); tr.appendChild(td(dmy(r.end), 'l'));
      tr.appendChild(td(r.eps != null ? '$' + num(r.eps, 2) : '—', 'num')); tr.appendChild(td(r.salesPerShare != null ? '$' + num(r.salesPerShare, 2) : '—', 'num'));
      [r.grossMargin, r.operatingMargin, r.netMargin, r.roe].forEach(function(v){ tr.appendChild(td(v != null ? num(v * 100, 1) + '%' : '—', 'num')) });
      tr.appendChild(td(num(r.totalDebtToEquity, 2), 'num')); tb2.body.appendChild(tr);
    });
    box.appendChild(tb2.t);
  }
}
function desErn(box, d){
  if (d.next) {
    var b = el('div', 'blk');
    b.appendChild(el('h4', null, TX('ern_next', dmy(d.next.date), d.next.hour === 'bmo' ? TX('bmo_l') : d.next.hour === 'amc' ? TX('amc_l') : '', d.next.q, d.next.y)));
    b.appendChild(el('div', null, TX('ern_fcst', num(d.next.eps_e, 2), money(d.next.rev_e))));
    box.appendChild(b);
  }
  var e = d.ern || [];
  if (!e.length) { box.appendChild(el('div', 'empty', TX('ern_none'))); return }
  var rows = e.slice(0, 8).reverse();
  var lg = el('div', 'legend'); [['#5d6778', TX('est')], ['#2fbf71', TX('beat')], ['#ef5350', TX('miss')]].forEach(function(x){ var s = el('span'); var i = el('i'); i.style.background = x[0]; s.appendChild(i); s.appendChild(document.createTextNode(x[1])); lg.appendChild(s) });
  var cw = el('div', 'blk'); cw.appendChild(el('h4', null, TX('ern_chart'))); cw.appendChild(lg);
  cw.appendChild(svgBars(rows.map(function(r){ return {label: 'Q' + r.q + "'" + String(r.y).slice(2), values: [r.est, r.act], act: r.act, est: r.est, fmt: function(v, k){ return TX(k ? 'act_' : 'est_') + num(v, 2) }} }),
    ['est', 'act'], ['#5d6778', function(v, r){ return r.act >= r.est ? '#2fbf71' : '#ef5350' }], 130));
  box.appendChild(cw);
  var tb = table(cols(TX('ern_cols')));
  e.forEach(function(r){
    var tr = el('tr'); tr.appendChild(td('Q' + r.q + ' ' + r.y, 'l')); tr.appendChild(td(dmy(r.period), 'num'));
    tr.appendChild(td(r.act != null ? '$' + num(r.act, 2) : '—', 'num')); tr.appendChild(td(r.est != null ? '$' + num(r.est, 2) : '—', 'num'));
    tr.appendChild(chg(r.sp, 1)); tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
function desAnr(box, d){
  var c = consensus(d.anr), co = d.co || {}, q = d.quote || {};
  if (co.targets && co.targets.mean) {
    var tg = co.targets, px = tg.px || q.px;
    var tb0 = el('div', 'blk'); box.appendChild(tb0);
    if (px) tb0.appendChild(targetBar(tg, px)); else tb0.appendChild(el('h4', null, TX('pt_head', tg.n || '—')));
    kv(box, [[TX('pt_mean'), '$' + num(tg.mean, 2)], [TX('pt_median'), '$' + num(tg.median, 2)], [TX('pt_high'), '$' + num(tg.high, 2)], [TX('pt_low'), '$' + num(tg.low, 2)],
      px ? [TX('pt_up'), pct((tg.mean / px - 1) * 100, 1), cls(tg.mean - px)] : null]);
  }
  if ((co.ratings || []).length) {
    h4(box, TX('rt_head'));
    var acts = TX('rt_act'), rt = table(cols(TX('rt_cols'), [1, 2, 3, 4]));
    co.ratings.forEach(function(r){
      var tr = el('tr'); tr.appendChild(td(dmy(r.d), 'l')); tr.appendChild(td(r.f || '', 'l'));
      tr.appendChild(td(acts[r.a] || r.a || '', 'l ' + (r.a === 'up' ? 'up' : r.a === 'down' ? 'down' : '')));
      tr.appendChild(td(r.to || '', 'l')); tr.appendChild(td(r.from && r.from !== r.to ? r.from : '', 'l'));
      tr.appendChild(td(r.pt ? '$' + fmt(r.pt, 0) : '', 'num ' + (r.pt && r.pt0 ? cls(r.pt - r.pt0) : ''))); tr.appendChild(td(r.pt0 && r.pt0 !== r.pt ? '$' + fmt(r.pt0, 0) : '', 'num'));
      rt.body.appendChild(tr);
    });
    box.appendChild(rt.t);
  }
  if (!c) { if (!co.targets && !(co.ratings || []).length) box.appendChild(el('div', 'empty', TX('anr_none'))); return }
  var b = el('div', 'blk'); b.appendChild(el('h4', null, TX('consensus', c.word, fmt(c.score, 1))));
  var lg = el('div', 'legend'); TX('rec_l').forEach(function(x, i){ var s = el('span'); var ic = el('i'); ic.style.background = ANR_COL[i]; s.appendChild(ic); s.appendChild(document.createTextNode(x)); lg.appendChild(s) });
  b.appendChild(lg); box.appendChild(b);
  var tb = table(cols(TX('anr_cols'), [1]));
  d.anr.forEach(function(r){
    var n = r.sb + r.b + r.h + r.s + r.ss, tr = el('tr');
    tr.appendChild(td(r.period.slice(0, 7), 'l'));
    var cell = el('td', 'l'); cell.style.width = '45%'; if (n) cell.appendChild(anrBar(r, n)); tr.appendChild(cell);
    tr.appendChild(td(String(r.sb + r.b), 'num up')); tr.appendChild(td(String(r.h), 'num')); tr.appendChild(td(String(r.s + r.ss), 'num down')); tr.appendChild(td(String(n), 'num'));
    tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
var trCache = {}, TR_LANG = {ru: 'ru', zh: 'zh-CN', ar: 'ar'}[I.lang];
try { trCache = JSON.parse(sessionStorage.getItem('tr_cache') || '{}') || {} } catch(e){}
function translateHere(text){
  var key = I.lang + ':' + text;
  if (trCache[key]) return Promise.resolve(trCache[key]);
  return fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + TR_LANG + '&dt=t&q=' + encodeURIComponent(text))
    .then(function(r){ if (!r.ok) throw new Error(r.status); return r.json() })
    .then(function(j){
      var t = (j[0] || []).map(function(x){ return x[0] || '' }).join('').trim();
      if (t) { trCache[key] = t; try { sessionStorage.setItem('tr_cache', JSON.stringify(trCache)) } catch(e){} }
      return t || text;
    });
}
function desCn(box, d){
  var items = d.cn || [];
  if (!items.length) { box.appendChild(el('div', 'empty', TX('cn_none'))); return }
  var raw = TR_LANG ? items.filter(function(n){ return n.en && n.h === n.en && !n._tr }) : [];
  if (raw.length) {
    var sym = d.s;
    Promise.all(raw.map(function(n){ return translateHere(n.en).then(function(t){ n.h = t; n._tr = 1 }, function(){ n._tr = 1 }) })).then(function(){
      if (des.data === d && des.tab === 'CN' && des.sym === sym) renderDes();
    });
  }
  var ul = el('ul', 'news');
  items.forEach(function(n){
    var li = el('li');
    li.appendChild(el('span', 't', new Date(n.t * 1000).toLocaleString(I.date, {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: T.MSK})));
    var a = el('a', null, n.h); if (/^https?:\/\//.test(n.url || '')) { a.href = n.url; a.target = '_blank'; a.rel = 'noopener' }
    li.appendChild(a);
    if (TR_LANG && n.en && n.en !== n.h) li.appendChild(el('div', 'lead', n.en));
    li.appendChild(el('div', 'meta', n.src || ''));
    ul.appendChild(li);
  });
  box.appendChild(ul);
}
function desHds(box, d){
  var co = d.co || {}, h = co.holders, sh = co.short;
  if (h) {
    h4(box, TX('hds_break'));
    var n6 = h.net6m || {};
    kv(box, [[TX('h_ins'), num(h.ins, 2) + '%'], [TX('h_inst'), num(h.inst, 2) + '%'], [TX('h_inst_f'), num(h.inst_float, 2) + '%'],
      [TX('h_inst_n'), fmt(h.inst_n, 0)], [TX('h_buys'), n6.buy_n != null ? fmt(n6.buy_n, 0) : '—'], [TX('h_sells'), n6.sell_n != null ? fmt(n6.sell_n, 0) : '—']]);
    ownTable(box, TX('h_top'), h.top);
    ownTable(box, TX('h_funds'), h.funds);
  }
  if (sh && (sh.sh || (sh.rows || []).length)) {
    var b = h4(box, TX('si_head')); b.id = 'si';
    var last = (sh.rows || [])[0] || {d: sh.d, sh: sh.sh, days: sh.ratio}, prev = (sh.rows || [])[1] || (sh.prior ? {d: sh.prior_d, sh: sh.prior} : null);
    kv(box, [[TX('si_sh'), fmt(last.sh, 0)], [TX('si_pf'), sh.pct_float != null ? num(sh.pct_float, 2) + '%' : '—'], [TX('si_days'), num(last.days != null ? last.days : sh.ratio, 1)],
      [TX('si_d'), dmy(last.d)], prev && prev.sh ? [TX('si_prior'), fmt(prev.sh, 0) + ' (' + pct((last.sh / prev.sh - 1) * 100, 1) + ')', cls(last.sh - prev.sh)] : null]);
    if ((sh.rows || []).length > 2) {
      var cw = h4(box, TX('si_chart'));
      cw.appendChild(svgBars(sh.rows.slice(0, 16).reverse().map(function(r){ return {label: dmShort(r.d).replace(" '", ''), values: [r.sh], fmt: function(v){ return dmy(r.d) + ': ' + fmt(v, 0) }} }), ['sh'], ['#a78bfa'], 100));
    }
  }
  if (h || sh) h4(box, TX('h_trades'));
  var rows = d.ins || [];
  if (!rows.length) { box.appendChild(el('div', 'empty', TX('hds_none'))); return }
  var tb = table(cols(TX('hds_cols'), [1]));
  rows.forEach(function(r){
    var tr = el('tr'); tr.appendChild(td(dmy(r.date), 'l')); tr.appendChild(td(r.name, 'l'));
    tr.appendChild(td(TX(r.code === 'P' ? 't_buy' : 't_sell'), 'num ' + (r.code === 'P' ? 'up' : 'down')));
    tr.appendChild(td(fmt(Math.abs(r.ch), 0), 'num')); tr.appendChild(td(r.px ? '$' + num(r.px, 2) : '—', 'num'));
    tr.appendChild(td(r.px ? money(Math.abs(r.ch) * r.px) : '—', 'num')); tr.appendChild(td(r.sh != null ? fmt(r.sh, 0) : '—', 'num'));
    tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
RENDER['p-des'] = function(){ if (des.data) renderDes() };

/* ======================= HP and COMP ======================= */
var hp = {tab: 'HP', sym: '', range: '1y', comp: [], data: null};
try { var savedComp = JSON.parse(store('comp_syms') || '[]'); if (Array.isArray(savedComp)) hp.comp = savedComp.slice(0, 6) } catch(e){}
function history(sym, range){ return api('/api/history?s=' + encodeURIComponent(sym) + '&r=' + range, {ttl: 600, hedge: 3000}) }
function openHP(sym, range){
  if (range) hp.range = range;
  if (sym) hp.sym = upSym(sym);
  hp.tab = 'HP'; setTab($('hp-tabs'), 't', 'HP'); setTab($('hp-tabs'), 'r', hp.range);
  T.show('p-hp'); renderHP();
}
function openComp(syms, range){
  if (range) hp.range = range;
  if (syms && syms.length) { hp.comp = syms.map(upSym).filter(Boolean).slice(0, 6); store('comp_syms', JSON.stringify(hp.comp)) }
  hp.tab = 'COMP'; setTab($('hp-tabs'), 't', 'COMP'); setTab($('hp-tabs'), 'r', hp.range);
  T.show('p-hp'); renderHP();
}
tabs($('hp-tabs'), 't', function(t){ hp.tab = t; renderHP() });
tabs($('hp-tabs'), 'r', function(r){ hp.range = r; renderHP() });
var RANGES = TX('ranges');
function renderHP(){ return within('p-hp', renderHP, renderHP0) }
function renderHP0(){
  var box = $('hp-body');
  $('hp-code').textContent = hp.tab; $('hp-sub').textContent = '';
  if (!T.api()) return noApi(box, TX('m_hp'));
  if (hp.tab === 'COMP') return renderComp(box);
  if (!hp.sym) { $('hp-title').textContent = TX('hp_x'); return symAsk(box, function(s){ openHP(s) }) }
  $('hp-title').textContent = TX('hp_x', hp.sym);
  var sym = hp.sym, range = hp.range;
  loading(box, TX('loading_x', sym));
  history(sym, range).then(function(h){
    if (sym !== hp.sym || range !== hp.range || hp.tab !== 'HP') return;
    hp.data = h; drawHP(box, h);
  }).catch(function(e){ errBox(box, e) });
}
function isIntra(r){ return r === '1d' || r === '5d' }
function mskTime(t, withDay){
  var x = new Date((t + 3 * 3600) * 1000).toISOString();
  return (withDay ? I.dm(x) + ' ' : '') + x.slice(11, 16);
}
function drawHP(box, h){
  clear(box);
  var intra = isIntra(h.range || hp.range);
  var n = h.c.length, first = h.c[0], last = h.c[n - 1];
  var lows = h.l.filter(function(x){ return x != null }), highs = h.h.filter(function(x){ return x != null });
  var vol = h.v.filter(function(x){ return x }), avgv = vol.length ? vol.reduce(function(a, b){ return a + b }, 0) / vol.length : null;
  $('hp-sub').textContent = ((I.ru && h.name_ru) || (I.xl && I.mktXl(h.key || h.s)) || h.name || '') + ' · ' + (h.src || '');
  var st = el('div', 'stat');
  [[TX('over_range', RANGES[h.range || hp.range]), pct((last / first - 1) * 100), cls(last - first)], [TX('hp_now'), price(last)], [TX('hp_min'), price(Math.min.apply(null, lows))],
   [TX('hp_max'), price(Math.max.apply(null, highs))], [TX('hp_vol'), avgv ? fmt(avgv, 0) : '—'], [TX('hp_pts'), String(n)]].forEach(function(x){
    var s = el('span', null, x[0] + ': '); s.appendChild(el('b', x[2] || null, x[1])); st.appendChild(s);
  });
  var csv = el('button', 'chipbtn', '⤓ CSV');
  var csvText = function(){
    var lines = ['date,open,high,low,close,volume'];
    for (var i = 0; i < n; i++) lines.push([new Date(h.t[i] * 1000).toISOString().slice(0, intra ? 16 : 10).replace('T', ' '), h.o[i], h.h[i], h.l[i], h.c[i], h.v[i] == null ? '' : h.v[i]].join(','));
    return lines.join('\n') + '\n';
  };
  csv.onclick = function(){ if (!downloadText(h.s.replace(/[^A-Za-z0-9_.-]/g, '_') + '_' + (h.range || hp.range) + '.csv', csvText())) alert(TX('save_fail')) };
  var cp = el('button', 'chipbtn', TX('copy'));
  cp.onclick = function(){ copyText(csvText().replace(/,/g, '\t')).then(function(){ cp.textContent = TX('copied') }, function(e){ cp.textContent = '✕ ' + e.message }) };
  var s50 = sma(h.c, 50), s200 = sma(h.c, 200), r14 = rsi(h.c, 14), rNow = r14[n - 1];
  var lastS200 = s200[n - 1];
  if (rNow != null) {
    var rs = el('span', null, 'RSI(14): '); rs.appendChild(el('b', rNow >= 70 ? 'down' : rNow <= 30 ? 'up' : null, fmt(rNow, 1) + (rNow >= 70 ? ' · ' + TX('overbought') : rNow <= 30 ? ' · ' + TX('oversold') : ''))); st.appendChild(rs);
  }
  if (lastS200) { var ms = el('span', null, TX('vs_sma200') + ': '); ms.appendChild(el('b', cls(last - lastS200), pct((last / lastS200 - 1) * 100, 1))); st.appendChild(ms) }
  st.appendChild(csv); st.appendChild(cp);
  box.appendChild(st);
  var cv = el('div', 'cv'); cv.style.flex = 'none'; cv.style.height = '150px'; cv.style.minHeight = '150px'; box.appendChild(cv);
  var lines = [{name: h.s, color: last >= first ? '#2fbf71' : '#ef5350', t: h.t, v: h.c}];
  if (s50[n - 1] != null) lines.push({name: 'SMA 50', color: '#e0b23c', width: 1.1, t: h.t, v: s50});
  if (lastS200 != null) lines.push({name: 'SMA 200', color: '#6ea8ff', width: 1.1, dash: [5, 4], t: h.t, v: s200});
  drawLines(cv, lines, {pct: false, legend: true, intraday: intra});
  if (rNow != null) {
    var rc = el('div', 'cv'); rc.style.flex = 'none'; rc.style.height = '62px'; rc.style.minHeight = '62px'; box.appendChild(rc);
    drawLines(rc, [{name: 'RSI(14)', color: '#a78bfa', width: 1.2, t: h.t, v: r14}], {pct: false, lo: 0, hi: 100, levels: [30, 70], legend: true, noDates: true, intraday: intra});
  }
  var wrap = el('div'); wrap.style.flex = '1'; wrap.style.overflow = 'auto';
  var tb = table(cols(TX('hp_cols')));
  var frag = document.createDocumentFragment();
  for (var i = n - 1; i >= 0; i--) {
    var tr = el('tr'), c = i > 0 ? (h.c[i] / h.c[i - 1] - 1) * 100 : null;
    tr.appendChild(td(intra ? mskTime(h.t[i], true) : dmy(new Date(h.t[i] * 1000).toISOString()), 'l'));
    tr.appendChild(td(price(h.o[i]), 'num')); tr.appendChild(td(price(h.h[i]), 'num')); tr.appendChild(td(price(h.l[i]), 'num'));
    tr.appendChild(td(price(h.c[i]), 'num')); tr.appendChild(chg(c)); tr.appendChild(td(h.v[i] ? fmt(h.v[i], 0) : '—', 'num'));
    frag.appendChild(tr);
  }
  tb.body.appendChild(frag); wrap.appendChild(tb.t); box.appendChild(wrap);
}
function renderComp(box){
  $('hp-title').textContent = TX('comp_x', hp.comp.join(' / '));
  clear(box);
  var f = el('form', 'frm'); f.autocomplete = 'off';
  var inp = el('input', 't'); inp.placeholder = TX('add_ticker'); inp.style.width = '140px'; f.appendChild(inp);
  var add = el('button', 'btn', TX('add')); add.type = 'submit'; f.appendChild(add);
  hp.comp.forEach(function(s, i){
    var b = el('button', 'chipbtn', s + ' ✕'); b.type = 'button'; b.style.color = COLORS[i % COLORS.length];
    b.onclick = function(){ hp.comp.splice(i, 1); store('comp_syms', JSON.stringify(hp.comp)); renderHP() }; f.appendChild(b);
  });
  f.onsubmit = function(e){ e.preventDefault(); inp.value.split(/[\s,]+/).filter(Boolean).forEach(function(s){ s = upSym(s); if (hp.comp.indexOf(s) < 0 && hp.comp.length < 6) hp.comp.push(s) }); store('comp_syms', JSON.stringify(hp.comp)); renderHP() };
  box.appendChild(f);
  if (!hp.comp.length) return;
  var cv = el('div', 'cv'); box.appendChild(cv);
  var note = el('div', 'note', TX('loading_d')); box.appendChild(note);
  var syms = hp.comp.slice(), range = hp.range;
  Promise.all(syms.map(function(s){ return history(s, range).catch(function(e){ return {error: e.message, s: s} }) })).then(function(arr){
    if (hp.tab !== 'COMP' || range !== hp.range || syms.join() !== hp.comp.join()) return;
    var series = [], bad = [];
    arr.forEach(function(h, i){ if (h.error || !h.c) bad.push(syms[i] + ': ' + (h.error || TX('no_data'))); else series.push({name: syms[i], color: COLORS[i % COLORS.length], t: h.t, v: h.c}) });
    drawLines(cv, series, {pct: true, intraday: isIntra(range)});
    var rows = series.map(function(s){ return s.name + ' ' + pct((s.v[s.v.length - 1] / s.v[0] - 1) * 100) });
    note.textContent = TX('over_range', RANGES[range]) + ': ' + rows.join(' · ') + (bad.length ? TX('not_loaded') + bad.join('; ') : '');
  });
}
RENDER['p-hp'] = function(){ if (hp.tab === 'COMP' ? hp.comp.length : hp.sym) { if (!$('hp-body').querySelector('.cv canvas')) renderHP() } };

var canvases = [];
function drawLines(box, series, opts){
  box.__draw = function(){ paintLines(box, series, opts) };
  if (canvases.indexOf(box) < 0) canvases.push(box);
  box.__draw();
}
function redrawCanvases(){ canvases = canvases.filter(function(b){ return document.body.contains(b) }); canvases.forEach(function(b){ try { b.__draw() } catch(e){} }) }
function paintLines(box, series, opts){
  clear(box);
  var cv = document.createElement('canvas'); box.appendChild(cv);
  var w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
  var dpr = window.devicePixelRatio || 1; cv.width = w * dpr; cv.height = h * dpr;
  var g = cv.getContext('2d'); g.scale(dpr, dpr);
  if (!series.length) { g.fillStyle = '#5d6778'; g.font = '12px ' + getComputedStyle(document.body).fontFamily; g.fillText(TX('no_data_c'), 12, 20); return }
  var pts = series.map(function(s){ var b = s.v[0]; return s.v.map(function(v, i){ return [s.t[i], opts.pct ? (v / b - 1) * 100 : v] }) });
  var t0 = Infinity, t1 = -Infinity, lo = Infinity, hi = -Infinity;
  pts.forEach(function(p){ p.forEach(function(x){ if (x[1] == null || isNaN(x[1])) return; t0 = Math.min(t0, x[0]); t1 = Math.max(t1, x[0]); lo = Math.min(lo, x[1]); hi = Math.max(hi, x[1]) }) });
  var pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  if (opts.lo != null) lo = opts.lo;
  if (opts.hi != null) hi = opts.hi;
  var L = 8, R = 64, Tp = 8, B = opts.noDates ? 6 : 20, W = w - L - R, H = h - Tp - B;
  var X = function(t){ return L + (t - t0) / ((t1 - t0) || 1) * W }, Y = function(v){ return Tp + (hi - v) / (hi - lo) * H };
  g.font = '11px ' + getComputedStyle(document.body).fontFamily; g.textBaseline = 'middle';
  (opts.levels || [0, 1, 2, 3, 4].map(function(k){ return lo + (hi - lo) * k / 4 })).forEach(function(v){
    var y = Y(v);
    g.strokeStyle = opts.levels ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)'; g.beginPath(); g.moveTo(L, y); g.lineTo(L + W, y); g.stroke();
    g.fillStyle = '#5d6778'; g.fillText(opts.pct ? pct(v, 1) : fmt(v, opts.levels ? 0 : dg(hi)), L + W + 6, y);
  });
  if (opts.pct && lo < 0 && hi > 0) { g.strokeStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.moveTo(L, Y(0)); g.lineTo(L + W, Y(0)); g.stroke() }
  g.textBaseline = 'top';
  for (var j = 0; j <= 4 && !opts.noDates; j++) {
    var tt = t0 + (t1 - t0) * j / 4, x = X(tt);
    g.fillStyle = '#5d6778'; var lb = opts.intraday ? mskTime(Math.round(tt), (t1 - t0) > 86400) : dmShort(new Date(tt * 1000).toISOString());
    g.fillText(lb, Math.min(Math.max(L, x - 24), L + W - 50), Tp + H + 5);
  }
  pts.forEach(function(p, i){
    g.beginPath(); var started = false;
    p.forEach(function(x){ if (x[1] == null || isNaN(x[1])) return; var px = X(x[0]), py = Y(x[1]); if (!started) { g.moveTo(px, py); started = true } else g.lineTo(px, py) });
    g.strokeStyle = series[i].color; g.lineWidth = series[i].width || 1.6; g.setLineDash(series[i].dash || []); g.stroke(); g.setLineDash([]);
  });
  if (series.length > 1 || opts.pct || opts.legend) {
    var lg = el('div', 'legend');
    series.forEach(function(s, i){ var last = pts[i][pts[i].length - 1]; var sp = el('span'); var ic = el('i'); ic.style.background = s.color; sp.appendChild(ic);
      var lastV = null; for (var q = pts[i].length - 1; q >= 0 && lastV == null; q--) lastV = pts[i][q][1];
      sp.appendChild(document.createTextNode(s.name + (opts.pct && last ? ' ' + pct(last[1], 1) : opts.legend && lastV != null ? ' ' + fmt(lastV, opts.levels ? 1 : dg(lastV)) : '')));
      lg.appendChild(sp) });
    box.appendChild(lg);
  }
}

/* ======================= EQS: screener ======================= */
var eqs = {sec: '', mcap: '', pemax: '', pemin: '', dymin: '', q: '', sort: 'mcap', dir: -1, preset: ''};
try { var se = JSON.parse(store('eqs') || 'null'); if (se) Object.keys(eqs).forEach(function(k){ if (se[k] != null) eqs[k] = se[k] }) } catch(e){}
var EQS_NAMES = TX('eqs_p');
var EQS_PRESETS = {
  '': [EQS_NAMES[''], null], leaders: [EQS_NAMES.leaders, {sort: 'ch', dir: -1}], losers: [EQS_NAMES.losers, {sort: 'ch', dir: 1}],
  value: [EQS_NAMES.value, {sort: 'pe', dir: 1, pemin: '0.01'}], div: [EQS_NAMES.div, {sort: 'dy', dir: -1, dymin: '1'}],
  growth: [EQS_NAMES.growth, {sort: 'revg', dir: -1}], year: [EQS_NAMES.year, {sort: 'r52', dir: -1}]
};
var EQS_T = TX('eqs_cols');
var EQS_COLS = ['s', 'n', 'sec', 'px', 'ch', 'mcap', 'pe', 'fpe', 'dy', 'revg', 'roe', 'rytd', 'r52', 'beta'].map(function(k){
  return {k: k, t: EQS_T[k], sort: 1, l: k === 'n' || k === 'sec' ? 1 : 0};
});
var EQS_ALIAS = {GAINERS: 'leaders', LEADERS: 'leaders', 'ЛИДЕРЫ': 'leaders', LOSERS: 'losers', 'АУТСАЙДЕРЫ': 'losers', VALUE: 'value', CHEAP: 'value',
  'ДЕШЁВЫЕ': 'value', 'ДЕШЕВЫЕ': 'value', DIV: 'div', DIVIDENDS: 'div', 'ДИВИДЕНДЫ': 'div', GROWTH: 'growth', 'РОСТ': 'growth', YEAR: 'year', 'ГОД': 'year', ALL: '', 'ВСЕ': ''};
function openEqs(preset){
  if (preset != null && /^(RU|MOEX|РФ|МОСБИРЖА|РОССИЯ)$/i.test(String(preset).trim())) { eqsRu.on = true; T.show('p-eqs'); return renderEqs() }
  if (preset != null) eqsRu.on = false;
  if (preset != null) {
    var P = String(preset).toUpperCase();
    var key = EQS_PRESETS[preset] ? preset : EQS_ALIAS[P] != null ? EQS_ALIAS[P] : Object.keys(EQS_PRESETS).find(function(k){ return EQS_PRESETS[k][0].indexOf(P) === 0 });
    if (key != null) applyPreset(key);
  }
  T.show('p-eqs'); renderEqs();
}
function applyPreset(k){
  eqs = {sec: '', mcap: '', pemax: '', pemin: '', dymin: '', q: '', sort: 'mcap', dir: -1, preset: k};
  var p = EQS_PRESETS[k] && EQS_PRESETS[k][1]; if (p) Object.keys(p).forEach(function(x){ eqs[x] = p[x] });
  store('eqs', JSON.stringify(eqs));
}
function eqsFilter(rows){
  var n = function(x){ return x === '' || x == null ? null : parseFloat(String(x).replace(',', '.')) };
  var mc = n(eqs.mcap), pmax = n(eqs.pemax), pmin = n(eqs.pemin), dmin = n(eqs.dymin), q = String(eqs.q || '').toLowerCase();
  return rows.filter(function(r){
    if (eqs.sec && I.sector(r.sec) !== I.sector(eqs.sec)) return false;
    if (mc != null && !((r.mcap || 0) >= mc * 1000)) return false;
    if (pmax != null && !(r.pe != null && r.pe > 0 && r.pe <= pmax)) return false;
    if (pmin != null && !(r.pe != null && r.pe >= pmin)) return false;
    if (dmin != null && !((r.dy || 0) >= dmin)) return false;
    if (q && (r.s + ' ' + r.n).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
}
var eqsRu = {on: false, sort: 'cap', dir: -1, q: '', sec: ''};
function eqsRegionTabs(box){
  var t = el('div', 'ptabs');
  [['US', false], ['RU', true]].forEach(function(x){ var b = el('button', eqsRu.on === x[1] ? 'on' : null, TX(x[1] ? 'eqs_ru' : 'eqs_us')); b.onclick = function(){ eqsRu.on = x[1]; renderEqs() }; t.appendChild(b) });
  t.appendChild(el('span', 'sp')); box.appendChild(t);
}
function drawEqsRu(box, d){
  clear(box); eqsRegionTabs(box);
  var rows = (d.rows || []).map(function(r){ return {s: r.s, n: I.ru ? r.n : r.en, sec: I.sector(r.sec || 'Other'), px: r.px, ch: r.ch, val: r.val, cap: r.cap, w: r.w} });
  $('eqs-sub').textContent = TX('n_companies', rows.length) + ' · ' + TX('msk_at', (d.time || '').slice(0, 5));
  var f = el('div', 'frm'), sel = el('select'); sel.appendChild(new Option(TX('all_sectors'), ''));
  rows.map(function(r){ return r.sec }).filter(function(x, i, a){ return a.indexOf(x) === i }).sort().forEach(function(x){ sel.appendChild(new Option(x, x)) });
  sel.value = eqsRu.sec; sel.onchange = function(){ eqsRu.sec = sel.value; drawEqsRu(box, d) }; f.appendChild(sel);
  var q = el('input', 'n'); q.placeholder = TX('f_q_ph'); q.style.width = '120px'; q.value = eqsRu.q; q.dataset.k = 'ru-q';
  q.oninput = function(){ eqsRu.q = q.value; clearTimeout(drawEqsRu._t); drawEqsRu._t = setTimeout(function(){ drawEqsRu(box, d); var x = box.querySelector('input[data-k="ru-q"]'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length) } }, 300) };
  f.appendChild(q); box.appendChild(f);
  var ql = eqsRu.q.toLowerCase();
  var list = rows.filter(function(r){ return (!eqsRu.sec || r.sec === eqsRu.sec) && (!ql || (r.s + ' ' + r.n).toLowerCase().indexOf(ql) >= 0) });
  var k = eqsRu.sort, dir = eqsRu.dir;
  list.sort(function(a, b){ var x = a[k], y = b[k]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir });
  var names = TX('eqs_ru_cols'), keys = ['s', 'n', 'sec', 'px', 'ch', 'val', 'cap', 'w'];
  var tb = table(keys.map(function(c){ return {k: c, t: names[c], sort: 1, l: c === 'n' || c === 'sec'} }), {sortKey: k, sortDir: dir, onSort: function(c){ if (eqsRu.sort === c) eqsRu.dir = -eqsRu.dir; else { eqsRu.sort = c; eqsRu.dir = ['s', 'n', 'sec'].indexOf(c) >= 0 ? 1 : -1 } drawEqsRu(box, d) }});
  list.forEach(function(r){
    var tr = el('tr', 'row'); tr.dataset.s = r.s;
    tr.appendChild(td(r.s, 'l tkc')); tr.appendChild(td(r.n, 'l nm')); tr.appendChild(td(r.sec, 'l'));
    tr.appendChild(td(price(r.px), 'num')); tr.appendChild(chg(r.ch)); tr.appendChild(td(money(r.val, '₽'), 'num')); tr.appendChild(td(money(r.cap, '₽'), 'num'));
    tr.appendChild(td(r.w != null ? num(r.w, 2) : '', 'num')); tb.body.appendChild(tr);
  });
  tb.t.onclick = function(e){ var tr = e.target.closest('tr.row'); if (tr) openDes('MOEX:' + tr.dataset.s, 'DES') };
  box.appendChild(tb.t);
  box.appendChild(el('div', 'note', TX('eqs_ru_note', list.length, (d.time || '').slice(0, 5))));
}
function renderEqs(){ return within('p-eqs', renderEqs, renderEqs0) }
function renderEqs0(){
  var box = $('eqs-body');
  if (eqsRu.on) return page('moex.json', 120).then(function(d){ drawEqsRu(box, d) }).catch(function(){ clear(box); eqsRegionTabs(box); box.appendChild(el('div', 'empty', TX('imap_ru_wait'))) });
  page('stocks.json', 120).then(function(d){ drawEqs(box, d) }).catch(function(e){
    clear(box).appendChild(el('div', 'empty', TX('eqs_wait') + e.message));
  });
}
function drawEqs(box, d){
  var keepScroll = box.scrollTop;
  clear(box); eqsRegionTabs(box);
  var rows = d.stocks || [];
  $('eqs-sub').textContent = TX('n_companies', rows.length) + ' · ' + (d.updated ? TX('msk_at', T.hm(d.updated)) : '');
  var pr = el('div', 'ptabs');
  Object.keys(EQS_PRESETS).forEach(function(k){ var b = el('button', eqs.preset === k ? 'on' : null, EQS_PRESETS[k][0]); b.onclick = function(){ applyPreset(k); renderEqs() }; pr.appendChild(b) });
  pr.appendChild(el('span', 'sp')); box.appendChild(pr);
  var f = el('div', 'frm');
  var secs = [];
  rows.forEach(function(r){ var x = I.sector(r.sec); if (secs.indexOf(x) < 0) secs.push(x) });
  var sel = el('select'); sel.appendChild(new Option(TX('all_sectors'), ''));
  secs.sort().forEach(function(s){ sel.appendChild(new Option(s, s)) }); sel.value = eqs.sec ? I.sector(eqs.sec) : '';
  var field = function(label, key, ph, w){ var l = el('label', null, label); var i = el('input', 'n'); i.value = eqs[key]; i.placeholder = ph; if (w) i.style.width = w; if (key !== 'q') i.inputMode = 'decimal';
    i.oninput = function(){ eqs[key] = i.value; eqs.preset = ''; store('eqs', JSON.stringify(eqs)); clearTimeout(drawEqs._t); drawEqs._t = setTimeout(function(){ drawEqs(box, d); var x = box.querySelector('input[data-k="' + key + '"]'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length) } }, 300) };
    i.dataset.k = key; l.appendChild(i); return l };
  sel.onchange = function(){ eqs.sec = sel.value; eqs.preset = ''; store('eqs', JSON.stringify(eqs)); drawEqs(box, d) };
  f.appendChild(sel);
  f.appendChild(field(TX('f_mcap'), 'mcap', '100', '60px'));
  f.appendChild(field(TX('f_pe'), 'pemin', '0', '50px'));
  f.appendChild(field(TX('f_to'), 'pemax', '25', '50px'));
  f.appendChild(field(TX('f_div'), 'dymin', '2', '50px'));
  f.appendChild(field(TX('f_q'), 'q', TX('f_q_ph'), '110px'));
  box.appendChild(f);
  var list = eqsFilter(rows);
  var k = eqs.sort, dir = eqs.dir;
  list.sort(function(a, b){
    var x = k === 'sec' ? I.sector(a[k]) : a[k], y = k === 'sec' ? I.sector(b[k]) : b[k];
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir;
  });
  var tb = table(EQS_COLS, {sortKey: k, sortDir: dir, onSort: function(key){ if (eqs.sort === key) eqs.dir = -eqs.dir; else { eqs.sort = key; eqs.dir = ['s', 'n', 'sec', 'pe', 'fpe', 'beta'].indexOf(key) >= 0 ? 1 : -1 } store('eqs', JSON.stringify(eqs)); drawEqs(box, d) }});
  list.forEach(function(r){
    var tr = el('tr', 'row'); tr.dataset.s = r.s;
    tr.appendChild(td(r.s, 'l tkc')); tr.appendChild(td(r.n, 'l')); tr.appendChild(td(I.sector(r.sec), 'l'));
    tr.appendChild(td(price(r.px), 'num')); tr.appendChild(chg(r.ch)); tr.appendChild(td(r.mcap ? money(r.mcap * 1e6) : '—', 'num'));
    tr.appendChild(td(num(r.pe, 1), 'num')); tr.appendChild(td(num(r.fpe, 1), 'num')); tr.appendChild(td(r.dy ? num(r.dy, 2) + '%' : '—', 'num'));
    tr.appendChild(chg(r.revg, 0)); tr.appendChild(td(r.roe != null ? num(r.roe, 0) + '%' : '—', 'num'));
    tr.appendChild(chg(r.rytd, 0)); tr.appendChild(chg(r.r52, 0)); tr.appendChild(td(num(r.beta, 2), 'num'));
    tb.body.appendChild(tr);
  });
  tb.t.onclick = function(e){ var tr = e.target.closest('tr.row'); if (tr) openDes(tr.dataset.s, 'DES') };
  box.appendChild(tb.t);
  box.appendChild(el('div', 'note', TX('eqs_found', list.length)));
  box.scrollTop = keepScroll;
}
RENDER['p-eqs'] = function(){ if (!$('eqs-body').querySelector('table')) renderEqs() };

/* ======================= IMAP: heat map ======================= */
var imapMode = 'ch', imapRegion = 'US';
tabs($('imap-tabs'), 'm', function(m){ imapMode = m; renderImap() });
tabs($('imap-tabs'), 'g', function(g){ imapRegion = g; renderImap() });
function openImap(region){ if (region) { imapRegion = region; setTab($('imap-tabs'), 'g', region) } T.show('p-imap'); renderImap() }
var IMAP_SCALE = {ch: 3, r5d: 6, rytd: 40, r52: 60};
function heat(v, scale){
  if (v == null || isNaN(v)) return '#232b36';
  var x = Math.max(-1, Math.min(1, v / scale));
  var a = Math.abs(x), base = [38, 45, 56], to = x >= 0 ? [28, 140, 88] : [184, 62, 58];
  var c = base.map(function(b, i){ return Math.round(b + (to[i] - b) * Math.sqrt(a)) });
  return 'rgb(' + c.join(',') + ')';
}
function squarify(items, x, y, w, h){
  var out = [], rest = items.slice();
  var worst = function(row, sum, side){ var th = sum / side, m = 0; row.forEach(function(it){ var len = it.a / th; var r = Math.max(th / len, len / th); if (r > m) m = r }); return m };
  while (rest.length && w > 0.5 && h > 0.5) {
    var side = Math.min(w, h), row = [], sum = 0, best = Infinity;
    while (rest.length) {
      var it = rest[0], s2 = sum + it.a, wv = worst(row.concat([it]), s2, side);
      if (row.length && wv > best) break;
      row.push(rest.shift()); sum = s2; best = wv;
    }
    var th = sum / side, off = 0;
    row.forEach(function(it){
      var len = it.a / th;
      if (w >= h) out.push({it: it, x: x, y: y + off, w: th, h: len}); else out.push({it: it, x: x + off, y: y, w: len, h: th});
      off += len;
    });
    if (w >= h) { x += th; w -= th } else { y += th; h -= th }
  }
  return out;
}
function renderImap(){ return within('p-imap', renderImap, renderImap0) }
function renderImap0(){
  var box = $('imap');
  $('imap-tabs').querySelectorAll('button[data-m]').forEach(function(b){ b.style.display = imapRegion === 'RU' && b.dataset.m !== 'ch' ? 'none' : '' });
  if (imapRegion === 'RU') {
    return page('moex.json', 120).then(function(d){
      drawImap(box, {ru: true, time: d.time, stocks: (d.rows || []).map(function(r){ return {s: r.s, n: I.ru ? r.n : r.en, sec: r.sec || 'Other', px: r.px, ch: r.ch, mcap: (r.cap || 0) / 1e6} })});
    }).catch(function(){ clear(box).appendChild(el('div', 'empty', TX('imap_ru_wait'))) });
  }
  page('stocks.json', 120).then(function(d){ drawImap(box, d) }).catch(function(e){ clear(box).appendChild(el('div', 'empty', TX('imap_wait'))) });
}
function drawImap(box, d){
  clear(box);
  var W = box.clientWidth, H = box.clientHeight;
  if (!W || !H) return;
  var rows = (d.stocks || []).filter(function(r){ return r.mcap > 0 });
  var mode = d.ru ? 'ch' : imapMode;
  $('imap-title').textContent = TX(d.ru ? 'p_imap_ru' : 'p_imap');
  $('tm-tip').style.display = 'none';
  $('imap-sub').textContent = d.ru ? TX('imap_sub_ru', (d.time || '').slice(0, 5)) : d.updated ? TX('imap_sub', T.hm(d.updated)) : '';
  if (!rows.length) { box.appendChild(el('div', 'empty', TX('imap_mcap_wait'))); return }
  var secs = {};
  rows.forEach(function(r){ var k = I.sector(r.sec); (secs[k] = secs[k] || {sec: k, v: 0, rows: []}); secs[k].v += r.mcap; secs[k].rows.push(r) });
  var list = Object.keys(secs).map(function(k){ return secs[k] }).sort(function(a, b){ return b.v - a.v });
  var total = list.reduce(function(s, x){ return s + x.v }, 0), area = W * H;
  list.forEach(function(s){ s.a = s.v / total * area });
  var tip = $('tm-tip'), scale = IMAP_SCALE[mode];
  squarify(list, 0, 0, W, H).forEach(function(sr){
    var sec = sr.it, inner = sec.rows.sort(function(a, b){ return b.mcap - a.mcap }).map(function(r){ return {r: r, a: r.mcap / sec.v * sr.w * sr.h} });
    var top = 14;
    squarify(inner, sr.x, sr.y + top, sr.w, Math.max(1, sr.h - top)).forEach(function(c){
      var r = c.it.r, v = r[mode], tile = el('div', 'tile');
      tile.style.left = c.x + 'px'; tile.style.top = c.y + 'px'; tile.style.width = c.w + 'px'; tile.style.height = c.h + 'px';
      tile.style.background = heat(v, scale);
      if (c.w > 34 && c.h > 22) { tile.appendChild(el('b', null, r.s)); if (c.h > 34) tile.appendChild(el('span', null, pct(v, 1))) }
      if (c.w > 90 && c.h > 60) tile.style.fontSize = '13px';
      tile.onclick = function(){ openDes(d.ru ? 'MOEX:' + r.s : r.s, 'DES') };
      tile.onmousemove = function(e){ tip.style.display = 'block'; tip.style.left = Math.min(e.clientX + 12, window.innerWidth - 220) + 'px'; tip.style.top = (e.clientY + 12) + 'px';
        tip.textContent = r.s + ' · ' + r.n + ' · ' + price(r.px) + (d.ru ? ' ₽' : '') + ' · ' + pct(v) + TX('mcap_s') + money(r.mcap * 1e6, d.ru ? '₽' : '$') };
      tile.onmouseleave = function(){ tip.style.display = 'none' };
      box.appendChild(tile);
    });
    var lab = el('div', 'sec', sec.sec + ' ' + pct(sectorChange(sec.rows, mode), 1));
    lab.style.left = sr.x + 'px'; lab.style.top = sr.y + 'px'; lab.style.width = sr.w + 'px';
    box.appendChild(lab);
  });
}
function sectorChange(rows, k){
  var w = 0, x = 0;
  rows.forEach(function(r){ if (r[k] != null) { w += r.mcap; x += r.mcap * r[k] } });
  return w ? x / w : null;
}
RENDER['p-imap'] = function(){ setTimeout(renderImap, 30) };

/* ======================= GC / CB / WIRP ======================= */
var gc = {tab: 'GC', sel: ['US', 'DE', 'UK', 'JP']};
try { var sg = JSON.parse(store('gc_sel') || 'null'); if (Array.isArray(sg) && sg.length) gc.sel = sg } catch(e){}
var GC_COL = {US: '#6ea8ff', DE: '#f2cc60', UK: '#a78bfa', JP: '#ef5350', RU: '#2fbf71', EA: '#f2cc60', CA: '#ff8c5a', AU: '#56c1d6', CH: '#e0e0e0'};
var GC_TABS = {};
tabs($('gc-tabs'), 't', function(t){ gc.tab = t; renderGc() });
function openGc(tab){ gc.tab = tab || 'GC'; setTab($('gc-tabs'), 't', gc.tab); T.show('p-gc'); renderGc() }
function renderGc(){ return within('p-gc', renderGc, renderGc0) }
function renderGc0(){
  $('gc-code').textContent = gc.tab;
  var box = $('gc-body');
  page('rates.json', 300).then(function(d){ (GC_TABS[gc.tab] || drawGc)(box, d) })
    .catch(function(e){ clear(box).appendChild(el('div', 'empty', TX('gc_wait'))) });
}
function drawGc(box, d){
  clear(box);
  var curves = d.curves || {}, codes = ['US', 'DE', 'UK', 'JP', 'RU', 'CA', 'AU', 'CH'].filter(function(c){ return curves[c] });
  $('gc-title').textContent = TX('gc_title'); $('gc-sub').textContent = d.updated ? TX('updated_at', T.hm(d.updated)) : '';
  var chips = el('div', 'gc-c');
  codes.forEach(function(c){
    var b = el('button', 'chip' + (gc.sel.indexOf(c) >= 0 ? ' on' : ''), curves[c].flag + ' ' + locName(curves[c]));
    b.style.color = gc.sel.indexOf(c) >= 0 ? GC_COL[c] : '';
    b.onclick = function(){ var i = gc.sel.indexOf(c); if (i >= 0) gc.sel.splice(i, 1); else gc.sel.push(c); store('gc_sel', JSON.stringify(gc.sel)); drawGc(box, d) };
    chips.appendChild(b);
  });
  box.appendChild(chips);
  var sel = gc.sel.filter(function(c){ return curves[c] });
  if (!sel.length) { box.appendChild(el('div', 'empty', TX('pick_countries'))); return }
  var wrap = el('div', 'gc-wrap'); box.appendChild(wrap);
  var single = sel.length === 1 ? curves[sel[0]] : null;
  var draw = function(){ drawCurves(wrap, sel.map(function(c){ return {c: c, cv: curves[c]} }), single) };
  wrap.__draw = draw; if (canvases.indexOf(wrap) < 0) canvases.push(wrap); draw();
  var labels = [];
  sel.forEach(function(c){ curves[c].t.forEach(function(t, i){ if (!labels.some(function(x){ return x[0] === t })) labels.push([t, curves[c].x[i]]) }) });
  labels.sort(function(a, b){ return a[1] - b[1] });
  var gcols = [{t: TX('term')}];
  sel.forEach(function(c){ gcols.push({t: curves[c].flag + ' ' + c}); gcols.push({t: TX('wk')}) });
  var tb = table(gcols);
  labels.forEach(function(L){
    var tr = el('tr'); tr.appendChild(td(L[0], 'l'));
    sel.forEach(function(c){
      var cv = curves[c], i = cv.t.indexOf(L[0]);
      if (i < 0) { tr.appendChild(td('—', 'num')); tr.appendChild(td('', 'num')); return }
      tr.appendChild(td(num(cv.y[i], 2) + '%', 'num'));
      var w = cv.w && cv.w[i] != null ? Math.round((cv.y[i] - cv.w[i]) * 100) : null;
      tr.appendChild(td(w == null ? '—' : (w > 0 ? '+' : '') + w, 'num ' + (w == null ? 'flat' : w > 0 ? 'up' : w < 0 ? 'down' : 'flat')));
    });
    tb.body.appendChild(tr);
  });
  var foot = el('tfoot'), fr = el('tr'); fr.appendChild(td('10Y−2Y', 'l'));
  sel.forEach(function(c){
    var cv = curves[c], a = cv.t.indexOf('10Y'), b = cv.t.indexOf('2Y');
    var sp = a >= 0 && b >= 0 ? Math.round((cv.y[a] - cv.y[b]) * 100) : null;
    fr.appendChild(td(sp == null ? '—' : sp + TX('bp'), 'num ' + (sp < 0 ? 'down' : ''))); fr.appendChild(td(sp != null && sp < 0 ? TX('inv_s') : '', 'num'));
  });
  foot.appendChild(fr); tb.t.appendChild(foot);
  box.appendChild(tb.t);
}
function drawCurves(wrap, list, single){
  clear(wrap);
  var NS = 'http://www.w3.org/2000/svg', W = Math.max(280, wrap.clientWidth || 0), H = Math.max(160, Math.min(420, wrap.clientHeight || 0));
  var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); s.setAttribute('class', 'gc-svg');
  s.setAttribute('width', W); s.setAttribute('height', H); s.style.width = W + 'px'; s.style.height = H + 'px';
  var all = [];
  list.forEach(function(x){ x.cv.y.forEach(function(v){ all.push(v) }); if (single) [x.cv.w, x.cv.m].forEach(function(a){ (a || []).forEach(function(v){ if (v != null) all.push(v) }) }) });
  var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.1 || 0.5; lo -= pad; hi += pad;
  var xs = []; list.forEach(function(x){ x.cv.x.forEach(function(v){ xs.push(v) }) });
  var x0 = Math.sqrt(Math.min.apply(null, xs)), x1 = Math.sqrt(Math.max.apply(null, xs));
  var L = 10, R = 52, Tp = 10, B = 22;
  var X = function(v){ return L + (Math.sqrt(v) - x0) / ((x1 - x0) || 1) * (W - L - R) }, Y = function(v){ return Tp + (hi - v) / (hi - lo) * (H - Tp - B) };
  var line = function(x1_, y1_, x2_, y2_, col){ var l = document.createElementNS(NS, 'line'); l.setAttribute('x1', x1_); l.setAttribute('y1', y1_); l.setAttribute('x2', x2_); l.setAttribute('y2', y2_); l.setAttribute('stroke', col); s.appendChild(l) };
  var text = function(x, y, t, anchor){ var e = document.createElementNS(NS, 'text'); e.setAttribute('x', x); e.setAttribute('y', y); e.setAttribute('fill', '#6b7585'); e.setAttribute('font-size', '11'); if (anchor) e.setAttribute('text-anchor', anchor); e.textContent = t; s.appendChild(e) };
  for (var k = 0; k <= 4; k++) { var v = lo + (hi - lo) * k / 4; line(L, Y(v), W - R, Y(v), 'rgba(255,255,255,0.06)'); text(W - R + 6, Y(v) + 4, fmt(v, 2) + '%') }
  var ticks = [[0.25, '3M'], [1, '1Y'], [2, '2Y'], [5, '5Y'], [10, '10Y'], [20, '20Y'], [30, '30Y']];
  ticks.forEach(function(t){ if (Math.sqrt(t[0]) >= x0 - 1e-9 && Math.sqrt(t[0]) <= x1 + 1e-9) text(X(t[0]), H - 6, t[1], 'middle') });
  var path = function(xv, yv, col, dash, width){
    var dd = ''; xv.forEach(function(x, i){ if (yv[i] == null) return; dd += (dd ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(yv[i]).toFixed(1) });
    if (!dd) return; var p = document.createElementNS(NS, 'path'); p.setAttribute('d', dd); p.setAttribute('fill', 'none'); p.setAttribute('stroke', col);
    p.setAttribute('stroke-width', width || 2); if (dash) p.setAttribute('stroke-dasharray', dash); s.appendChild(p);
  };
  list.forEach(function(x){
    var col = GC_COL[x.c] || '#e0b23c';
    if (single) { if (x.cv.m) path(x.cv.x, x.cv.m, col, '1 4', 1.4); if (x.cv.w) path(x.cv.x, x.cv.w, col, '5 4', 1.4) }
    path(x.cv.x, x.cv.y, col, null, 2.2);
    x.cv.x.forEach(function(xx, i){ var c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', X(xx)); c.setAttribute('cy', Y(x.cv.y[i])); c.setAttribute('r', 2.6); c.setAttribute('fill', col);
      var t = document.createElementNS(NS, 'title'); t.textContent = locName(x.cv) + ' ' + x.cv.t[i] + ': ' + fmt(x.cv.y[i], 2) + '%'; c.appendChild(t); s.appendChild(c) });
  });
  wrap.appendChild(s);
}
function drawCb(box, d){
  clear(box);
  $('gc-title').textContent = TX('cb_title'); $('gc-sub').textContent = TX('cb_src');
  var rows = d.cb || [];
  if (!rows.length) { box.appendChild(el('div', 'empty', TX('no_data_yet'))); return }
  var tb = table(cols(TX('cb_cols')));
  rows.forEach(function(c){
    var tr = el('tr'); tr.appendChild(td(c.flag + ' ' + locName(c), 'l'));
    tr.appendChild(td(c.lo != null ? num(c.lo, 2) + '–' + num(c.hi, 2) + '%' : num(c.rate, 2) + '%', 'num'));
    tr.appendChild(td(c.prev != null ? num(c.prev, 2) + '%' : '—', 'num'));
    var dlt = c.prev != null ? Math.round((c.rate - c.prev) * 100) : null;
    tr.appendChild(td(dlt == null ? '—' : (dlt > 0 ? '+' : '') + dlt + TX('bp'), 'num ' + (dlt > 0 ? 'up' : dlt < 0 ? 'down' : 'flat')));
    tr.appendChild(td(c.since ? dmy(c.since) : '—', 'num')); tr.appendChild(td(c.date ? dmy(c.date) : '—', 'num'));
    tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
function drawWirp(box, d){
  clear(box);
  var w = d.wirp;
  $('gc-title').textContent = TX('wirp_title'); $('gc-sub').textContent = TX('wirp_sub');
  if (!w || !w.meetings || !w.meetings.length) { box.appendChild(el('div', 'empty', TX('wirp_wait'))); return }
  var st = el('div', 'stat');
  [[TX('w_target'), num(w.lo, 2) + '–' + num(w.hi, 2) + '%'], [TX('w_effr'), num(w.effr, 2) + '%'], [TX('w_asof'), dmy(w.date)]].forEach(function(x){ var s = el('span', null, x[0] + ': '); s.appendChild(el('b', null, x[1])); st.appendChild(s) });
  box.appendChild(st);
  var tb = table(cols(TX('wirp_cols'), [4]));
  var pn = TX('w_probs');
  w.meetings.forEach(function(m){
    var tr = el('tr'); tr.appendChild(td(dmy(m.date), 'l')); tr.appendChild(td(num(m.after, 3) + '%', 'num'));
    tr.appendChild(td((m.d_bp > 0 ? '+' : '') + num(m.d_bp, 1) + TX('bp'), 'num ' + (m.d_bp > 0.5 ? 'up' : m.d_bp < -0.5 ? 'down' : 'flat')));
    tr.appendChild(td((m.cum_bp > 0 ? '+' : '') + num(m.cum_bp, 1) + TX('bp'), 'num ' + (m.cum_bp > 0.5 ? 'up' : m.cum_bp < -0.5 ? 'down' : 'flat')));
    var cell = el('td', 'l'), bar = el('div', 'prob');
    var parts = [['cut50', '#a01818', pn.cut50], ['cut', '#ef5350', pn.cut], ['hold', '#6b7585', pn.hold], ['hike', '#2fbf71', pn.hike], ['hike50', '#0f7a3e', pn.hike50]];
    var lbl = [];
    parts.forEach(function(p){ var v = m[p[0]]; if (!v) return; var i = el('i'); i.style.width = v + '%'; i.style.background = p[1]; i.title = p[2] + ': ' + v + '%'; bar.appendChild(i); lbl.push(p[2] + ' ' + v + '%') });
    cell.appendChild(bar); cell.appendChild(el('div', 'note', lbl.join(' · '))); cell.lastChild.style.padding = '2px 0 0';
    tr.appendChild(cell); tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
GC_TABS.GC = drawGc; GC_TABS.CB = drawCb; GC_TABS.WIRP = drawWirp;
RENDER['p-gc'] = function(){ if (!$('gc-body').querySelector('table,svg')) renderGc() };

/* ======================= ECST / FXC / CORR / OPT / IPO ======================= */
var ana = {tab: 'ECST', country: '', corr: ['S&P', 'NASDAQ', 'DAX', 'NIKKEI', 'IMOEX', 'BRENT', 'GOLD', 'EURUSD', 'UST10', 'BTC'], corrRange: '1y'};
try { var sc = JSON.parse(store('corr_syms') || 'null'); if (Array.isArray(sc) && sc.length) ana.corr = sc.slice(0, 12) } catch(e){}
tabs($('ana-tabs'), 't', function(t){ ana.tab = t; renderAna() });
function openAna(tab, arg){
  ana.tab = tab; setTab($('ana-tabs'), 't', tab);
  if (tab === 'ECST') ana.country = arg ? String(arg).trim().toUpperCase() : '';
  if (tab === 'CORR' && arg) {
    var p = String(arg).trim().split(/[\s,]+/).filter(Boolean);
    if (p.length && /^(3M|6M|1Y|2Y|5Y)$/i.test(p[p.length - 1])) ana.corrRange = p.pop().toLowerCase();
    if (p.length >= 2) { ana.corr = p.map(upSym).slice(0, 12); store('corr_syms', JSON.stringify(ana.corr)) }
  }
  T.show('p-ana'); renderAna();
}
function renderAna(){ return within('p-ana', renderAna, renderAna0) }
function renderAna0(){
  $('ana-code').textContent = ana.tab === 'OPT' ? 'OMON' : ana.tab;
  var box = $('ana-body');
  $('ana-sub').textContent = '';
  ({ECST: drawEcst, FXC: drawFxc, CORR: drawCorr, OPT: drawOpt, IPO: drawIpo}[ana.tab] || drawEcst)(box);
}
var ECST_ALIAS = {US: 'USA', UK: 'GBR', GB: 'GBR', RU: 'RUS', CN: 'CHN', DE: 'DEU', JP: 'JPN', IN: 'IND', FR: 'FRA', IT: 'ITA', CA: 'CAN', BR: 'BRA',
  KR: 'KOR', AU: 'AUS', ES: 'ESP', MX: 'MEX', ID: 'IDN', TR: 'TUR', SA: 'SAU', CH: 'CHE', ZA: 'ZAF', KZ: 'KAZ', EU: 'EURO', EA: 'EURO', WORLD: 'WEOWORLD'};
function drawEcst(box){
  $('ana-title').textContent = TX('ecst_title');
  page('macro.json', 3600).then(function(d){
    if (ana.tab !== 'ECST') return;
    clear(box);
    var rows = d.rows || [], years = d.years || [], y = new Date().getUTCFullYear(), iy = years.indexOf(y);
    $('ana-sub').textContent = TX('updated_at', T.hm(d.updated));
    var nm = function(r){ return I.ru ? r.ru : I.country(r.c, r.en) };
    var q = ana.country, code = ECST_ALIAS[q] || q;
    var one = q && rows.find(function(r){ return r.c === code || r.en.toUpperCase() === q || r.ru.toUpperCase() === q || (I.xl && nm(r) === q) || r.en.toUpperCase().indexOf(q) === 0 || r.ru.toUpperCase().indexOf(q) === 0 });
    if (one) {
      var back = el('div', 'ptabs'), bb = el('button', null, TX('ecst_back')); bb.onclick = function(){ ana.country = ''; drawEcst(box) }; back.appendChild(bb);
      back.appendChild(el('span', 'sp')); box.appendChild(back);
      h4(box, nm(one));
      var tb = table([{t: TX('ecst_ind'), l: true}].concat(years.map(function(x){ return {t: String(x) + (x > y ? '*' : '')} })));
      Object.keys(d.ind || {}).forEach(function(k){
        var v = (one.v || {})[k]; if (!v) return;
        var tr = el('tr'); tr.appendChild(td(I.ind(k, d.ind[k]), 'l'));
        v.forEach(function(x, i){ tr.appendChild(td(x == null ? '—' : fmt(x, k === 'NGDPD' ? 0 : 1), 'num' + (years[i] > y ? ' flat' : ''))) });
        tb.body.appendChild(tr);
      });
      box.appendChild(tb.t);
      box.appendChild(el('div', 'note', '* ' + TX('fcst_w')));
      return;
    }
    var mp = d.map || {};
    if (q && code.length === 3 && Object.keys(d.ind || {}).some(function(k){ return mp[k] && mp[k][code] != null })) {
      var back2 = el('div', 'ptabs'), bb2 = el('button', null, TX('ecst_back')); bb2.onclick = function(){ ana.country = ''; drawEcst(box) }; back2.appendChild(bb2);
      back2.appendChild(el('span', 'sp')); box.appendChild(back2);
      h4(box, (window.MAPS && window.MAPS.countryName ? window.MAPS.countryName(code) : code) + ' · ' + (mp.year || y));
      var t2 = table([{t: TX('ecst_ind'), l: true}, {t: String(mp.year || y)}]);
      Object.keys(d.ind || {}).forEach(function(k){ var x = mp[k] && mp[k][code]; if (x == null) return; var tr = el('tr'); tr.appendChild(td(I.ind(k, d.ind[k]), 'l')); tr.appendChild(td(fmt(x, 1), 'num')); t2.body.appendChild(tr) });
      box.appendChild(t2.t);
      return;
    }
    var v = function(r, k, i){ var a = (r.v || {})[k]; return a && a[i] != null ? a[i] : null };
    var tb2 = table(cols(TX('ecst_cols', y), [0]));
    rows.forEach(function(r){
      var tr = el('tr', 'row'); tr.dataset.c = r.c; tr.appendChild(td(nm(r), 'l'));
      [['NGDP_RPCH', iy, 1], ['NGDP_RPCH', iy + 1, 1], ['PCPIPCH', iy, 0], ['PCPIPCH', iy + 1, 0], ['LUR', iy, 0], ['GGXCNL_NGDP', iy, 1], ['GGXWDG_NGDP', iy, 0], ['BCA_NGDPD', iy, 1]].forEach(function(c){
        var x = v(r, c[0], c[1]);
        tr.appendChild(td(x == null ? '—' : fmt(x, 1), 'num' + (c[2] && x != null ? ' ' + cls(x) : '')));
      });
      tb2.body.appendChild(tr);
    });
    tb2.t.onclick = function(e){ var tr = e.target.closest('tr.row'); if (tr) { ana.country = tr.dataset.c; drawEcst(box) } };
    box.appendChild(tb2.t);
  }).catch(function(){ clear(box).appendChild(el('div', 'empty', TX('ecst_wait'))) });
}
var FX_CUR = [['USD', null, 0], ['EUR', 'EUR/USD', 0], ['GBP', 'GBPUSD', 0], ['JPY', 'USDJPY', 1], ['CHF', 'USDCHF', 1], ['CNY', 'USDCNY', 1], ['RUB', 'USD/RUB', 1]];
function drawFxc(box){
  $('ana-title').textContent = TX('fxc_title');
  clear(box);
  var Q = T.Q, cur = [];
  FX_CUR.forEach(function(c){
    if (!c[1]) return cur.push({c: c[0], usd: 1, ch: 0});
    var q = Q[c[1]]; if (!q || !q.value) return;
    var g = q.change != null ? q.change / 100 : null;
    cur.push(c[2] ? {c: c[0], usd: 1 / q.value, ch: g == null ? null : 1 / (1 + g) - 1} : {c: c[0], usd: q.value, ch: g});
  });
  if (cur.length < 3) { box.appendChild(el('div', 'empty', TX('fxc_wait'))); setTimeout(function(){ if (ana.tab === 'FXC' && visible('p-ana')) drawFxc(box) }, 4000); return }
  var tb = table([{t: ''}].concat(cur.map(function(c){ return {t: c.c} })));
  tb.t.classList.add('mx');
  cur.forEach(function(a){
    var tr = el('tr'); tr.appendChild(td(a.c, 'l tkc'));
    cur.forEach(function(b){
      if (a === b) return tr.appendChild(td('—', 'flat'));
      var x = a.usd / b.usd, c = a.ch != null && b.ch != null ? ((1 + a.ch) / (1 + b.ch) - 1) * 100 : null;
      var cell = td(fmt(x, x >= 100 ? 2 : x >= 1 ? 4 : 6));
      cell.appendChild(el('small', cls(c), pct(c, 2))); cell.title = '1 ' + a.c + ' = ' + fmt(x, 6) + ' ' + b.c;
      tr.appendChild(cell);
    });
    tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
}
function pearson(a, b){
  var n = a.length; if (n < 10) return null;
  var ma = 0, mb = 0; for (var i = 0; i < n; i++) { ma += a[i]; mb += b[i] } ma /= n; mb /= n;
  var sab = 0, saa = 0, sbb = 0;
  for (var j = 0; j < n; j++) { var x = a[j] - ma, y = b[j] - mb; sab += x * y; saa += x * x; sbb += y * y }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
}
function dailyReturns(h){
  var out = {}, prev = null;
  for (var i = 0; i < h.c.length; i++) {
    var d = new Date(h.t[i] * 1000).toISOString().slice(0, 10);
    if (prev != null && h.c[i] && prev) out[d] = h.c[i] / prev - 1;
    prev = h.c[i];
  }
  return out;
}
function corrMatrix(series){
  return series.map(function(a){ return series.map(function(b){
    if (a === b) return 1;
    var xs = [], ys = [];
    Object.keys(a.r).forEach(function(d){ if (b.r[d] != null) { xs.push(a.r[d]); ys.push(b.r[d]) } });
    return pearson(xs, ys);
  }) });
}
function drawCorr(box){
  var range = ana.corrRange, syms = ana.corr.slice();
  $('ana-title').textContent = TX('corr_title', TX('ranges')[range] || range);
  clear(box);
  var f = el('form', 'frm'); f.autocomplete = 'off';
  var inp = el('input', 't'); inp.placeholder = TX('add_ticker'); inp.style.width = '140px'; f.appendChild(inp);
  var add = el('button', 'btn', TX('add')); add.type = 'submit'; f.appendChild(add);
  ['3m', '1y', '5y'].forEach(function(r){ var b = el('button', 'chipbtn' + (r === range ? ' on' : ''), r.toUpperCase()); b.type = 'button'; b.onclick = function(){ ana.corrRange = r; drawCorr(box) }; f.appendChild(b) });
  syms.forEach(function(s, i){ var b = el('button', 'chipbtn', s + ' ✕'); b.type = 'button'; b.onclick = function(){ ana.corr.splice(i, 1); store('corr_syms', JSON.stringify(ana.corr)); drawCorr(box) }; f.appendChild(b) });
  f.onsubmit = function(e){ e.preventDefault(); inp.value.split(/[\s,]+/).filter(Boolean).forEach(function(s){ s = upSym(s); if (ana.corr.indexOf(s) < 0 && ana.corr.length < 12) ana.corr.push(s) }); store('corr_syms', JSON.stringify(ana.corr)); drawCorr(box) };
  box.appendChild(f);
  if (syms.length < 2) { box.appendChild(el('div', 'empty', TX('corr_few'))); return }
  if (!T.api()) return noApi(box, TX('m_corr'));
  var note = el('div', 'loading', TX('loading_d')); box.appendChild(note);
  var token = ana.corrToken = {};
  var stale = function(){ return token !== ana.corrToken || ana.tab !== 'CORR' || range !== ana.corrRange || syms.join() !== ana.corr.join() };
  api('/api/corr?s=' + encodeURIComponent(syms.join(',')) + '&r=' + range, {ttl: 600, timeout: 40, allowError: true}).then(function(d){
    if (!d || !d.m) throw new Error((d && d.error) || 'old server');
    if (stale()) return;
    note.remove();
    drawCorrTable(box, d.syms.map(function(s, i){ return {s: s} }), d.m, (d.bad || []).map(function(b){ return b.s }));
  }).catch(function(e){
    if (stale()) return;
    if (!/old server|HTTP 404/.test(e.message)) { note.remove(); return errBox(box, e) }
    corrPerSymbol(box, note, syms, range, stale);
  });
}
function corrPerSymbol(box, note, syms, range, stale){
  Promise.all(syms.map(function(s){ return history(s, range).catch(function(e){ return {error: e.message} }) })).then(function(arr){
    if (stale()) return;
    note.remove();
    var series = [], bad = [];
    arr.forEach(function(h, i){ if (h.error || !h.c) bad.push(syms[i]); else series.push({s: syms[i], r: dailyReturns(h)}) });
    drawCorrTable(box, series, corrMatrix(series), bad);
  });
}
function drawCorrTable(box, series, m, bad){
  var tb = table([{t: ''}].concat(series.map(function(x){ return {t: x.s} })));
  tb.t.classList.add('mx');
  series.forEach(function(a, i){
    var tr = el('tr'); tr.appendChild(td(a.s, 'l tkc'));
    m[i].forEach(function(v, j){ var c = td(v == null ? '—' : fmt(v, 2)); if (i !== j && v != null) { c.style.background = heat(v, 1); c.style.color = '#fff' } c.title = a.s + ' / ' + series[j].s; tr.appendChild(c) });
    tb.body.appendChild(tr);
  });
  box.appendChild(tb.t);
  if (bad.length) box.appendChild(el('div', 'note', TX('part_fail') + bad.join(', ')));
}
function drawOpt(box){
  $('ana-title').textContent = TX('opt_title');
  page('options.json', 600).then(function(d){
    if (ana.tab !== 'OPT') return;
    clear(box);
    $('ana-sub').textContent = d.updated ? TX('updated_at', T.hm(d.updated)) : '';
    var tb = table(cols(TX('opt_cols'), [1]));
    (d.rows || []).forEach(function(r){
      var tr = el('tr', 'row'); tr.dataset.s = r.s;
      tr.appendChild(td(r.s, 'l tkc')); tr.appendChild(td(r.n || '', 'l')); tr.appendChild(td(price(r.px), 'num')); tr.appendChild(chg(r.chg));
      tr.appendChild(td(num(r.iv30, 1) + '%', 'num')); tr.appendChild(td((r.iv30_chg > 0 ? '+' : '') + num(r.iv30_chg, 1), 'num ' + cls(r.iv30_chg)));
      tr.appendChild(td(fmt(r.c_vol, 0), 'num')); tr.appendChild(td(fmt(r.p_vol, 0), 'num'));
      tr.appendChild(td(num(r.pcr_vol, 2), 'num' + (r.pcr_vol > 1 ? ' down' : ''))); tr.appendChild(td(num(r.pcr_oi, 2), 'num' + (r.pcr_oi > 1 ? ' down' : '')));
      tb.body.appendChild(tr);
    });
    tb.t.onclick = function(e){ var tr = e.target.closest('tr.row'); if (tr) openDes(tr.dataset.s, 'OMON') };
    box.appendChild(tb.t);
  }).catch(function(){ clear(box).appendChild(el('div', 'empty', TX('opt_wait'))) });
}
function drawIpo(box){
  $('ana-title').textContent = TX('ipo_title');
  if (!T.api()) return noApi(box, TX('m_ipo'));
  loading(box);
  api('/api/ipo', {ttl: 900}).then(function(d){
    if (!d.ipo || !d.ipo.length) return page('ipo.json', 900).then(function(f){ return f && f.ipo && f.ipo.length ? f : d }, function(){ return d });
    return d;
  }, function(e){ return page('ipo.json', 900).catch(function(){ throw e }) }).then(function(d){
    if (ana.tab !== 'IPO') return;
    clear(box);
    $('ana-sub').textContent = d.updated ? TX('updated_at', T.hm(d.updated)) : '';
    var list = d.ipo || [];
    if (!list.length) { box.appendChild(el('div', 'empty', TX('ipo_none'))); return }
    if (!list.some(function(x){ return x.status === 'expected' })) box.appendChild(el('div', 'note', TX('ipo_none')));
    var st = TX('ipo_status'), tb = table(cols(TX('ipo_cols'), [1, 2, 3]));
    list.forEach(function(x){
      var tr = el('tr'); tr.appendChild(td(dmy(x.date), 'l')); tr.appendChild(td(x.symbol || '', 'l tkc')); tr.appendChild(td(x.name || '', 'l')); tr.appendChild(td(x.exchange || '', 'l'));
      tr.appendChild(td(x.price ? '$' + x.price : '—', 'num')); tr.appendChild(td(x.numberOfShares ? fmt(x.numberOfShares, 0) : '—', 'num'));
      tr.appendChild(td(x.totalSharesValue ? money(x.totalSharesValue) : '—', 'num')); tr.appendChild(td(st[x.status] || x.status || '', 'num'));
      tb.body.appendChild(tr);
    });
    box.appendChild(tb.t);
  }).catch(function(e){ errBox(box, e) });
}
RENDER['p-ana'] = function(){ if (!$('ana-body').querySelector('table, .loading')) renderAna() };

/* ======================= W / PORT / ALRT ======================= */
var My = (function(){
  var st = {tab: 'W', w: [], p: [], alerts: [], server: false, synced: false, quotes: {}, timer: null, msg: ''};
  var PAPER_START = 100000, paper = null;
  function paperLoad(){
    try { paper = JSON.parse(store('my_paper') || 'null') } catch(e){ paper = null }
    if (!paper || typeof paper !== 'object' || !isFinite(paper.cash) || typeof paper.pos !== 'object' || !Array.isArray(paper.hist)) paper = {cash: PAPER_START, start: PAPER_START, pos: {}, hist: [], at: Date.now()};
  }
  paperLoad();
  function paperSave(){ store('my_paper', JSON.stringify(paper)) }
  try { st.w = JSON.parse(store('my_w') || '[]') || []; st.p = JSON.parse(store('my_p') || '[]') || [] } catch(e){}
  tabs($('my-tabs'), 't', function(t){ st.tab = t; render() });
  function saveLocal(){ store('my_w', JSON.stringify(st.w)); store('my_p', JSON.stringify(st.p)) }
  var pushT = null;
  function push(){
    saveLocal();
    if (!st.server) return;
    clearTimeout(pushT);
    st.pending = (st.pending || 0) + 1;
    pushT = setTimeout(function(){
      api('/api/me', {method: 'POST', body: {w: st.w, p: st.p}}).then(function(d){ if (d.ok && st.pending === 1) { st.w = d.w; st.p = d.p; saveLocal(); render(true) } })
        .catch(function(e){ st.msg = TX('not_saved') + e.message; render() })
        .then(function(){ st.pending = Math.max(0, st.pending - 1) });
    }, 400);
  }
  function sync(){
    if (!T.api() || !T.hasIdentity()) { st.server = false; return Promise.resolve() }
    return api('/api/me' + (I.q ? '?' + I.q : ''), {allowError: true}).then(function(d){
      if (!d.ok) { st.server = false; return }
      st.server = true;
      st.alerts = d.alerts || [];
      if (st.pending) return;
      var lw = st.w.slice(), lp = st.p.slice();
      st.w = d.w || []; st.p = d.p || [];
      if (!st.synced && (lw.some(function(s){ return st.w.indexOf(s) < 0 }) || (!st.p.length && lp.length))) {
        lw.forEach(function(s){ if (st.w.indexOf(s) < 0) st.w.push(s) });
        if (!st.p.length) st.p = lp;
        push();
      }
      st.synced = true; saveLocal();
    }).catch(function(){ st.server = false });
  }
  function syms(){ var a = st.w.slice(); st.p.forEach(function(x){ if (a.indexOf(x.s) < 0) a.push(x.s) }); Object.keys(paper.pos).forEach(function(s){ if (a.indexOf(s) < 0) a.push(s) }); return a }
  function loadQuotes(){
    var s = syms();
    if (!s.length || !T.api()) return Promise.resolve();
    return api('/api/quote?s=' + encodeURIComponent(s.join(','))).then(function(d){
      var q = d.quotes || {};
      Object.keys(q).forEach(function(k){ st.quotes[k] = q[k] });
    }).catch(function(){});
  }
  function q(s){ return st.quotes[s] || st.quotes[upSym(s)] || null }
  function loop(){
    clearTimeout(st.timer);
    if (visible('p-my') && !document.hidden) loadQuotes().then(function(){ render(true) });
    st.timer = setTimeout(loop, 30000);
  }
  function addWatch(list){
    list.map(upSym).filter(Boolean).forEach(function(s){ if (st.w.indexOf(s) < 0 && st.w.length < 40) st.w.push(s) });
    push(); loadQuotes().then(function(){ render() });
  }
  function open(tab, prefill){
    st.tab = tab || st.tab; setTab($('my-tabs'), 't', st.tab); T.show('p-my');
    st.prefill = prefill ? {tab: st.tab, v: prefill} : null;
    sync().then(function(){ return loadQuotes() }).then(function(){ render() });
    render();
  }
  function render(quiet){
    var box = $('my-body'), keep = box.scrollTop;
    $('my-code').textContent = st.tab;
    $('my-sub').textContent = TX(st.server ? 'shared' : 'local_only');
    if (quiet && box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') { patchQuotes(box); return }
    var drafts = {}, focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    if (!st.noDraft) box.querySelectorAll('input[data-k]').forEach(function(i){ if (i.value) drafts[i.dataset.k] = i.value });
    st.noDraft = false;
    clear(box);
    if (st.msg) {
      if (st.msg !== st.msgShown) { st.msgShown = st.msg; st.msgAt = Date.now() }
      if (Date.now() - st.msgAt < 8000) box.appendChild(el('div', 'err', st.msg)); else st.msg = st.msgShown = '';
    }
    ({W: renderW, PORT: renderPort, ALRT: renderAlrt, PAPR: renderPaper})[st.tab](box);
    box.querySelectorAll('input[data-k]').forEach(function(i){ if (drafts[i.dataset.k] && !i.value) i.value = drafts[i.dataset.k]; if (i.dataset.k === focused) i.focus() });
    box.scrollTop = keep;
  }
  function patchQuotes(box){
    box.querySelectorAll('tr[data-s]').forEach(function(tr){
      var x = q(tr.dataset.s); if (!x) return;
      var p = tr.querySelector('[data-k=p]'), c = tr.querySelector('[data-k=c]');
      if (p) { var t = price(x.px); if (p.textContent !== t) { p.textContent = t; T.flash(p, 1) } }
      if (c) { c.textContent = pct(x.ch); c.className = 'num ' + cls(x.ch) }
    });
  }
  function takePrefill(tab){ var p = st.prefill; if (p && p.tab === tab) { st.prefill = null; return p.v } return '' }
  function form(ph, btn, onSubmit, extra){
    var f = el('form', 'frm'); f.autocomplete = 'off';
    var i = el('input', 't'); i.placeholder = ph; i.style.width = '170px'; i.dataset.k = st.tab + '-main'; f.appendChild(i);
    (extra || []).forEach(function(x){ f.appendChild(x) });
    var b = el('button', 'btn solid', btn); b.type = 'submit'; f.appendChild(b);
    f.onsubmit = function(e){ e.preventDefault(); onSubmit(i.value, f) };
    return {f: f, i: i};
  }
  function openSym(s){ if (isStock(s)) openDes(s, 'DES'); else T.runCommand(s) }
  function renderW(box){
    var fm = form(TX('w_ph'), TX('add'), function(v){ st.noDraft = true; addWatch(v.split(/[\s,]+/).filter(Boolean)) });
    box.appendChild(fm.f);
    if (!st.w.length) { box.appendChild(el('div', 'empty', TX('w_empty'))); return }
    var tb = table(cols(TX('w_cols'), [1]));
    st.w.forEach(function(s){
      var x = q(s) || {}, tr = el('tr', 'row'); tr.dataset.s = s;
      var nm = (I.ru && x.name_ru) || (I.xl && I.mktXl(x.key)) || x.name;
      tr.appendChild(td(s, 'l tkc')); tr.appendChild(td(nm && nm !== s ? nm : '', 'l'));
      var p = td(x.px != null ? price(x.px) + (x.cur === '₽' ? ' ₽' : '') : '—', 'num'); p.dataset.k = 'p'; tr.appendChild(p);
      var c = chg(x.ch); c.dataset.k = 'c'; tr.appendChild(c);
      var xx = el('td', 'x'), del = el('button', null, '✕');
      del.onclick = function(e){ e.stopPropagation(); st.w = st.w.filter(function(z){ return z !== s }); push(); render() };
      xx.appendChild(del); tr.appendChild(xx);
      tr.onclick = function(){ openSym(s) };
      tb.body.appendChild(tr);
    });
    box.appendChild(tb.t);
  }
  function renderPort(box){
    var qty = el('input', 'n'); qty.placeholder = TX('qty'); qty.inputMode = 'decimal'; qty.dataset.k = 'port-q';
    var pr = el('input', 'n'); pr.placeholder = TX('px_ph'); pr.inputMode = 'decimal'; pr.dataset.k = 'port-p';
    var sell = el('button', 'btn', TX('sell')); sell.type = 'button';
    var fm = form(TX('ticker'), TX('buy'), function(v){ trade(v, qty.value, pr.value, 1) }, [qty, pr]);
    fm.f.appendChild(sell);
    sell.onclick = function(){ trade(fm.i.value, qty.value, pr.value, -1) };
    fm.i.value = takePrefill('PORT');
    box.appendChild(fm.f);
    if (!st.p.length) { box.appendChild(el('div', 'empty', TX('port_empty'))); return }
    var tb = table(cols(TX('port_cols')));
    var tot = {};
    st.p.forEach(function(x){
      var qq = q(x.s) || {}, cur = qq.cur === '₽' ? '₽' : '$', val = qq.px != null ? qq.px * x.q : null, pl = val != null ? val - x.c * x.q : null;
      var t = tot[cur] = tot[cur] || {val: 0, cost: 0, day: 0};
      if (val != null) { t.val += val; t.cost += x.c * x.q; if (qq.ch != null) t.day += val - val / (1 + qq.ch / 100) }
      var tr = el('tr', 'row'); tr.dataset.s = x.s;
      tr.appendChild(td(x.s, 'l tkc')); tr.appendChild(td(fmt(x.q, x.q % 1 ? 4 : 0), 'num')); tr.appendChild(td(price(x.c), 'num'));
      var p = td(price(qq.px), 'num'); p.dataset.k = 'p'; tr.appendChild(p);
      var c = chg(qq.ch); c.dataset.k = 'c'; tr.appendChild(c);
      tr.appendChild(td(money(val, cur), 'num')); tr.appendChild(td(pl == null ? '—' : (pl >= 0 ? '+' : '') + money(pl, cur), 'num ' + cls(pl)));
      tr.appendChild(chg(pl != null && x.c ? (qq.px / x.c - 1) * 100 : null, 1));
      var xx = el('td', 'x'), del = el('button', null, '✕');
      del.onclick = function(e){ e.stopPropagation(); if (!confirm(TX('remove_q', x.s))) return; st.p = st.p.filter(function(z){ return z !== x }); push(); render() };
      xx.appendChild(del); tr.appendChild(xx);
      tr.onclick = function(){ openSym(x.s) };
      tb.body.appendChild(tr);
    });
    var foot = el('tfoot');
    Object.keys(tot).forEach(function(cur){
      var t = tot[cur], fr = el('tr');
      fr.appendChild(td(TX('total') + cur, 'l')); fr.appendChild(td('')); fr.appendChild(td(''));
      fr.appendChild(td('')); fr.appendChild(chg(t.val ? t.day / (t.val - t.day) * 100 : null));
      fr.appendChild(td(money(t.val, cur), 'num')); fr.appendChild(td((t.val - t.cost >= 0 ? '+' : '') + money(t.val - t.cost, cur), 'num ' + cls(t.val - t.cost)));
      fr.appendChild(chg(t.cost ? (t.val / t.cost - 1) * 100 : null, 1)); fr.appendChild(td(''));
      foot.appendChild(fr);
    });
    tb.t.appendChild(foot);
    box.appendChild(tb.t);
  }
  function trade(sym, qty, px, sign){
    sym = upSym(sym); var n = parseFloat(String(qty).replace(',', '.')), p = px === '' ? null : parseFloat(String(px).replace(',', '.'));
    if (!sym || !(n > 0)) { st.msg = TX('need_qty'); return render() }
    var go = function(price_){
      var pos = st.p.find(function(x){ return x.s === sym });
      if (sign > 0) { if (pos) { var nq = pos.q + n; pos.c = (pos.q * pos.c + n * price_) / nq; pos.q = nq } else st.p.push({s: sym, q: n, c: price_}) }
      else { if (!pos) { st.msg = TX('not_in_port', sym); return render() } pos.q -= n; if (pos.q <= 1e-9) st.p = st.p.filter(function(x){ return x !== pos }) }
      st.noDraft = true; push(); loadQuotes().then(function(){ render() });
    };
    if (p != null && !isNaN(p)) return go(p);
    api('/api/quote?s=' + encodeURIComponent(sym)).then(function(d){
      var x = Object.values(d.quotes || {})[0];
      if (!x || x.px == null) throw new Error(TX('no_price_x', sym));
      if (x.key && x.key !== sym) sym = x.key;
      st.quotes[sym] = x; go(x.px);
    }).catch(function(e){ st.msg = TX('price_fail', e.message); render() });
  }
  function renderAlrt(box){
    if (!T.api()) return noApi(box, TX('alrt_fn'));
    if (!st.server) {
      box.appendChild(el('div', 'empty', TX('alrt_signin')));
      if (T.hasIdentity()) sync().then(function(){ if (st.server) render() });
      return;
    }
    var fm = form(TX('alrt_ph'), TX('set_btn'), function(v){
      api('/api/me' + (I.q ? '?' + I.q : ''), {method: 'POST', body: {op: 'alert_add', text: v}, allowError: true}).then(function(d){
        if (!d.ok) { st.msg = d.error; return render() }
        st.alerts = d.alerts; st.noDraft = true; render();
      }).catch(function(e){ st.msg = e.message; render() });
    });
    fm.i.style.width = '320px'; fm.i.style.textTransform = 'none';
    fm.i.value = takePrefill('ALRT');
    box.appendChild(fm.f);
    if (!st.alerts.length) { box.appendChild(el('div', 'empty', TX('alrt_empty'))); return }
    var tb = table(cols(TX('alrt_cols'), [1]));
    st.alerts.forEach(function(a){
      var tr = el('tr'); tr.appendChild(td(String(a.id), 'l'));
      var cond = a.k === 'news' ? TX('a_news', a.kw) : a.k === 'chg' ? TX('a_chg', a.s, fmt(a.v, a.v % 1 ? 1 : 0)) : TX('a_px', a.s, a.op, price(a.v));
      tr.appendChild(td(cond, 'l'));
      var x = a.s ? q(a.s) : null; tr.appendChild(td(x && x.px != null ? price(x.px) + ' ' + pct(x.ch) : '', 'num'));
      tr.appendChild(td(a.t ? dmy(a.t.slice(0, 10)) : '', 'num'));
      var xx = el('td', 'x'), del = el('button', null, '✕');
      del.onclick = function(){ api('/api/me', {method: 'POST', body: {op: 'alert_del', id: a.id}}).then(function(d){ st.alerts = d.alerts || []; render() }).catch(function(e){ st.msg = e.message; render() }) };
      xx.appendChild(del); tr.appendChild(xx); tb.body.appendChild(tr);
    });
    box.appendChild(tb.t);
    var ps = st.alerts.filter(function(a){ return a.s }).map(function(a){ return a.s });
    if (ps.some(function(s){ return !q(s) })) { api('/api/quote?s=' + encodeURIComponent(ps.join(','))).then(function(d){ Object.keys(d.quotes || {}).forEach(function(k){ st.quotes[k] = d.quotes[k] }); render(true) }).catch(function(){}) }
  }
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) loop() });
  setTimeout(function(){ sync().then(loop) }, 1500);
  function renderPaper(box){
    var eq = paper.cash, rows = [];
    Object.keys(paper.pos).forEach(function(s){
      var x = paper.pos[s], qq = q(s) || {}, val = qq.px != null ? qq.px * x.q : x.c * x.q;
      eq += val; rows.push({s: s, q: x.q, c: x.c, px: qq.px, ch: qq.ch, val: val, pl: qq.px != null ? (qq.px - x.c) * x.q : null});
    });
    var tot = eq - paper.start;
    var stl = el('div', 'stat');
    [[TX('pp_equity'), money(eq)], [TX('pp_cash'), money(paper.cash)], [TX('pp_pl'), (tot >= 0 ? '+' : '') + money(tot) + ' (' + pct(tot / paper.start * 100) + ')', cls(tot)],
     [TX('pp_trades'), fmt(paper.hist.length, 0)]].forEach(function(x){ var sp = el('span', null, x[0] + ': '); sp.appendChild(el('b', x[2] || null, x[1])); stl.appendChild(sp) });
    box.appendChild(stl);
    var amt = el('input', 'n'); amt.placeholder = TX('pp_amt'); amt.dataset.k = 'paper-a'; amt.style.width = '110px';
    var sell = el('button', 'btn', TX('sell')); sell.type = 'button';
    var fm = form(TX('ticker'), TX('buy'), function(v){ paperTrade(v, amt.value, 1) }, [amt]);
    fm.f.appendChild(sell);
    sell.onclick = function(){ paperTrade(fm.i.value, amt.value, -1) };
    var rst = el('button', 'btn', TX('pp_reset')); rst.type = 'button'; rst.style.marginLeft = 'auto';
    rst.onclick = function(){ if (!confirm(TX('pp_reset_q'))) return; paper = {cash: PAPER_START, start: PAPER_START, pos: {}, hist: [], at: Date.now()}; paperSave(); render() };
    fm.f.appendChild(rst);
    fm.i.value = takePrefill('PAPR');
    box.appendChild(fm.f);
    if (rows.length) {
      var tb = table(cols(TX('pp_cols')));
      rows.forEach(function(r){
        var tr = el('tr', 'row'); tr.dataset.s = r.s;
        tr.appendChild(td(r.s, 'l tkc')); tr.appendChild(td(fmt(r.q, r.q % 1 ? 4 : 0), 'num')); tr.appendChild(td(price(r.c), 'num'));
        var p = td(price(r.px), 'num'); p.dataset.k = 'p'; tr.appendChild(p);
        var c = chg(r.ch); c.dataset.k = 'c'; tr.appendChild(c);
        tr.appendChild(td(money(r.val), 'num')); tr.appendChild(td(r.pl == null ? '—' : (r.pl >= 0 ? '+' : '') + money(r.pl), 'num ' + cls(r.pl)));
        tr.appendChild(chg(r.px != null && r.c ? (r.px / r.c - 1) * 100 : null, 1));
        tr.onclick = function(){ openSym(r.s) };
        tb.body.appendChild(tr);
      });
      box.appendChild(tb.t);
    }
    if (paper.hist.length) {
      box.appendChild(el('div', 'sec', TX('pp_hist')));
      var th = table(cols(TX('pp_hcols')));
      paper.hist.slice(-30).reverse().forEach(function(h){
        var tr = el('tr');
        tr.appendChild(td(new Date(h.t).toLocaleString(I.date, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: T.MSK}), 'l'));
        tr.appendChild(td(TX(h.q > 0 ? 'buy' : 'sell'), 'l ' + (h.q > 0 ? 'up' : 'down'))); tr.appendChild(td(h.s, 'l tkc'));
        tr.appendChild(td(fmt(Math.abs(h.q), Math.abs(h.q) % 1 ? 4 : 0), 'num')); tr.appendChild(td(price(h.px), 'num')); tr.appendChild(td(money(Math.abs(h.q) * h.px), 'num'));
        th.body.appendChild(tr);
      });
      box.appendChild(th.t);
    }
  }
  function paperTrade(sym, amount, sign){
    sym = upSym(sym); var a = String(amount || '').trim().replace(',', '.');
    if (!sym || !a) { st.msg = TX('pp_need'); return render() }
    if (!T.api()) { st.msg = TX('srv_not_set_e'); return render() }
    api('/api/quote?s=' + encodeURIComponent(sym)).then(function(d){
      var qs = d.quotes || {}, key = Object.keys(qs)[0], x = key ? qs[key] : null;
      if (!x || !(x.px > 0)) throw new Error(TX('pp_noquote', sym));
      if (x.cur !== '$') throw new Error(TX('pp_usd_only'));
      st.quotes[key] = x;
      var usd = /^\$/.test(a) || /\$$/.test(a), n = parseFloat(a.replace(/\$/g, ''));
      if (!(n > 0)) throw new Error(TX('pp_need'));
      var qty = usd ? n / x.px : n, cost = qty * x.px, have = paper.pos[key];
      if (sign > 0) {
        if (cost > paper.cash + 1e-6) throw new Error(TX('pp_nocash', money(paper.cash)));
        var nq = (have ? have.q : 0) + qty;
        paper.pos[key] = {q: nq, c: have ? (have.q * have.c + cost) / nq : x.px};
        paper.cash -= cost;
      } else {
        if (!have || qty > have.q + 1e-9) throw new Error(TX('pp_noshares', have ? fmt(have.q, 4) : '0'));
        have.q -= qty; paper.cash += cost;
        if (have.q < 1e-9) delete paper.pos[key];
      }
      paper.hist.push({t: Date.now(), s: key, q: sign * qty, px: x.px});
      if (paper.hist.length > 500) paper.hist = paper.hist.slice(-500);
      paperSave(); st.msg = ''; st.noDraft = true; render();
    }).catch(function(e){ st.msg = e.message || String(e); render() });
  }
  return {open: open, addWatch: addWatch, render: render, sync: sync, state: st, paper: function(){ return paper }};
})();
RENDER['p-my'] = function(){ My.render() };

/* ======================= ECO: the "Earnings" tab ======================= */
var ecoTab = 'macro';
tabs($('eco-tabs'), 't', function(t){ ecoTab = t; renderEarn() });
function renderEarn(){
  var e = $('earn'), m = $('eco'), nx = $('eco-next');
  e.style.display = ecoTab === 'earn' ? '' : 'none'; m.style.display = ecoTab === 'earn' ? 'none' : ''; nx.style.display = ecoTab === 'earn' ? 'none' : '';
  if (ecoTab !== 'earn') return;
  page('stocks.json', 300).then(function(d){
    clear(e);
    var today = new Date().toISOString().slice(0, 10);
    var rows = (d.earnings || []).filter(function(x){ return x.d >= new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10) });
    if (!rows.length) { e.appendChild(el('div', 'empty', TX('earn_none'))); return }
    var tb = table(cols(TX('earn_cols'), [1]));
    var last = '';
    rows.forEach(function(x){
      if (x.d !== last) { var r = el('tr'), c = el('td', 'day', T.dayLabel(x.d + 'T12:00:00Z')); c.colSpan = 5; r.appendChild(c); tb.body.appendChild(r); last = x.d }
      var tr = el('tr', 'row' + (x.d < today ? ' past' : '')); tr.dataset.s = x.s;
      tr.appendChild(td(x.h === 'bmo' ? TX('bmo_s') : x.h === 'amc' ? TX('amc_s') : '', 'l'));
      var nm = el('td', 'l'); nm.appendChild(el('b', null, x.s + ' ')); nm.lastChild.style.color = 'var(--amber)'; nm.appendChild(document.createTextNode(x.n)); tr.appendChild(nm);
      tr.appendChild(td(x.eps_e != null ? '$' + num(x.eps_e, 2) : '—', 'num'));
      var beat = x.eps_a != null && x.eps_e != null ? (x.eps_a >= x.eps_e ? 'up' : 'down') : '';
      tr.appendChild(td(x.eps_a != null ? '$' + num(x.eps_a, 2) : '—', 'num ' + beat));
      tr.appendChild(td(money(x.rev_e), 'num'));
      tb.body.appendChild(tr);
    });
    tb.t.onclick = function(ev){ var tr = ev.target.closest('tr.row'); if (tr) openDes(tr.dataset.s, 'ERN') };
    e.appendChild(tb.t);
  }).catch(function(){ clear(e).appendChild(el('div', 'empty', TX('earn_wait'))) });
}

/* ======================= live news feed ======================= */
var live = null;
function mergeLive(d){
  if (!live || !live.news || !d) return d;
  if ((live.updated || '') <= (d.updated || '')) return d;
  var seen = {}, out = [];
  live.news.concat(d.news || []).forEach(function(n){ var k = (n.link || '') + '|' + n.title; if (seen[k]) return; seen[k] = 1; out.push(n) });
  out.sort(function(a, b){ return a.ts < b.ts ? 1 : -1 });
  var m = d.market;
  if (live.market && live.market.length) m = live.market;
  return Object.assign({}, d, {news: out.slice(0, 200), updated: live.updated, market: m, live: true});
}
window.onData = function(d){ return mergeLive(d) };
function pollLive(){
  if (!T.api() || document.hidden) return;
  var d0 = T.data(), since = (live && live.updated) || (d0 && d0.updated) || '', floor = Date.now() - 20 * 60e3;
  if (!(Date.parse(since) > floor)) since = new Date(floor).toISOString();
  T.wjson('/api/live?since=' + encodeURIComponent(since), {timeout: 8000, hedge: 3000}).then(function(l){
    if (!l || !l.ok || !l.news) return;
    var fresh = !live || l.updated !== live.updated;
    if (l.part && live && live.news) {
      var seen = {}, all = [];
      l.news.concat(live.news).forEach(function(n){ var k = (n.link || '') + '|' + n.title; if (!seen[k]) { seen[k] = 1; all.push(n) } });
      l = Object.assign({}, l, {news: all.slice(0, 80)});
    }
    live = l;
    var d = T.data();
    if (fresh && d && (l.updated || '') > (d.updated || '')) {
      T.setData(mergeLive(d)); T.renderNews();
      $('news-upd').textContent = TX('updated_at', T.hm(l.updated)) + ' · LIVE';
    }
  }).catch(function(){});
}
setInterval(pollLive, 60000);

/* ======================= commands ======================= */
var C = T.CMDS;
function desCmd(tab){ return function(arg){ openDes(arg, tab) } }
['DES', 'FA', 'ERN', 'EE', 'ANR', 'CN', 'HDS', 'DVD', 'RV', 'CF'].forEach(function(k){ C[k] = desCmd(k); T.SUFFIX[k] = 1 });
C.OMON = function(arg){ if (arg && String(arg).trim()) openDes(arg, 'OMON'); else openAna('OPT') }; T.SUFFIX.OMON = 1; C.OPT = C.OMON; C['ОПЦИОНЫ'] = C.OMON;
C.MGMT = function(arg){ des.scrollTo = 'mgmt'; openDes(arg, 'DES') }; T.SUFFIX.MGMT = 1;
C.SI = function(arg){ des.scrollTo = 'si'; openDes(arg, 'HDS') }; T.SUFFIX.SI = 1;
C['ПРОГНОЗЫ'] = desCmd('EE'); C['ДИВИДЕНДЫ'] = desCmd('DVD'); C['КОНКУРЕНТЫ'] = desCmd('RV');
C.ECST = function(arg){ openAna('ECST', arg) }; C.ECFC = C.ECST; C.MACRO = C.ECST; C['МАКРО'] = C.ECST; C['ЭКОНОМИКИ'] = C.ECST;
C.FXC = function(){ openAna('FXC') }; C.CROSS = C.FXC; C['КРОССЫ'] = C.FXC;
C.CORR = function(arg){ openAna('CORR', arg) }; C['КОРРЕЛЯЦИИ'] = C.CORR;
C.IPO = function(){ openAna('IPO') };
C['КОМПАНИЯ'] = desCmd('DES'); C['ОТЧЁТНОСТЬ'] = C['ОТЧЕТНОСТЬ'] = desCmd('FA'); C['АНАЛИТИКИ'] = desCmd('ANR');
C.HP = function(arg){ var p = String(arg || '').trim().split(/\s+/), r = p.length > 1 && /^(1D|5D|1M|3M|6M|YTD|1Y|2Y|5Y)$/i.test(p[p.length - 1]) ? p.pop().toLowerCase() : null; openHP(p.join(' ') || hp.sym, r) };
T.SUFFIX.HP = 1; T.SUFFIX.GP = 1;
C['ИСТОРИЯ'] = C.HP;
C.COMP = function(arg){ var p = String(arg || '').trim().split(/[\s,]+/).filter(Boolean), r = p.length && /^(1D|5D|1M|3M|6M|YTD|1Y|2Y|5Y)$/i.test(p[p.length - 1]) ? p.pop().toLowerCase() : null; openComp(p, r) };
C.COMPARE = C.COMP; C['СРАВНИ'] = C['СРАВНЕНИЕ'] = C.COMP;
C.EQS = function(arg){ openEqs(arg ? arg : null) }; C.SCREENER = C.EQS; C['СКРИНЕР'] = C.EQS;
C.IMAP = function(arg){ var a = String(arg || '').trim().toUpperCase(); openImap(/^(RU|RUS|MOEX|РФ|РОССИЯ|МОСБИРЖА)$/.test(a) ? 'RU' : a === 'US' ? 'US' : null) }; C.HEAT = C.IMAP;
C['ТЕПЛОКАРТА'] = C['КАРТАРЫНКА'] = C.IMAP;
C.GC = function(){ openGc('GC') }; C.CURVE = C.GC; C.YCRV = C.GC; C['КРИВЫЕ'] = C.GC; C['ОБЛИГАЦИИ'] = C.GC; C['GOVT'] = C.GC;
C.CB = function(){ openGc('CB') }; C.CBR = C.CB; C['СТАВКИ'] = C.CB;
C.WIRP = function(){ openGc('WIRP') }; C.FEDWATCH = C.WIRP;
C.W = function(arg){ if (arg) My.addWatch(String(arg).split(/[\s,]+/)); My.open('W') };
C.WATCH = C.W; C['СПИСОК'] = C.W;
C.PORT = function(arg){ My.open('PORT', arg || '') }; C['ПОРТФЕЛЬ'] = C.PORT;
C.ALRT = function(arg){ My.open('ALRT', arg || '') }; C.ALERT = C.ALRT; C['АЛЕРТ'] = C['АЛЕРТЫ'] = C.ALRT;
C.PAPR = function(arg){ My.open('PAPR', arg || '') }; C.PAPER = C.PAPR; C.DEMO = C.PAPR; C['ДЕМО'] = C['ДЕМОСЧЁТ'] = C['ДЕМОСЧЕТ'] = C.PAPR;
C.LAYOUT = function(arg){ var m = String(arg || '').trim(); if (m === '5') m = '1'; Layout.setMode(LAYOUTS[m] ? m : (Layout.mode() === '1' ? '4' : '1')) };
C.LP = C.LAYOUT; C['РАСКЛАДКА'] = C.LAYOUT;
C.EVTS = function(){ T.show('p-eco'); ecoTab = 'earn'; setTab($('eco-tabs'), 't', 'earn'); renderEarn() };
C.ERNS = C.EVTS; C['ОТЧЁТЫ'] = C['ОТЧЕТЫ'] = C.EVTS;
C.ECO = function(){ T.show('p-eco'); ecoTab = 'macro'; setTab($('eco-tabs'), 't', 'macro'); renderEarn() };
C.CAL = C.ECO; C['КАЛЕНДАРЬ'] = C.ECO;

window.onSymbol = function(s){ if (isStock(s) && visible('p-des') && T.api()) { des.tab = des.tab || 'DES'; des.sym = upSym(s); des.data = null; loadDes() } };

window.onPanelShow = function(pid){ renderPanel(pid) };

/* ======================= for map.js, mon.js, tech.js ======================= */
window.FN = {
  clear: clear, txt: txt, money: money, dg: dg, price: price, dmy: dmy, dmShort: dmShort, num: num, upSym: upSym, isStock: isStock,
  noApi: noApi, errBox: errBox, loading: loading, api: api, page: page, peek: peek, perf: perf, within: within, stamp: stamp, table: table, td: td, cols: cols, chg: chg, sma: sma, rsi: rsi,
  downloadText: downloadText, tabs: tabs, setTab: setTab, visible: visible, COLORS: COLORS, RENDER: RENDER, Layout: Layout,
  history: history, heat: heat, h4: h4, kv: kv, openDes: openDes, openHP: openHP, openGc: openGc, des: des, DES_TABS: DES_TABS,
  MOEX_TABS: MOEX_TABS, GC_TABS: GC_TABS, gc: gc, svgBars: svgBars, drawLines: drawLines, redrawCanvases: redrawCanvases,
  canvases: function(){ return canvases }, MON: MON, locName: locName
};

/* ======================= start ======================= */
Layout._mob = T.isMobile();
Layout.apply();
renderEarn();
var domReady = new Promise(function(done){ if (document.readyState !== 'loading') done(); else document.addEventListener('DOMContentLoaded', done) });
Promise.all([T.loadConfig(), domReady]).then(function(){
  pollLive();
  setTimeout(function(){ if (!document.hidden) page(PERF_FILE, 60).catch(function(){}); Keep.sweep() }, 2500);
  try {
    var start = new URLSearchParams(location.search).get('cmd');
    if (start) T.runCommand(start);
  } catch(e){}
  My.sync().then(function(){ if (visible('p-my')) My.render() });
});
})();
