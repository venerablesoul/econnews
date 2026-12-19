(function(){
'use strict';
var T = window.TERM, F = window.FN, P = window.PLUS;
if (!T || !F || !P || !P.h) return;
var H = P.h, $ = T.$, el = T.el, TX = T.TX, I = T.I, fmt = T.fmt, pct = T.pct, cls = T.cls;
var clear = F.clear, table = F.table, td = F.td, num = F.num, price = F.price, money = F.money;
var C = T.CMDS, LX = H.LX;
var stat = H.stat, chips = H.chips, cv = H.cv, wait = H.wait, sortTable = H.sortTable, sortBy = H.sortBy, xyChart = H.xyChart, saved = H.saved, keep = H.keep;
var DAY = 86400;

/* ======================= common ======================= */
function nm(a){ return a ? a[LX] || a[0] : '' }
function upd(sub, d, extra){ $(sub).textContent = [d && d.updated ? TX('updated_at', (F.stamp || T.hm)(d.updated)) : '', extra || ''].filter(Boolean).join(' · ') }
function bp(a, b){ return a == null || b == null ? null : Math.round((a - b) * 100) }
function bpTd(v){ return td(v == null ? '—' : (v > 0 ? '+' : '') + v, 'num ' + cls(v)) }
function rate(v, d){ return v == null || !isFinite(v) ? '—' : num(v, d == null ? 2 : d) + '%' }
function signed(v, d){ return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + num(v, d == null ? 2 : d) }
function dayT(d0, n){ return Date.parse(d0 + 'T00:00:00Z') / 1000 + n * DAY }
function monT(ym){ return Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 15) / 1000 }
function addMonths(ym, k){ var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + k; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + (m < 9 ? '0' : '') + (m + 1) }
function legend(box, items){ var lg = el('div', 'legend'); items.forEach(function(x){ var s = el('span'), i = el('i'); i.style.background = x[0]; s.appendChild(i); s.appendChild(document.createTextNode(x[1])); lg.appendChild(s) }); box.appendChild(lg); return lg }
function block(box, title){ var b = el('div', 'blk'); if (title) b.appendChild(el('h4', null, title)); box.appendChild(b); return b }
function cap(n, text){ var s = el('small', null, ' ' + text); s.style.color = 'var(--faint)'; n.appendChild(s); return n }
function pages(list){ return Promise.all(list.map(function(x){ return F.page(x[0], x[1]).catch(function(e){ if (x[2]) throw e; return null }) })) }
var REG = (function(){ try { return new Intl.DisplayNames([I.lang], {type: 'region'}) } catch(e){ return null } })();
function cname(c2, fb){ try { var n = REG && c2 && REG.of(c2); if (n && n !== c2) return n.charAt(0).toLocaleUpperCase() + n.slice(1) } catch(e){} return fb || c2 || '' }
var ISO2 = {AUS: 'AU', AUT: 'AT', BEL: 'BE', BGR: 'BG', BRA: 'BR', CAN: 'CA', CHE: 'CH', CHL: 'CL', CHN: 'CN', COL: 'CO', CRI: 'CR', CZE: 'CZ', DEU: 'DE',
  DNK: 'DK', ESP: 'ES', EST: 'EE', FIN: 'FI', FRA: 'FR', GBR: 'GB', GRC: 'GR', HRV: 'HR', HUN: 'HU', IDN: 'ID', IND: 'IN', IRL: 'IE', ISL: 'IS', ISR: 'IL',
  ITA: 'IT', JPN: 'JP', KOR: 'KR', LTU: 'LT', LUX: 'LU', LVA: 'LV', MEX: 'MX', NLD: 'NL', NOR: 'NO', NZL: 'NZ', POL: 'PL', PRT: 'PT', ROU: 'RO', RUS: 'RU',
  SVK: 'SK', SVN: 'SI', SWE: 'SE', TUR: 'TR', USA: 'US', ZAF: 'ZA', ARG: 'AR', SAU: 'SA', HKG: 'HK'};
var GROUP = {G20: ['G20', 'G20', '二十国集团', 'مجموعة العشرين'], G7: ['G7', 'G7', '七国集团', 'مجموعة السبع'],
  A5M: ['Major five Asia', 'Пять крупных экономик Азии', '亚洲五大经济体', 'أكبر خمسة اقتصادات آسيوية'],
  G4E: ['Major four Europe', 'Четыре крупнейшие экономики Европы', '欧洲四大经济体', 'أكبر أربعة اقتصادات أوروبية'],
  NAFTA: ['North America (NAFTA)', 'Северная Америка (НАФТА)', '北美（NAFTA）', 'أمريكا الشمالية (نافتا)'],
  OECDXEA: ['OECD excl. euro area', 'ОЭСР без еврозоны', '经合组织（不含欧元区）', 'منظمة التعاون الاقتصادي والتنمية باستثناء منطقة اليورو'],
  OECD: ['OECD', 'ОЭСР', '经合组织', 'منظمة التعاون الاقتصادي والتنمية'], EA20: ['Euro area', 'Еврозона', '欧元区', 'منطقة اليورو'],
  EA19: ['Euro area', 'Еврозона', '欧元区', 'منطقة اليورو'], EU: ['European Union', 'Евросоюз', '欧盟', 'الاتحاد الأوروبي'],
  EU27_2020: ['European Union', 'Евросоюз', '欧盟', 'الاتحاد الأوروبي']};
function flag(c2){ try { return String.fromCodePoint.apply(null, c2.split('').map(function(c){ return 127397 + c.charCodeAt(0) })) } catch(e){ return '' } }
function areaName(c, en){ return GROUP[c] ? nm(GROUP[c]) : cname(ISO2[c], en) }

/* ======================= FWCV · forward rates ======================= */
var PAR = {US: 1, JP: 1, CA: 1, AU: 1};
function lin(xs, ys, x){
  var n = xs.length;
  if (!n || x < xs[0] - 1e-9 || x > xs[n - 1] + 1e-9) return null;
  for (var i = 1; i < n; i++) if (x <= xs[i] + 1e-9) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[0];
}
function termStructure(code, c){
  var xs = [], ys = [];
  (c && c.x || []).forEach(function(x, i){ var y = c.y[i]; if (y != null && isFinite(y) && +x > 0) { xs.push(+x); ys.push(y / 100) } });
  if (xs.length < 2) return null;
  var lo = xs[0], hi = xs[xs.length - 1], m = PAR[code] ? 2 : 1, df;
  if (!PAR[code]) df = function(t){ var z = lin(xs, ys, t); return z == null ? null : Math.pow(1 + z, -t) };
  else {
    var grid = [1], sum = 0, n = Math.round(hi * 2);
    for (var k = 1; k <= n; k++) {
      var cp = k / 2 < lo ? ys[0] : lin(xs, ys, k / 2), d = (1 - cp / 2 * sum) / (1 + cp / 2);
      grid.push(d); sum += d;
    }
    df = function(t){
      if (t < lo - 1e-9 || t > hi + 1e-9) return null;
      if (t < 0.5) { var y = lin(xs, ys, t); return y == null ? null : Math.pow(1 + y / 2, -2 * t) }
      var k = Math.floor(t * 2 + 1e-9), f = t * 2 - k;
      if (k >= grid.length - 1) return grid[grid.length - 1];
      return Math.exp(Math.log(grid[k]) * (1 - f) + Math.log(grid[k + 1]) * f);
    };
  }
  var zero = function(t){ var d = df(t); return d == null || !(t > 0) ? null : m * (Math.pow(1 / d, 1 / (m * t)) - 1) * 100 };
  var fwd = function(a, b){ if (!a) return zero(b); var da = df(a), db = df(b); return da == null || db == null || !(b > a) ? null : m * (Math.pow(da / db, 1 / (m * (b - a))) - 1) * 100 };
  return {lo: lo, hi: hi, m: m, df: df, zero: zero, fwd: fwd};
}
var FW_STARTS = [0, 1, 2, 3, 5, 10], FW_TENORS = [1, 2, 3, 5, 10], FW_LINES = [[0, '#e0b23c'], [1, '#6ea8ff'], [2, '#2fbf71'], [5, '#a78bfa']];
var FW_ORDER = ['US', 'DE', 'UK', 'JP', 'RU', 'CA', 'AU'];
var fwcv = saved('w_fwcv', {c: 'US'});
function curveName(c){ return I.lang === 'en' ? c.name : c['name_' + I.lang] || c.name }
function tenorLabel(v){ return v < 1 ? Math.max(1, Math.round(v * 12)) + TX('w_m') : num(v, v < 2 ? 1 : 0) + TX('w_y') }
function grid(lo, hi){
  var out = [], t = lo;
  while (t <= hi + 1e-9) { out.push(+t.toFixed(4)); t += t < 5 - 1e-9 ? 0.25 : t < 10 - 1e-9 ? 0.5 : 1 }
  if (out[out.length - 1] < hi - 1e-9) out.push(hi);
  return out;
}
function drawFwcv(box, st, seq){
  wait(box);
  F.page('rates.json', 600).then(function(d){
    if (st.seq !== seq) return;
    clear(box);
    var curves = d.curves || {}, codes = FW_ORDER.filter(function(k){ return curves[k] });
    var a = String(st.arg || '').toUpperCase().replace(/^GB$/, 'UK').replace(/^(EUR|EZ|XM)$/, 'DE');
    if (curves[a]) fwcv.c = a;
    if (!curves[fwcv.c]) fwcv.c = codes[0];
    if (!fwcv.c) return box.appendChild(el('div', 'empty', TX('pl_data_wait')));
    chips(box, codes.map(function(k){ return [k, (curves[k].flag || '') + ' ' + k] }), fwcv.c, function(k){ fwcv.c = k; keep('w_fwcv', fwcv); st.arg = ''; drawFwcv(clear(box), st, seq) });
    var c = curves[fwcv.c], ts = termStructure(fwcv.c, c);
    $('fi-sub').textContent = curveName(c) + ' · ' + F.dmy(c.date) + ' · ' + TX(PAR[fwcv.c] ? 'w_fw_par' : 'w_fw_zero');
    if (!ts) return box.appendChild(el('div', 'empty', TX('nothing')));
    stat(box, [[TX('w_spot', '2Y'), rate(ts.zero(2))], [TX('w_spot', '10Y'), rate(ts.zero(10))], ['1Y1Y', rate(ts.fwd(1, 2))], ['5Y5Y', rate(ts.fwd(5, 10))]]);
    var sets = [];
    FW_LINES.forEach(function(x){
      var s = x[0], pts = [];
      (s ? grid(Math.max(ts.lo, 0.5), ts.hi - s).filter(function(m){ return Math.abs(m * 2 - Math.round(m * 2)) < 1e-9 }) : grid(Math.max(ts.lo, 0.25), ts.hi)).forEach(function(m){ if (s && s < ts.lo - 1e-9) return; var v = ts.fwd(s, s + m); if (v != null) pts.push([m, v]) });
      if (pts.length > 1) sets.push({name: s ? TX('w_in_years', s) : TX('w_today'), color: x[1], pts: pts, w: s ? 1.6 : 2.4, dash: s ? '5 4' : ''});
    });
    xyChart(box, sets, {h: 230, xf: tenorLabel, yf: function(v){ return num(v, 2) + '%' }});
    var b1 = block(box, TX('w_fw_matrix'));
    var tb = table([{t: TX('w_fw_start'), l: true}].concat(FW_TENORS.map(function(m){ return {t: m + 'Y'} })));
    FW_STARTS.forEach(function(s){
      var tr = el('tr'); tr.appendChild(td(s ? TX('w_in_years', s) : TX('w_spot_now'), 'l'));
      FW_TENORS.forEach(function(m){ var v = ts.fwd(s, s + m), z = ts.zero(m); var cell = td(rate(v), 'num'); if (s && v != null && z != null) { cell.className = 'num ' + cls(v - z); cell.title = signed((v - z) * 100, 0) + ' ' + TX('w_bp') } tr.appendChild(cell) });
      tb.body.appendChild(tr);
    });
    b1.appendChild(tb.t);
    var b2 = block(box, TX('w_fw_all'));
    var tb2 = table([{t: TX('w_market'), l: true}, {t: '2Y'}, {t: '10Y'}, {t: '1Y1Y'}, {t: '2Y1Y'}, {t: '5Y5Y'}, {t: '10Y10Y'}, {t: TX('w_date')}]);
    codes.forEach(function(k){
      var x = termStructure(k, curves[k]); if (!x) return;
      var tr = el('tr', 'row' + (k === fwcv.c ? ' me' : '')); tr.style.cursor = 'pointer';
      tr.appendChild(td((curves[k].flag ? curves[k].flag + '\u00a0' : '') + curveName(curves[k]), 'l'));
      [x.zero(2), x.zero(10), x.fwd(1, 2), x.fwd(2, 3), x.fwd(5, 10), x.fwd(10, 20)].forEach(function(v){ tr.appendChild(td(rate(v), 'num')) });
      tr.appendChild(td(F.dmy(curves[k].date), 'num'));
      tr.onclick = function(){ fwcv.c = k; keep('w_fwcv', fwcv); drawFwcv(clear(box), st, seq) };
      tb2.body.appendChild(tr);
    });
    b2.appendChild(tb2.t);
  }).catch(function(e){ if (st.seq === seq) F.errBox(box, e) });
}

/* ======================= WBI · inflation-linked ======================= */
var WBI_ETF = [['TIP', 'iShares TIPS Bond'], ['SCHP', 'Schwab U.S. TIPS'], ['STIP', 'iShares 0-5 Year TIPS'], ['VTIP', 'Vanguard Short-Term TIPS'],
  ['LTPZ', 'PIMCO 15+ Year U.S. TIPS'], ['WIP', 'SPDR International Inflation-Protected'], ['INXG.L', 'iShares £ Index-Linked Gilts'],
  ['IBCI.AS', 'iShares € Inflation Linked Govt Bond'], ['XGIU.DE', 'Xtrackers Global Inflation-Linked'], ['SGIL.L', 'iShares Global Inflation Linked Govt Bond']];
function linkerTable(box, blk, tenors, now, w, m, cols, keys){
  var tb = table([{t: TX('w_tenor'), l: true}].concat(cols.map(function(t){ return {t: t} })));
  tenors.forEach(function(l){
    var tr = el('tr'); tr.appendChild(td(l, 'l'));
    keys.forEach(function(k){
      var key = k[0] + l, v = now[key];
      if (k[1] === 'v') tr.appendChild(td(rate(v), 'num'));
      else if (k[1] === 'w') tr.appendChild(bpTd(w ? bp(v, w[key]) : null));
      else tr.appendChild(bpTd(m ? bp(v, m[key]) : null));
    });
    tb.body.appendChild(tr);
  });
  blk.appendChild(tb.t);
}
function drawWbi(box, st, seq){
  wait(box);
  Promise.all([F.page('wbi.json', 900), F.page('rates.json', 600).catch(function(){ return null })]).then(function(a){
    if (st.seq !== seq) return;
    clear(box);
    var d = a[0], rt = a[1];
    upd('fi-sub', d, d.source);
    if (d.us) {
      var u = d.us, b = block(box, TX('w_wbi_us', F.dmy(u.date)));
      stat(b, [[TX('w_real', '10Y'), rate(u.now.r10Y)], [TX('w_be', '10Y'), rate(u.now.b10Y)], [TX('w_be', '5Y'), rate(u.now.b5Y)]]);
      linkerTable(box, b, u.tenors, u.now, u.w, u.m, TX('w_wbi_us_cols'), [['r', 'v'], ['r', 'w'], ['n', 'v'], ['b', 'v'], ['b', 'w'], ['b', 'm']]);
      var h = u.hist;
      if (h && h.t && h.t.length > 5) {
        var ser = [['r10Y', TX('w_real', '10Y'), '#6ea8ff'], ['b10Y', TX('w_be', '10Y'), '#e0b23c']].map(function(x){ return {name: x[1], color: x[2], t: h.t.map(function(n){ return dayT(h.d0, n) }), v: h[x[0]]} });
        F.drawLines(cv(b, 190), ser, {legend: true});
      }
    }
    if (d.uk) {
      var k = d.uk, b2 = block(box, TX('w_wbi_uk', F.dmy(k.date)));
      linkerTable(box, b2, k.tenors, k.now, k.w, k.m, TX('w_wbi_uk_cols'), [['r', 'v'], ['r', 'w'], ['b', 'v'], ['b', 'w'], ['b', 'm']]);
    }
    if (d.ru && d.ru.length) {
      var b3 = block(box, TX('w_wbi_ru')), ru = rt && rt.curves && rt.curves.RU, today = Date.now() / 1000;
      var tb = table(TX('w_wbi_ru_cols').map(function(t, i){ return {t: t, l: i === 0} }));
      d.ru.forEach(function(r){
        var yrs = (Date.parse(r.mat + 'T00:00:00Z') / 1000 - today) / (365.25 * DAY), nom = ru ? lin(ru.x.map(Number), ru.y, Math.max(ru.x[0], yrs)) : null;
        var tr = el('tr'); tr.appendChild(cap(td(I.ru ? r.n : String(r.n || '').replace(/^ОФЗ/, 'OFZ'), 'l'), r.s));
        tr.appendChild(td(F.dmy(r.mat), 'num')); tr.appendChild(td(r.px != null ? num(r.px, 3) + '%' : '—', 'num'));
        tr.appendChild(td(rate(r.y), 'num')); tr.appendChild(td(rate(nom), 'num')); tr.appendChild(td(nom != null ? rate(nom - r.y) : '—', 'num'));
        tb.body.appendChild(tr);
      });
      b3.appendChild(tb.t);
    }
    var b4 = block(box, TX('w_wbi_etf')), out = wait(el('div')); b4.appendChild(out);
    H.perf(WBI_ETF.map(function(x){ return x[0] })).then(function(p){
      if (st.seq !== seq || !document.body.contains(out)) return;
      clear(out);
      var by = {}; (p.rows || []).forEach(function(r){ by[r.s] = r });
      var tb = table(H.perfHead(TX('w_fund')));
      WBI_ETF.forEach(function(x){
        var r = by[x[0]], tr = el('tr', 'row'); tr.style.cursor = 'pointer';
        tr.appendChild(cap(td(x[1], 'l'), x[0])); tr.appendChild(td(r && r.px != null ? price(r.px) : '—', 'num')); H.perfRow(tr, r);
        tr.onclick = function(){ F.openHP(x[0]) };
        tb.body.appendChild(tr);
      });
      out.appendChild(tb.t);
    }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= DDIS · US Treasury debt ======================= */
var DD_KINDS = ['bills', 'notes', 'bonds', 'tips', 'frn'], DD_COL = ['#6ea8ff', '#2fbf71', '#e0b23c', '#a78bfa', '#56c1d6'];
function ddMoney(v){ return money(v * 1e6) }
function stackBars(rows, keys, colors, h, yfmt){ return F.svgBars(rows, keys, colors, h, {stack: true, labels: false, yfmt: yfmt}) }
function drawDdis(box, st, seq){
  wait(box);
  F.page('ddis.json', 3600).then(function(d){
    if (st.seq !== seq) return;
    clear(box);
    $('fi-sub').textContent = TX('w_dd_asof', F.dmy(d.date)) + ' · ' + d.source;
    var total = (d.official || {}).all || d.total;
    stat(box, [[TX('w_dd_total'), ddMoney(total)], [TX('w_dd_wam'), TX('w_years_n', num(d.wam, 1))], [TX('w_dd_wam_nb'), TX('w_years_n', num(d.wam_nb, 1))],
      [TX('w_dd_y1'), num(d.y1, 1) + '%'], [TX('w_dd_cpn'), rate(d.cpn)]]);
    var names = TX('w_dd_kinds'), b1 = block(box, TX('w_dd_by_year'));
    legend(b1, DD_KINDS.map(function(k, i){ return [DD_COL[i], names[i]] }));
    var y0 = +d.date.slice(0, 4);
    b1.appendChild(stackBars((d.years || []).filter(function(y){ return y.y <= y0 + 30 }).map(function(y){
      return {label: "'" + String(y.y).slice(2), values: DD_KINDS.map(function(k){ return y[k] || 0 }), fmt: function(v, i){ return y.y + ' · ' + names[i] + ' ' + ddMoney(v) }};
    }), DD_KINDS, DD_COL, 200, ddMoney));
    var b2 = block(box, TX('w_dd_next12'));
    b2.appendChild(stackBars((d.months || []).map(function(x){
      return {label: F.dmShort(x.m + '-01').replace(/\s.*$/, ''), values: DD_KINDS.map(function(k){ return x[k] || 0 }), fmt: function(v, i){ return F.dmShort(x.m + '-01') + ' · ' + names[i] + ' ' + ddMoney(v) }};
    }), DD_KINDS, DD_COL, 170, ddMoney));
    var b3 = block(box, TX('w_dd_buckets')), tb = table([{t: TX('w_dd_bucket'), l: true}, {t: TX('w_dd_amount')}, {t: '%'}].concat(names.map(function(n){ return {t: n} })));
    (d.buckets || []).forEach(function(x){
      var tr = el('tr'); tr.appendChild(td(TX('w_dd_b_' + x.b.replace(/[<+]/g, function(c){ return c === '<' ? 'lt' : 'p' }).replace('-', '_')), 'l'));
      tr.appendChild(td(ddMoney(x.v), 'num')); tr.appendChild(td(num(x.v / d.total * 100, 1) + '%', 'num'));
      DD_KINDS.forEach(function(k){ tr.appendChild(td(x[k] ? ddMoney(x[k]) : '—', 'num')) });
      tb.body.appendChild(tr);
    });
    var tr = el('tr', 'me'); tr.appendChild(td(TX('w_total'), 'l')); tr.appendChild(td(ddMoney(d.total), 'num')); tr.appendChild(td('100%', 'num'));
    DD_KINDS.forEach(function(k){ tr.appendChild(td(ddMoney((d.by || {})[k] || 0), 'num')) });
    tb.body.appendChild(tr);
    b3.appendChild(tb.t);
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= FRD · FX forwards ======================= */
var FRD_CUR = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CNY', 'RUB', 'CAD', 'AUD', 'INR', 'BRL', 'TRY', 'KRW', 'MXN', 'ZAR'];
var CB_OF = {USD: 'US', EUR: 'XM', GBP: 'GB', JPY: 'JP', CHF: 'CH', CNY: 'CN', RUB: 'RU', CAD: 'CA', AUD: 'AU', INR: 'IN', BRL: 'BR', TRY: 'TR', KRW: 'KR', MXN: 'MX', ZAR: 'ZA'};
var CURVE_OF = {USD: 'US', EUR: 'DE', GBP: 'UK', JPY: 'JP', RUB: 'RU', CAD: 'CA', AUD: 'AU'};
var ON_OF = {USD: 'SOFR', EUR: 'ESTR', GBP: 'SONIA', RUB: 'RUONIA'};
var BASE_FIRST = ['EUR', 'GBP', 'AUD'];
var FRD_TENORS = [['1W', 7 / 365], ['1M', 1 / 12], ['2M', 2 / 12], ['3M', 0.25], ['6M', 0.5], ['9M', 0.75], ['1Y', 1], ['2Y', 2], ['3Y', 3], ['5Y', 5]];
var FRD_PAIRS = [['EUR', 'USD'], ['GBP', 'USD'], ['USD', 'JPY'], ['USD', 'CHF'], ['USD', 'CNY'], ['USD', 'RUB'], ['EUR', 'RUB'], ['CNY', 'RUB'], ['AUD', 'USD'], ['USD', 'CAD']];
function rateCurve(cur, rates){
  var mm = (rates.mm || []).filter(function(x){ return x.k === ON_OF[cur] && x.v != null })[0];
  var cb = (rates.cb || []).filter(function(x){ return x.c === CB_OF[cur] && x.rate != null })[0];
  var r0 = mm ? mm.v : cb ? cb.rate : null;
  if (r0 == null) return null;
  var pts = [[0, r0]], c = (rates.curves || {})[CURVE_OF[cur]];
  if (c) c.x.forEach(function(x, i){ if (c.y[i] != null && +x > 0) pts.push([+x, c.y[i]]) });
  return {pts: pts, on: mm ? mm.k : null, cb: cb, curve: c ? CURVE_OF[cur] : null};
}
function rateAt(rc, t){
  var p = rc.pts;
  if (t <= p[0][0]) return p[0][1];
  for (var i = 1; i < p.length; i++) if (t <= p[i][0]) return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (t - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
  return p[p.length - 1][1];
}
function fxp(v){ return v == null || !isFinite(v) ? '—' : fmt(v, v < 10 ? 4 : v < 1000 ? 3 : 2) }
function fxForward(s, rb, rq, t){ return t <= 1 ? s * (1 + rq / 100 * t) / (1 + rb / 100 * t) : s * Math.pow((1 + rq / 100) / (1 + rb / 100), t) }
function pairFrom(arg){
  var w = String(arg || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean), s = w.join('');
  if (s.length === 6 && FRD_CUR.indexOf(s.slice(0, 3)) >= 0 && FRD_CUR.indexOf(s.slice(3)) >= 0) return [s.slice(0, 3), s.slice(3)];
  if (s.length === 3 && FRD_CUR.indexOf(s) >= 0 && s !== 'USD') return BASE_FIRST.indexOf(s) >= 0 ? [s, 'USD'] : ['USD', s];
  return null;
}
var frd = saved('w_frd', {b: 'EUR', q: 'USD'});
function drawFrd(box, st, seq){
  var p = pairFrom(st.arg); if (p) { frd.b = p[0]; frd.q = p[1]; keep('w_frd', frd) }
  if (frd.b === frd.q) frd.q = frd.b === 'USD' ? 'EUR' : 'USD';
  var f = el('div', 'frm');
  [['b', frd.b], ['q', frd.q]].forEach(function(x, i){
    var s = el('select'); FRD_CUR.forEach(function(c){ s.appendChild(new Option(c + ' · ' + H.curName(c), c)) }); s.value = x[1];
    s.onchange = function(){ frd[x[0]] = s.value; keep('w_frd', frd); st.arg = ''; drawFrd(clear(box), st, seq) };
    f.appendChild(s); if (!i) f.appendChild(el('span', null, ' / '));
  });
  var sw = el('button', 'chipbtn', '⇄'); sw.type = 'button'; sw.onclick = function(){ var t = frd.b; frd.b = frd.q; frd.q = t; keep('w_frd', frd); drawFrd(clear(box), st, seq) }; f.appendChild(sw);
  box.appendChild(f);
  chips(box, FRD_PAIRS.map(function(x){ return [x.join('/'), x.join('/')] }), frd.b + '/' + frd.q, function(k){ frd.b = k.slice(0, 3); frd.q = k.slice(4); keep('w_frd', frd); st.arg = ''; drawFrd(clear(box), st, seq) });
  var out = wait(el('div')); box.appendChild(out);
  Promise.all([F.page('rates.json', 600), H.fxData()]).then(function(a){
    if (st.seq !== seq || !document.body.contains(out)) return;
    clear(out);
    var rates = a[0], per = {};
    a[1].rows.forEach(function(r){ if (r.per) per[r.c] = r.per });
    $('fi-sub').textContent = TX('w_frd_how') + (a[1].updated ? ' · ' + TX('updated_at', (F.stamp || T.hm)(a[1].updated)) : '');
    var rb = rateCurve(frd.b, rates), rq = rateCurve(frd.q, rates);
    if (!per[frd.b] || !per[frd.q]) return out.appendChild(el('div', 'empty', TX('w_frd_nospot')));
    if (!rb || !rq) return out.appendChild(el('div', 'empty', TX('w_frd_norate')));
    var s = per[frd.q] / per[frd.b], pip = /JPY|KRW/.test(frd.q) ? 100 : 1e4;
    stat(out, [[TX('w_spot_rate'), fxp(s)], [TX('w_rate_of', frd.b), rate(rateAt(rb, 0))], [TX('w_rate_of', frd.q), rate(rateAt(rq, 0))]]);
    var tb = table(TX('w_frd_cols', frd.b, frd.q).map(function(t, i){ return {t: t, l: i === 0} }));
    FRD_TENORS.forEach(function(x){
      var t = x[1], b = rateAt(rb, t), q = rateAt(rq, t), fw = fxForward(s, b, q, t), pts = (fw - s) * pip;
      var tr = el('tr'); tr.appendChild(td(x[0], 'l'));
      tr.appendChild(td(rate(b), 'num')); tr.appendChild(td(rate(q), 'num')); tr.appendChild(td(fxp(fw), 'num'));
      tr.appendChild(td(signed(pts, Math.abs(pts) >= 100 ? 0 : 1), 'num ' + cls(pts))); tr.appendChild(td(signed((fw / s - 1) / t * 100, 2) + '%', 'num ' + cls(fw - s)));
      tb.body.appendChild(tr);
    });
    out.appendChild(tb.t);
    var pts = FRD_TENORS.map(function(x){ return [x[1], fxForward(s, rateAt(rb, x[1]), rateAt(rq, x[1]), x[1])] });
    xyChart(out, [{name: frd.b + '/' + frd.q, color: '#e0b23c', pts: [[0, s]].concat(pts), markers: true}], {h: 240, xf: tenorLabel, yf: fxp, xticks: FRD_TENORS.map(function(x){ return {v: x[1], label: x[0]} }), xmap: Math.sqrt, xfull: tenorLabel, focusX: 0, extremes: false});
    var b2 = block(out, TX('w_frd_rates')), tb2 = table(TX('w_frd_rate_cols').map(function(t, i){ return {t: t, l: i === 0} }));
    [[frd.b, rb], [frd.q, rq]].forEach(function(x){
      var tr = el('tr'), rc = x[1]; tr.appendChild(td(x[0], 'l'));
      tr.appendChild(td((rc.on ? rc.on.replace('ESTR', '€STR') : TX('w_policy')) + ' ' + rate(rc.pts[0][1]), 'l'));
      tr.appendChild(td(rate(rateAt(rc, 1)), 'num')); tr.appendChild(td(rate(rateAt(rc, 2)), 'num'));
      tr.appendChild(td(rc.curve ? curveName(rates.curves[rc.curve]) : TX('w_flat'), 'l'));
      tb2.body.appendChild(tr);
    });
    b2.appendChild(tb2.t);
  }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
  return f;
}

/* ======================= CCRV · commodity curves ======================= */
var CC_NAME = {CL: ['WTI crude', 'Нефть WTI', 'WTI原油', 'خام غرب تكساس'], NG: ['Natural gas (Henry Hub)', 'Газ (Henry Hub)', '天然气（亨利中心）', 'الغاز الطبيعي (هنري هب)'],
  HO: ['Heating oil (ULSD)', 'Дизельное топливо (ULSD)', '超低硫柴油（ULSD）', 'الديزل منخفض الكبريت (ULSD)'], RB: ['Gasoline (RBOB)', 'Бензин (RBOB)', '汽油（RBOB）', 'البنزين (RBOB)'],
  GC: ['Gold', 'Золото', '黄金', 'الذهب'], SI: ['Silver', 'Серебро', '白银', 'الفضة'], HG: ['Copper', 'Медь', '铜', 'النحاس'], PL: ['Platinum', 'Платина', '铂金', 'البلاتين'],
  ZC: ['Corn', 'Кукуруза', '玉米', 'الذرة'], ZW: ['Wheat', 'Пшеница', '小麦', 'القمح'], ZS: ['Soybeans', 'Соя', '大豆', 'فول الصويا'], KC: ['Coffee', 'Кофе', '咖啡', 'القهوة'],
  SB: ['Sugar', 'Сахар', '糖', 'السكر'], CC: ['Cocoa', 'Какао', '可可', 'الكاكاو'], LE: ['Live cattle', 'Живой скот', '活牛', 'الماشية الحية'], HE: ['Lean hogs', 'Свиньи', '瘦肉猪', 'الخنازير']};
var CC_ALIAS = {OIL: 'CL', WTI: 'CL', 'НЕФТЬ': 'CL', GAS: 'NG', NATGAS: 'NG', 'ГАЗ': 'NG', GOLD: 'GC', 'ЗОЛОТО': 'GC', SILVER: 'SI', 'СЕРЕБРО': 'SI', COPPER: 'HG', 'МЕДЬ': 'HG',
  WHEAT: 'ZW', 'ПШЕНИЦА': 'ZW', CORN: 'ZC', SOY: 'ZS', COFFEE: 'KC', SUGAR: 'SB', COCOA: 'CC', PLATINUM: 'PL', DIESEL: 'HO', GASOLINE: 'RB'};
var ccrv = saved('w_ccrv', {k: 'CL'});
function ccName(c){ return nm(CC_NAME[c.k]) || c.name }
function ccMonth(m){ return F.dmShort(m + '-01') }
function slope(c){ var r = c.rows; return r.length > 1 ? (r[r.length - 1].px / r[0].px - 1) * 100 : null }
function drawCcrv(box, st, seq){
  wait(box);
  F.page('ccrv.json', 600).then(function(d){
    if (st.seq !== seq) return;
    clear(box);
    var list = d.curves || [], by = {}; list.forEach(function(c){ by[c.k] = c });
    var a = String(st.arg || '').toUpperCase().trim(); a = CC_ALIAS[a] || a.replace(/\d.*$/, '').replace(/=F$/, '');
    if (by[a]) ccrv.k = a;
    if (!by[ccrv.k]) ccrv.k = list.length ? list[0].k : '';
    upd('fi-sub', d, d.source);
    if (!list.length) return box.appendChild(el('div', 'empty', TX('pl_data_wait')));
    chips(box, list.map(function(c){ return [c.k, ccName(c)] }), ccrv.k, function(k){ ccrv.k = k; keep('w_ccrv', ccrv); st.arg = ''; drawCcrv(clear(box), st, seq) });
    var c = by[ccrv.k], r = c.rows, sl = slope(c), sp = r.length > 1 ? (r[1].px / r[0].px - 1) * 100 : null;
    stat(box, [[TX('w_front', ccMonth(r[0].m)), price(r[0].px) + ' ' + c.unit], [TX('w_back', ccMonth(r[r.length - 1].m)), price(r[r.length - 1].px)],
      [TX(sl >= 0 ? 'w_contango' : 'w_backwardation'), signed(sl, 1) + '%', cls(sl)], [TX('w_cc_spread'), signed(sp, 2) + '%', cls(sp)]]);
    var x = function(row){ var y = +row.m.slice(0, 4), m = +row.m.slice(5, 7); return y * 12 + m };
    var x0 = x(r[0]), mk = function(k){ return r.filter(function(row){ return row[k] != null }).map(function(row){ return [x(row) - x0, row[k]] }) };
    xyChart(box, [{name: TX('w_today'), color: '#e0b23c', pts: mk('px'), w: 2.4}, {name: TX('w_week_ago'), color: '#6ea8ff', pts: mk('w'), w: 1.6, dash: '5 4'},
      {name: TX('w_month_ago'), color: '#8b95a7', pts: mk('mo'), w: 1.4, dash: '2 4'}],
      {h: 220, xf: function(v){ return ccMonth(addMonths(r[0].m, Math.round(v))) }, yf: function(v){ return price(v) }});
    var tb = table(TX('w_cc_cols').map(function(t, i){ return {t: t, l: i === 0} }));
    r.forEach(function(row){
      var tr = el('tr'); tr.appendChild(cap(td(ccMonth(row.m), 'l'), row.s.replace(/\.\w+$/, '')));
      tr.appendChild(td(price(row.px), 'num'));
      [row.w, row.mo].forEach(function(v){ var ch = v ? (row.px / v - 1) * 100 : null; tr.appendChild(td(ch == null ? '—' : pct(ch, 1), 'num ' + cls(ch))) });
      var vs = (row.px / r[0].px - 1) * 100; tr.appendChild(td(row === r[0] ? '—' : signed(vs, 2) + '%', 'num ' + cls(vs)));
      tb.body.appendChild(tr);
    });
    box.appendChild(tb.t);
    var b = block(box, TX('w_cc_all')), tb2 = table(TX('w_cc_all_cols').map(function(t, i){ return {t: t, l: i === 0} }));
    list.forEach(function(c){
      var rr = c.rows, s2 = slope(c), w = rr[0].w ? (rr[0].px / rr[0].w - 1) * 100 : null;
      var tr = el('tr', 'row' + (c.k === ccrv.k ? ' me' : '')); tr.style.cursor = 'pointer';
      tr.appendChild(cap(td(ccName(c), 'l'), c.unit)); tr.appendChild(td(ccMonth(rr[0].m), 'num')); tr.appendChild(td(price(rr[0].px), 'num'));
      tr.appendChild(td(w == null ? '—' : pct(w, 1), 'num ' + cls(w))); tr.appendChild(td(signed(s2, 1) + '%', 'num ' + cls(s2)));
      tr.appendChild(td(TX(s2 >= 0 ? 'w_contango' : 'w_backwardation'), 'l'));
      tr.onclick = function(){ ccrv.k = c.k; keep('w_ccrv', ccrv); drawCcrv(clear(box), st, seq) };
      tb2.body.appendChild(tr);
    });
    b.appendChild(tb2.t);
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= CBQ · country summary ======================= */
var CBQ = [['US', 'USA', 'US', 'US', 'S&P', 'USD'], ['DE', 'DEU', 'XM', 'DE', 'DAX', 'EUR'], ['GB', 'GBR', 'GB', 'UK', 'UKX', 'GBP'], ['FR', 'FRA', 'XM', null, 'CAC', 'EUR'],
  ['JP', 'JPN', 'JP', 'JP', 'NKY', 'JPY'], ['CN', 'CHN', 'CN', null, 'SHCOMP', 'CNY'], ['IN', 'IND', 'IN', null, 'SENSEX', 'INR'], ['RU', 'RUS', 'RU', 'RU', 'IMOEX', 'RUB'],
  ['BR', 'BRA', 'BR', null, null, 'BRL'], ['CA', 'CAN', 'CA', 'CA', null, 'CAD'], ['AU', 'AUS', 'AU', 'AU', null, 'AUD'], ['KR', 'KOR', 'KR', null, null, 'KRW'],
  ['MX', 'MEX', 'MX', null, null, 'MXN'], ['TR', 'TUR', 'TR', null, null, 'TRY'], ['ZA', 'ZAF', 'ZA', null, null, 'ZAR'], ['CH', 'CHE', 'CH', null, null, 'CHF'],
  ['HK', 'HKG', null, null, 'HSI', 'HKD']];
var CBQ_IND = [['NGDP_RPCH', 1], ['PCPIPCH', 1], ['LUR', 1], ['GGXCNL_NGDP', 1], ['GGXWDG_NGDP', 0], ['BCA_NGDPD', 1], ['NGDPD', 0]];
var CBQ_WORD = {UK: 'GB', USA: 'US', 'США': 'US', GERMANY: 'DE', 'ГЕРМАНИЯ': 'DE', JAPAN: 'JP', 'ЯПОНИЯ': 'JP', CHINA: 'CN', 'КИТАЙ': 'CN', RUSSIA: 'RU', 'РОССИЯ': 'RU', 'РФ': 'RU',
  INDIA: 'IN', 'ИНДИЯ': 'IN', FRANCE: 'FR', 'ФРАНЦИЯ': 'FR', BRAZIL: 'BR', 'БРАЗИЛИЯ': 'BR', TURKEY: 'TR', 'ТУРЦИЯ': 'TR', 'ВЕЛИКОБРИТАНИЯ': 'GB', 'БРИТАНИЯ': 'GB'};
var cbq = saved('w_cbq', {c: 'US'});
function cbqRow(c){ c = String(c || '').toUpperCase().trim(); c = CBQ_WORD[c] || c; return CBQ.filter(function(x){ return x[0] === c || x[1] === c })[0] }
function kvBlock(box, title, pairs){ pairs = pairs.filter(Boolean); if (!pairs.length) return; var b = block(box, title); F.kv(b, pairs) }
function drawCbq(box, st, seq){
  var hit = cbqRow(st.arg); if (hit) { cbq.c = hit[0]; keep('w_cbq', cbq) }
  var row = cbqRow(cbq.c) || CBQ[0];
  chips(box, CBQ.map(function(x){ return [x[0], flag(x[0]) + ' ' + x[0]] }), row[0], function(k){ cbq.c = k; keep('w_cbq', cbq); st.arg = ''; drawCbq(clear(box), st, seq) });
  var out = wait(el('div')); box.appendChild(out);
  var ids = [row[4]].filter(Boolean);
  Promise.all([pages([['macro.json', 3600], ['rates.json', 600], ['reserves.json', 3600], ['bigmac.json', 3600], ['oecd.json', 3600]]),
    ids.length ? H.perf(ids).catch(function(){ return null }) : null, row[5] !== 'USD' ? H.fxData().catch(function(){ return null }) : null]).then(function(a){
    if (st.seq !== seq || !document.body.contains(out)) return;
    clear(out);
    var p = a[0], mac = p[0], rt = p[1], res = p[2], bm = p[3], oe = p[4], pf = a[1], fx = a[2];
    $('wld-sub').textContent = 'IMF WEO · BIS · World Bank · OECD';
    var title = el('h3', null, flag(row[0]) + ' ' + cname(row[0], row[0])); title.style.margin = '8px 10px 2px'; out.appendChild(title);
    var m = mac && (mac.rows || []).filter(function(r){ return r.c === row[1] })[0], years = (mac && mac.years) || [], y = new Date().getUTCFullYear(), iy = years.indexOf(y);
    if (m && iy >= 0) {
      var b = block(out, TX('w_cbq_eco')), tb = table([{t: '', l: true}].concat([iy - 1, iy, iy + 1].filter(function(i){ return i >= 0 && i < years.length }).map(function(i){ return {t: String(years[i])} })));
      CBQ_IND.forEach(function(ind){
        var v = m.v && m.v[ind[0]]; if (!v) return;
        var tr = el('tr'); tr.appendChild(td(TX('w_ind_' + ind[0]), 'l'));
        [iy - 1, iy, iy + 1].forEach(function(i){ if (i < 0 || i >= years.length) return; var x = v[i]; tr.appendChild(td(x == null ? '—' : ind[0] === 'NGDPD' ? money(x * 1e9) : num(x, ind[1]) + '%', 'num')) });
        tb.body.appendChild(tr);
      });
      b.appendChild(tb.t);
      var K0 = window.CH.theme(), A = window.CH.alpha, yrs = years.map(Number), pcf = function(v){ return num(v, 1) + '%' }, short = function(k){ return TX('w_ind_' + k).replace(/,\s*%.*$/, '') };
      var mk = function(k, col){ var v = m.v && m.v[k]; return v && v.some(function(x){ return x != null }) ? {name: short(k), x: yrs, y: v, color: col, width: 2, dots: true, fmt: pcf} : null };
      var fb = iy >= 0 ? [{x0: y - 0.5, x1: yrs[yrs.length - 1] + 0.5, color: A(K0.blue, 0.06), label: TX('ch_fcst')}] : null;
      var grid = el('div', 'ch-grid'); out.appendChild(grid);
      grid.appendChild(window.CH.sized(240, {title: TX('ch_macro'), series: [mk('NGDP_RPCH', K0.up), mk('PCPIPCH', K0.warm), mk('LUR', K0.violet)], xmin: yrs[0] - 0.5, xmax: yrs[yrs.length - 1] + 0.5,
        xticks: yrs.map(function(v){ return {v: v, label: String(v)} }), xfmt: function(v){ return String(Math.round(v)) }, yfmt: pcf, xbands: fb, extremes: false, fill: false, focusX: y}));
      var bal = m.v && m.v.GGXCNL_NGDP, ca = m.v && m.v.BCA_NGDPD, debt = m.v && m.v.GGXWDG_NGDP;
      if (bal || ca || debt) grid.appendChild(window.CH.sized(240, {title: TX('ch_fiscal'), cats: yrs.map(String), series: [
        bal ? {name: short('GGXCNL_NGDP'), type: 'bar', y: bal, color: K0.blue, colorFn: function(v){ return v >= 0 ? K0.up : K0.down }, swatch: K0.down, lfmt: function(v){ return num(v, 1) }} : null,
        ca ? {name: short('BCA_NGDPD'), type: 'bar', y: ca, color: K0.cyan, lfmt: function(v){ return num(v, 1) }} : null,
        debt ? {name: short('GGXWDG_NGDP'), y: debt, color: K0.warm, axis: 'y2', width: 2, dots: true, fmt: function(v){ return num(v, 0) + '%' }} : null],
        yfmt: pcf, y2fmt: function(v){ return num(v, 0) + '%' }, xbands: iy >= 0 ? [{x0: iy - 0.5, x1: yrs.length - 0.5, color: A(K0.blue, 0.06), label: TX('ch_fcst')}] : null}));
    }
    var cb = rt && row[2] && (rt.cb || []).filter(function(x){ return x.c === row[2] })[0], cv0 = rt && row[3] && (rt.curves || {})[row[3]];
    var inf = m && m.v && m.v.PCPIPCH && iy >= 0 ? m.v.PCPIPCH[iy] : null, at = function(c, l){ var i = c.t.indexOf(l); return i < 0 ? null : {y: c.y[i], w: c.w ? c.w[i] : null} };
    var y2 = cv0 && at(cv0, '2Y'), y10 = cv0 && at(cv0, '10Y');
    kvBlock(out, TX('w_cbq_rates'), [cb && [F.locName(cb), (cb.lo != null ? num(cb.lo, 2) + '–' + num(cb.hi, 2) : num(cb.rate, 2)) + '%'],
      cb && cb.since && [TX('w_since'), F.sinceRate(cb)],
      cb && inf != null && [TX('pl_real'), signed(cb.rate - inf, 2) + '%', cls(cb.rate - inf)],
      y2 && ['2Y', rate(y2.y) + (y2.w != null ? ' (' + signed(bp(y2.y, y2.w), 0) + ')' : '')], y10 && ['10Y', rate(y10.y) + (y10.w != null ? ' (' + signed(bp(y10.y, y10.w), 0) + ')' : '')]]);
    var ix = pf && (pf.rows || []).filter(function(r){ return r.s === row[4] })[0], fxr = fx && fx.rows.filter(function(r){ return r.c === row[5] })[0];
    kvBlock(out, TX('w_cbq_mkt'), [ix && ix.px != null && [I.mktName(row[4], I.ru ? ix.name_ru : ix.name), price(ix.px)],
      ix && ix.r && [TX('w_ret'), ['1d', '1m', 'ytd', '1y'].map(function(k){ return H.per(k) + ' ' + (ix.r[k] == null ? '—' : pct(ix.r[k], 1)) }).join(' · ')],
      fxr && fxr.per && ['USD/' + row[5], price(fxr.per)], fxr && fxr.r && [TX('w_cur_ret', row[5]), ['1d', '1m', 'ytd', '1y'].map(function(k){ return H.per(k) + ' ' + (fxr.r[k] == null ? '—' : pct(fxr.r[k], 1)) }).join(' · ')]]);
    var fxSym = row[5] === 'USD' ? null : ['EUR', 'GBP', 'AUD', 'NZD'].indexOf(row[5]) >= 0 ? row[5] + 'USD=X' : row[5] + '=X', inv = fxSym && !/USD=X$/.test(fxSym);
    if (T.api() && (row[4] || fxSym)) {
      var mc = el('div'); out.appendChild(mc);
      Promise.all([row[4] ? F.history(row[4], '1y').catch(function(){ return null }) : null, fxSym ? F.history(fxSym, '1y').catch(function(){ return null }) : null]).then(function(h){
        if (st.seq !== seq || !document.body.contains(mc)) return;
        var K1 = window.CH.theme(), ser = [];
        if (h[0] && h[0].c && h[0].c.length > 5) ser.push({name: I.mktName(row[4], ix ? (I.ru ? ix.name_ru : ix.name) : row[4]), color: K1.warm, t: h[0].t, v: h[0].c});
        if (h[1] && h[1].c && h[1].c.length > 5) ser.push({name: TX('w_cur_ret', row[5]).replace(/:$/, ''), color: K1.cyan, t: h[1].t, v: h[1].c.map(function(x){ return x == null ? null : inv ? 1 / x : x })});
        if (!ser.length) return;
        var bl = block(mc, TX('ch_mkt'));
        F.drawLines(cv(bl, 220), ser, {pct: true});
      });
    }
    var rs = res && (res.rows || []).filter(function(r){ return r.c === row[1] })[0], b2 = bm && (bm.rows || []).filter(function(r){ return r.c === (row[0] === 'DE' || row[0] === 'FR' ? 'EUZ' : row[1]) })[0];
    var o = oe && (oe.rows || []).filter(function(r){ return r.c === row[1] })[0], cli = o && o.cli, last = cli ? cli.v[cli.v.length - 1] : null;
    kvBlock(out, TX('w_cbq_ext'), [rs && [TX('w_reserves', rs.y), '$' + num(rs.tot, rs.tot >= 10 ? 0 : 1) + TX('pl_bn')], rs && rs.gold != null && [TX('pl_gold'), '$' + num(rs.gold, rs.gold >= 10 ? 0 : 1) + TX('pl_bn')],
      rs && rs.mo != null && [TX('w_import_months'), num(rs.mo, 1)], b2 && b2.raw != null && [TX('w_bigmac'), pct(b2.raw, 1), cls(b2.raw)],
      last != null && [TX('w_cli', addMonths(cli.d0, cli.v.length - 1)), num(last, 2) + ' · ' + TX('w_ph_' + o.ph)]]);
    if (!out.querySelector('.blk')) out.appendChild(el('div', 'empty', TX('pl_data_wait')));
  }).catch(function(e){ if (st.seq === seq) F.errBox(out, e) });
}

/* ======================= OECD · leading indicators ======================= */
var oecd = saved('w_oecd', {sel: ['USA', 'CHN', 'DEU', 'JPN', 'G20'], sk: 'cli', sd: -1});
var OE_COL = ['#e0b23c', '#6ea8ff', '#2fbf71', '#ef5350', '#a78bfa', '#56c1d6'];
function lastOf(s){ if (!s) return {}; var v = s.v, i = v.length - 1; while (i >= 0 && v[i] == null) i--; return i < 0 ? {} : {v: v[i], m: addMonths(s.d0, i), d1: i > 0 && v[i - 1] != null ? v[i] - v[i - 1] : null, d3: i > 2 && v[i - 3] != null ? v[i] - v[i - 3] : null} }
function drawOecd(box, st, seq){
  wait(box);
  F.page('oecd.json', 3600).then(function(d){
    if (st.seq !== seq) return;
    upd('wld-sub', d, 'OECD');
    var rows = (d.rows || []).map(function(r){ var c = lastOf(r.cli); return {r: r, name: areaName(r.c, r.n), cli: c.v, d1: c.d1, d3: c.d3, m: c.m, bci: lastOf(r.bci).v, cci: lastOf(r.cci).v} });
    var a = String(st.arg || '').toUpperCase(); if (a && rows.some(function(x){ return x.r.c === a }) && oecd.sel.indexOf(a) < 0) oecd.sel = [a].concat(oecd.sel).slice(0, 6);
    function paint(){
      clear(box);
      var ser = [];
      oecd.sel.forEach(function(c){
        var x = rows.filter(function(r){ return r.r.c === c })[0]; if (!x || !x.r.cli) return;
        var s = x.r.cli, k = Math.max(0, s.v.length - 60);
        ser.push({name: x.name, color: OE_COL[ser.length % OE_COL.length], t: s.v.slice(k).map(function(v, i){ return monT(addMonths(s.d0, i + k)) }), v: s.v.slice(k)});
      });
      if (ser.length) F.drawLines(cv(box, 250), ser, {legend: true, xunit: 'month', hl: [{y: 100, color: 'rgba(230,234,240,.35)', dash: [4, 4], label: TX('ch_trend'), tag: false, scale: false}]});
      var head = TX('w_oecd_cols'), keys = [null, 'cli', 'd1', 'd3', null, 'bci', 'cci', null];
      var withCli = rows.filter(function(x){ return x.cli != null }), noCli = rows.filter(function(x){ return x.cli == null && (x.bci != null || x.cci != null) });
      var tb = sortTable(head.map(function(t, i){ return {t: t, k: keys[i], l: i === 0 || i === 4} }), rows, oecd, 'cli', function(){ keep('w_oecd', oecd); paint() });
      [[true, TX('w_groups')], [false, TX('w_countries')]].forEach(function(g){
        var part = withCli.filter(function(x){ return !!x.r.grp === g[0] }); if (!part.length) return;
        H.grpRow(tb, g[1], head.length);
        sortBy(part, function(x){ return x[oecd.sk || 'cli'] }, oecd.sd || -1).forEach(function(x){
          var on = oecd.sel.indexOf(x.r.c) >= 0, tr = el('tr', 'row' + (on ? ' me' : '')); tr.style.cursor = 'pointer';
          tr.appendChild(td(x.name, 'l')); tr.appendChild(td(x.cli == null ? '—' : num(x.cli, 2), 'num'));
          tr.appendChild(td(signed(x.d1, 2), 'num ' + cls(x.d1))); tr.appendChild(td(signed(x.d3, 2), 'num ' + cls(x.d3)));
          var ph = td(x.r.ph ? TX('w_ph_' + x.r.ph) : '—', 'l'); ph.style.color = {exp: 'var(--up)', rec: '#56c1d6', down: '#e0b23c', slow: 'var(--down)'}[x.r.ph] || ''; tr.appendChild(ph);
          tr.appendChild(td(x.bci == null ? '—' : num(x.bci, 1), 'num')); tr.appendChild(td(x.cci == null ? '—' : num(x.cci, 1), 'num'));
          tr.appendChild(td(x.m ? F.dmShort(x.m + '-01') : '—', 'num'));
          tr.onclick = function(){
            if (!x.r.cli) return;
            oecd.sel = on ? oecd.sel.filter(function(c){ return c !== x.r.c }) : oecd.sel.concat([x.r.c]).slice(-6);
            keep('w_oecd', oecd); paint();
          };
          tb.body.appendChild(tr);
        });
      });
      box.appendChild(tb.t);
      if (noCli.length) {
        var b2 = block(box, TX('ch_conf_head')), tb2 = table(TX('ch_conf_cols').map(function(t, i){ return {t: t, l: i === 0} }));
        sortBy(noCli, function(x){ return x.bci }, -1).forEach(function(x){
          var bd = lastOf(x.r.bci).d1, cd = lastOf(x.r.cci).d1, mo = lastOf(x.r.bci).m || lastOf(x.r.cci).m, tr = el('tr');
          tr.appendChild(td(x.name, 'l')); tr.appendChild(td(x.bci == null ? '—' : num(x.bci, 1), 'num')); tr.appendChild(td(x.cci == null ? '—' : num(x.cci, 1), 'num'));
          tr.appendChild(td(signed(bd, 2), 'num ' + cls(bd))); tr.appendChild(td(signed(cd, 2), 'num ' + cls(cd))); tr.appendChild(td(mo ? F.dmShort(mo + '-01') : '—', 'num'));
          tb2.body.appendChild(tr);
        });
        b2.appendChild(tb2.t);
      }
    }
    paint();
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= HIVG · implied volatility ======================= */
var HV_NAME = {VIX: ['S&P 500, 30 days', 'S&P 500, 30 дней', '标普500，30天', 'إس آند بي 500، 30 يومًا'], VIX9D: ['S&P 500, 9 days', 'S&P 500, 9 дней', '标普500，9天', 'إس آند بي 500، 9 أيام'],
  VIX3M: ['S&P 500, 3 months', 'S&P 500, 3 месяца', '标普500，3个月', 'إس آند بي 500، 3 أشهر'], VXN: ['Nasdaq-100', 'Nasdaq-100', '纳斯达克100', 'ناسداك 100'],
  VXD: ['Dow Jones', 'Dow Jones', '道琼斯', 'داو جونز'], VXAPL: ['Apple', 'Apple', '苹果', 'آبل'], VXFXI: ['China large caps (FXI)', 'Крупные компании Китая (FXI)', '中国大盘股（FXI）', 'الشركات الصينية الكبرى (FXI)'],
  VVIX: ['Volatility of VIX', 'Волатильность VIX', 'VIX的波动率', 'تقلب مؤشر VIX'], SKEW: ['S&P 500 tail risk', 'Риск «хвостов» S&P 500', '标普500尾部风险', 'مخاطر الذيل لمؤشر إس آند بي 500'],
  MOVE: ['US Treasuries (bp)', 'Трежерис США (б. п.)', '美国国债（基点）', 'سندات الخزانة الأمريكية (نقطة أساس)'], VXTLT: ['Treasuries 20Y+ (TLT)', 'Трежерис 20+ лет (TLT)', '20年以上美债（TLT）', 'سندات الخزانة 20+ عامًا (TLT)'],
  OVX: ['Crude oil (USO)', 'Нефть (USO)', '原油（USO）', 'النفط الخام (USO)'], GVZ: ['Gold (GLD)', 'Золото (GLD)', '黄金（GLD）', 'الذهب (GLD)'], VXSLV: ['Silver (SLV)', 'Серебро (SLV)', '白银（SLV）', 'الفضة (SLV)'],
  VXGDX: ['Gold miners (GDX)', 'Золотодобытчики (GDX)', '金矿股（GDX）', 'شركات تعدين الذهب (GDX)'], DVOL: ['Bitcoin, 30 days', 'Биткоин, 30 дней', '比特币，30天', 'بيتكوين، 30 يومًا'],
  ETHDVOL: ['Ether, 30 days', 'Эфир, 30 дней', '以太坊，30天', 'إيثر، 30 يومًا']};
var HV_ARG = {SPX: 'VIX', 'S&P': 'VIX', SPY: 'VIX', ES: 'VIX', NDX: 'VXN', QQQ: 'VXN', NASDAQ: 'VXN', DJI: 'VXD', DIA: 'VXD', AAPL: 'VXAPL', APPLE: 'VXAPL', FXI: 'VXFXI', CHINA: 'VXFXI',
  TLT: 'VXTLT', UST: 'MOVE', OIL: 'OVX', USO: 'OVX', CL: 'OVX', 'НЕФТЬ': 'OVX', GOLD: 'GVZ', GLD: 'GVZ', GC: 'GVZ', 'ЗОЛОТО': 'GVZ', SILVER: 'VXSLV', SLV: 'VXSLV', GDX: 'VXGDX',
  BTC: 'DVOL', BITCOIN: 'DVOL', ETH: 'ETHDVOL', 'БИТКОИН': 'DVOL'};
var HV_GROUP = [['eq', 'pl_g_eq'], ['rates', 'w_g_rates'], ['cmd', 'pl_g_cmd'], ['crypto', 'w_g_crypto']];
var hivg = saved('w_hivg', {k: 'VIX'});
function drawHivg(box, st, seq){
  wait(box);
  F.page('hivg.json', 900).then(function(d){
    if (st.seq !== seq) return;
    clear(box);
    var rows = d.rows || [], by = {}; rows.forEach(function(r){ by[r.k] = r });
    var a = String(st.arg || '').toUpperCase().trim(); a = HV_ARG[a] || a.replace(/^\^/, '');
    if (by[a]) { hivg.k = a; keep('w_hivg', hivg) }
    if (!by[hivg.k]) hivg.k = rows.length ? rows[0].k : '';
    upd('wld-sub', d, d.source);
    if (!rows.length) return box.appendChild(el('div', 'empty', TX('pl_data_wait')));
    var s = by[hivg.k], ser = [{name: s.k + ' · ' + TX('w_iv'), color: '#e0b23c', t: s.t.map(function(n){ return dayT(s.d0, n) }), v: s.v}];
    if (s.rv) ser.push({name: TX('w_rv', d.window || 21), color: '#6ea8ff', t: ser[0].t, v: s.rv});
    stat(box, [[s.k, num(s.last, 2) + ' · ' + F.dmy(s.date)], [TX('w_pctile'), s.pct == null ? '—' : s.pct + '%'], [TX('w_range_1y'), num(s.lo, 1) + '–' + num(s.hi, 1)],
      s.rv_last != null && [TX('w_iv_rv'), signed(s.last - s.rv_last, 1), cls(s.last - s.rv_last)]]);
    F.drawLines(cv(box, 210), ser, {legend: true});
    var head = TX('w_hivg_cols'), tb = table(head.map(function(t, i){ return {t: t, l: i === 0} }));
    HV_GROUP.forEach(function(g){
      var part = rows.filter(function(r){ return r.g === g[0] }); if (!part.length) return;
      H.grpRow(tb, TX(g[1]), head.length);
      part.forEach(function(r){
        var tr = el('tr', 'row' + (r.k === hivg.k ? ' me' : '')); tr.style.cursor = 'pointer';
        tr.appendChild(cap(td(nm(HV_NAME[r.k]) || r.name, 'l'), r.k)); tr.appendChild(td(num(r.last, 2), 'num'));
        tr.appendChild(td(signed(r.chg, 2), 'num ' + cls(r.chg))); tr.appendChild(td(signed(r.chg_m, 2), 'num ' + cls(r.chg_m)));
        tr.appendChild(td(num(r.lo, 1) + '–' + num(r.hi, 1), 'num'));
        var pc = td(r.pct == null ? '—' : r.pct + '%', 'num'); pc.style.background = F.heat(r.pct == null ? null : 50 - r.pct, 50); pc.style.color = '#e6eaf0'; tr.appendChild(pc);
        tr.appendChild(td(r.rv_last == null ? '—' : num(r.rv_last, 1), 'num'));
        var sp = r.rv_last == null ? null : r.last - r.rv_last; tr.appendChild(td(signed(sp, 1), 'num ' + cls(sp)));
        tr.onclick = function(){ hivg.k = r.k; keep('w_hivg', hivg); st.arg = ''; drawHivg(clear(box), st, seq) };
        tb.body.appendChild(tr);
      });
    });
    box.appendChild(tb.t);
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= EMI · exchange volumes and breadth ======================= */
var EMI_NAME = {'US-NYSE': 'NYSE', 'US-NASDAQ': 'Nasdaq', 'US-AMEX': 'NYSE American'};
var VENUE = {trfsdqdndb: 'TRF', nysepnacm: 'NYSE', nasdaqbxq: 'Nasdaq', cboezykj: 'Cboe', investorsexchangev: 'IEX', memxequitiesu: 'MEMX', miaxpearlh: 'MIAX',
  texasstockexchangef: 'TXSE', '24xnationalexchangeg': '24X'};
function venueShort(x){ return VENUE[x.k] || String(x.n).split(/[\s(]/)[0].slice(0, 6) }
function emiName(m){ return EMI_NAME[m.k] || (m.k === 'MOEX' ? TX('w_moex') : m.k === 'CRYPTO' ? TX('w_crypto250') : m.n) }
function adBar(up, dn, n){
  var bar = el('div', 'anr-bar'); bar.style.minWidth = '64px';
  [[up, '#2fbf71'], [n - up - dn, '#5d6778'], [dn, '#ef5350']].forEach(function(x){ if (!x[0]) return; var i = el('i'); i.style.width = (x[0] / n * 100) + '%'; i.style.background = x[1]; bar.appendChild(i) });
  return bar;
}
function drawEmi(box, st, seq){
  wait(box);
  F.page('emi.json', 300).then(function(d){
    if (st.seq !== seq) return;
    clear(box);
    upd('wld-sub', d, d.source);
    var ms = d.markets || [];
    if (ms.length) {
      var b = block(box, TX('w_emi_breadth')), tb = table(TX('w_emi_cols').map(function(t, i){ return {t: t, l: i === 0} }));
      ms.forEach(function(m){
        var tr = el('tr'), n = td(emiName(m), 'l'); if (m.h24 || (m.cc && !/^US-/.test(m.k))) cap(n, m.h24 ? TX('w_24h') : cname(m.cc, m.cc)); tr.appendChild(n);
        var ud = el('td', 'num'); ud.appendChild(el('span', 'up', String(m.up))); ud.appendChild(document.createTextNode(' / ')); ud.appendChild(el('span', 'down', String(m.dn)));
        tr.appendChild(td(String(m.cnt), 'num')); tr.appendChild(ud);
        var c = el('td'); c.appendChild(adBar(m.up, m.dn, m.cnt)); tr.appendChild(c);
        tr.appendChild(td(m.upv == null ? '—' : num(m.upv, 0) + '%', 'num ' + (m.upv == null ? '' : cls(m.upv - 50))));
        tr.appendChild(td(pct(m.med, 2), 'num ' + cls(m.med))); tr.appendChild(td(m.big_up + ' / ' + m.big_dn, 'num'));
        tr.appendChild(td(m.val ? money(m.val, m.cur === 'RUB' ? '₽' : '$') : '—', 'num'));
        tb.body.appendChild(tr);
      });
      b.appendChild(tb.t);
    }
    var v = d.venues;
    if (v && v.val) {
      var b2 = block(box, TX('w_emi_venues', v.date ? F.dmy(v.date) : '')), vn = function(x){ return /^TRF/.test(x.n) ? TX('w_trf') + ' · ' + x.n : x.n };
      b2.appendChild(F.svgBars(v.val.map(function(x){ return {label: venueShort(x), values: [x.sh], fmt: function(y){ return vn(x) + ' ' + num(y, 2) + '%' }} }), ['v'], ['#6ea8ff'], 180, {yfmt: function(y){ return num(y, 0) + '%' }}));
      var tb2 = table(TX('w_emi_venue_cols').map(function(t, i){ return {t: t, l: i === 0} })), vol = {};
      (v.vol || []).forEach(function(x){ vol[x.k] = x });
      v.val.forEach(function(x){
        var tr = el('tr'); tr.appendChild(td(vn(x), 'l')); tr.appendChild(td(money(x.v), 'num')); tr.appendChild(td(num(x.sh, 2) + '%', 'num'));
        var y = vol[x.k]; tr.appendChild(td(y ? fmt(y.v / 1e6, 0) + TX('w_mln_sh') : '—', 'num')); tr.appendChild(td(y ? num(y.sh, 2) + '%' : '—', 'num'));
        tb2.body.appendChild(tr);
      });
      b2.appendChild(tb2.t);
    }
    var mx = d.moex;
    if (mx && (mx.today || mx.prev)) {
      var b3 = block(box, TX('w_emi_moex')), prev = {}; (mx.prev || []).forEach(function(x){ prev[x.k] = x });
      var tb3 = table(TX('w_emi_moex_cols').map(function(t, i){ return {t: t, l: i === 0} }));
      (mx.today || mx.prev).forEach(function(x){
        var tr = el('tr', x.k === 'TOTALS' ? 'me' : null); tr.appendChild(td(TX('w_mx_' + x.k.toLowerCase()) || x.t, 'l'));
        tr.appendChild(td(mx.today ? money(x.rub, '₽') : '—', 'num')); tr.appendChild(td(mx.today ? money(x.usd) : '—', 'num')); tr.appendChild(td(mx.today ? fmt(x.deals, 0) : '—', 'num'));
        var p = prev[x.k]; tr.appendChild(td(p ? money(p.rub, '₽') : '—', 'num'));
        tb3.body.appendChild(tr);
      });
      b3.appendChild(tb3.t);
      var at = (mx.today || mx.prev)[0].at; if (at) b3.appendChild(cap(el('div'), TX('w_moex_at', at.slice(11, 16))));
    }
  }).catch(function(){ if (st.seq === seq) clear(box).appendChild(el('div', 'empty', TX('pl_data_wait'))) });
}

/* ======================= panels and commands ======================= */
var PFI = H.Panel('p-fi', 'fi', {FWCV: drawFwcv, WBI: drawWbi, DDIS: drawDdis, FRD: drawFrd, CCRV: drawCcrv});
var PWLD = H.Panel('p-wld', 'wld', {CBQ: drawCbq, OECD: drawOecd, HIVG: drawHivg, EMI: drawEmi});
[[PFI, ['FWCV', 'WBI', 'DDIS', 'FRD', 'CCRV']], [PWLD, ['CBQ', 'OECD', 'HIVG', 'EMI']]].forEach(function(x){
  x[1].forEach(function(k){ C[k] = function(a){ x[0].open(k, a) } });
});
C.CURV = C.FWCV; C.FWD = C.FWCV; C.FXIP = C.FRD; C.FXFWD = C.FRD; C.COUNTRY = C.CBQ; C.CLI = C.OECD; C.LINKERS = C.WBI; C.TIPS = C.WBI;
C['ФОРВАРДЫ'] = C.FWCV; C['ВАЛФОРВАРД'] = C.FRD; C['СТРАНА'] = C.CBQ; C['ОЭСР'] = C.OECD; C['ВОЛАТИЛЬНОСТЬ'] = C.HIVG; C['ОБОРОТЫ'] = C.EMI; C['ГОСДОЛГ'] = C.DDIS;
C['ИНФЛЯЦИОННЫЕ'] = C.WBI; C['КРИВЫЕСЫРЬЯ'] = C.CCRV;
var alias = {MAIN: function(){ T.openOverlay('ov-fn') }, EASY: C.HELP, IMOV: C.MOV, FFIP: C.WIRP, FED: C.FOMC, YA: C.YAS, BBT: C.SRCH, PX1: C.RATES, HCPI: C.HP,
  NW: C.W, BLP: C.W, GRR: C.BI, IBQ: C.BI, STAT: C.ECST};
Object.keys(alias).forEach(function(k){ if (alias[k] && !C[k]) C[k] = alias[k] });

window.WORLD = {termStructure: termStructure, rateCurve: rateCurve, rateAt: rateAt, fxForward: fxForward, pairFrom: pairFrom, lin: lin, panels: {fi: PFI, wld: PWLD}};
})();
