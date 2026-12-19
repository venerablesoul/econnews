from __future__ import annotations

import json
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "cot.json")
BASE = "https://publicreporting.cftc.gov/resource/"
TFF, DIS = "gpe5-46if", "72hh-3qpy"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
YEARS = 3

MARKETS = [
    ("ES", "13874A", TFF, "eq", ["E-mini S&P 500", "E-mini S&P 500", "标普500迷你期货", "عقود S&P 500 المصغرة"]),
    ("NQ", "209742", TFF, "eq", ["Nasdaq-100 mini", "Nasdaq-100 мини", "纳斯达克100迷你期货", "عقود ناسداك 100 المصغرة"]),
    ("YM", "124603", TFF, "eq", ["Dow Jones ($5)", "Dow Jones ($5)", "道琼斯指数期货（5美元）", "داو جونز (5 دولارات)"]),
    ("RTY", "239742", TFF, "eq", ["Russell 2000 mini", "Russell 2000 мини", "罗素2000迷你期货", "عقود راسل 2000 المصغرة"]),
    ("VX", "1170E1", TFF, "eq", ["VIX futures", "Фьючерсы на VIX", "VIX期货", "عقود VIX الآجلة"]),
    ("ZT", "042601", TFF, "rates", ["2-year Treasury note", "2-летние трежерис", "2年期美国国债", "سندات الخزانة لأجل عامين"]),
    ("ZF", "044601", TFF, "rates", ["5-year Treasury note", "5-летние трежерис", "5年期美国国债", "سندات الخزانة لأجل 5 سنوات"]),
    ("ZN", "043602", TFF, "rates", ["10-year Treasury note", "10-летние трежерис", "10年期美国国债", "سندات الخزانة لأجل 10 سنوات"]),
    ("ZB", "020601", TFF, "rates", ["Treasury bond", "Длинные трежерис", "美国长期国债", "سندات الخزانة طويلة الأجل"]),
    ("UB", "020604", TFF, "rates", ["Ultra Treasury bond", "Ультрадлинные трежерис", "美国超长期国债", "سندات الخزانة فائقة الأجل"]),
    ("ZQ", "045601", TFF, "rates", ["30-day fed funds", "Фьючерсы на ставку ФРС", "30天联邦基金利率期货", "عقود الأموال الفيدرالية لثلاثين يومًا"]),
    ("SR3", "134741", TFF, "rates", ["3-month SOFR", "SOFR 3 месяца", "3个月SOFR", "SOFR لثلاثة أشهر"]),
    ("6E", "099741", TFF, "fx", ["Euro", "Евро", "欧元", "اليورو"]),
    ("6J", "097741", TFF, "fx", ["Japanese yen", "Японская иена", "日元", "الين الياباني"]),
    ("6B", "096742", TFF, "fx", ["British pound", "Фунт стерлингов", "英镑", "الجنيه الإسترليني"]),
    ("6S", "092741", TFF, "fx", ["Swiss franc", "Швейцарский франк", "瑞士法郎", "الفرنك السويسري"]),
    ("6C", "090741", TFF, "fx", ["Canadian dollar", "Канадский доллар", "加元", "الدولار الكندي"]),
    ("6A", "232741", TFF, "fx", ["Australian dollar", "Австралийский доллар", "澳元", "الدولار الأسترالي"]),
    ("6M", "095741", TFF, "fx", ["Mexican peso", "Мексиканское песо", "墨西哥比索", "البيزو المكسيكي"]),
    ("DX", "098662", TFF, "fx", ["US dollar index", "Индекс доллара", "美元指数", "مؤشر الدولار الأمريكي"]),
    ("BTC", "133741", TFF, "crypto", ["Bitcoin (CME)", "Биткоин (CME)", "比特币（CME）", "بيتكوين (CME)"]),
    ("ETH", "146021", TFF, "crypto", ["Ether (CME)", "Эфир (CME)", "以太坊（CME）", "إيثر (CME)"]),
    ("CL", "067651", DIS, "energy", ["WTI crude oil", "Нефть WTI", "WTI原油", "خام غرب تكساس الوسيط"]),
    ("BZ", "06765T", DIS, "energy", ["Brent crude (NYMEX)", "Нефть Brent (NYMEX)", "布伦特原油（NYMEX）", "خام برنت (نايمكس)"]),
    ("NG", "023651", DIS, "energy", ["Natural gas (Henry Hub)", "Природный газ (Henry Hub)", "天然气（亨利中心）", "الغاز الطبيعي (هنري هب)"]),
    ("RB", "111659", DIS, "energy", ["RBOB gasoline", "Бензин RBOB", "RBOB汽油", "بنزين RBOB"]),
    ("HO", "022651", DIS, "energy", ["ULSD diesel", "Дизельное топливо ULSD", "超低硫柴油", "ديزل منخفض الكبريت"]),
    ("GC", "088691", DIS, "metals", ["Gold", "Золото", "黄金", "الذهب"]),
    ("SI", "084691", DIS, "metals", ["Silver", "Серебро", "白银", "الفضة"]),
    ("HG", "085692", DIS, "metals", ["Copper", "Медь", "铜", "النحاس"]),
    ("PL", "076651", DIS, "metals", ["Platinum", "Платина", "铂金", "البلاتين"]),
    ("PA", "075651", DIS, "metals", ["Palladium", "Палладий", "钯金", "البلاديوم"]),
    ("ZC", "002602", DIS, "ags", ["Corn", "Кукуруза", "玉米", "الذرة"]),
    ("ZS", "005602", DIS, "ags", ["Soybeans", "Соевые бобы", "大豆", "فول الصويا"]),
    ("ZW", "001602", DIS, "ags", ["Wheat (soft red winter)", "Пшеница (мягкая красная озимая)", "小麦（软红冬麦）", "القمح (الأحمر الطري الشتوي)"]),
    ("ZL", "007601", DIS, "ags", ["Soybean oil", "Соевое масло", "豆油", "زيت الصويا"]),
    ("ZM", "026603", DIS, "ags", ["Soybean meal", "Соевый шрот", "豆粕", "كسب فول الصويا"]),
    ("SB", "080732", DIS, "ags", ["Sugar No. 11", "Сахар № 11", "11号原糖", "السكر رقم 11"]),
    ("KC", "083731", DIS, "ags", ["Coffee", "Кофе", "咖啡", "البن"]),
    ("CC", "073732", DIS, "ags", ["Cocoa", "Какао", "可可", "الكاكاو"]),
    ("CT", "033661", DIS, "ags", ["Cotton No. 2", "Хлопок № 2", "2号棉花", "القطن رقم 2"]),
    ("LE", "057642", DIS, "ags", ["Live cattle", "Живой скот", "活牛", "الماشية الحية"]),
]

FIELDS = {
    TFF: ["cftc_contract_market_code", "report_date_as_yyyy_mm_dd", "open_interest_all",
          "lev_money_positions_long", "lev_money_positions_short", "asset_mgr_positions_long", "asset_mgr_positions_short",
          "dealer_positions_long_all", "dealer_positions_short_all"],
    DIS: ["cftc_contract_market_code", "report_date_as_yyyy_mm_dd", "open_interest_all",
          "m_money_positions_long_all", "m_money_positions_short_all", "prod_merc_positions_long", "prod_merc_positions_short",
          "swap_positions_long_all", "swap__positions_short_all"],
}


def url_for(ds, codes, since):
    where = "cftc_contract_market_code in (" + ",".join("'" + c + "'" for c in codes) + ") AND report_date_as_yyyy_mm_dd >= '" + since + "T00:00:00'"
    q = {"$select": ",".join(FIELDS[ds]), "$where": where, "$order": "report_date_as_yyyy_mm_dd ASC", "$limit": "50000"}
    return BASE + ds + ".json?" + urllib.parse.urlencode(q)


def _get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _i(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def rows_of(ds, payload):
    f = FIELDS[ds]
    out = {}
    for r in payload if isinstance(payload, list) else []:
        code, d = str(r.get(f[0]) or "").strip(), str(r.get(f[1]) or "")[:10]
        vals = [_i(r.get(k)) for k in f[2:]]
        if not code or len(d) != 10 or any(v is None for v in vals):
            continue
        oi, sl, ss, ol, os_, dl, dsh = vals
        out.setdefault(code, {})[d] = [d, oi, sl - ss, ol - os_, dl - dsh, sl, ss]
    return {c: [by[k] for k in sorted(by)] for c, by in out.items()}


def pctile(vals, x):
    if not vals:
        return None
    below = sum(1 for v in vals if v < x)
    same = sum(1 for v in vals if v == x)
    return round((below + 0.5 * same) / len(vals) * 100, 1)


def summary(h):
    last = h[-1]
    prev = h[-2] if len(h) > 1 else None
    nets = [r[2] for r in h]
    year = [r[2] for r in h[-52:]]
    lo, hi = min(nets), max(nets)
    return {"d": last[0], "oi": last[1], "net": last[2], "oth": last[3], "dlr": last[4], "lg": last[5], "sh": last[6],
            "ch": last[2] - prev[2] if prev else None, "oich": last[1] - prev[1] if prev else None,
            "pct_oi": round(last[2] / last[1] * 100, 2) if last[1] else None,
            "p3": pctile(nets, last[2]), "p1": pctile(year, last[2]),
            "idx": round((last[2] - lo) / (hi - lo) * 100, 1) if hi > lo else None, "lo": lo, "hi": hi, "nw": len(h)}


def build(now=None, path=OUT, fetch=_get, max_age_h=6):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    since = (now.date() - timedelta(days=365 * YEARS + 7)).isoformat()
    hist, errors = {}, []
    for ds in (TFF, DIS):
        codes = [m[1] for m in MARKETS if m[2] == ds]
        try:
            hist.update(rows_of(ds, fetch(url_for(ds, codes, since))))
        except Exception as e:
            errors.append(f"{ds}: {type(e).__name__}: {e}"[:160])
    prev = {m["k"]: m for m in old.get("markets") or []}
    out = []
    for k, code, ds, grp, names in MARKETS:
        h = hist.get(code)
        if h:
            out.append({"k": k, "code": code, "g": grp, "ds": "tff" if ds == TFF else "dis", "n": names, **summary(h),
                        "h": [[r[0], r[2], r[1], r[3]] for r in h]})
        elif k in prev:
            out.append(prev[k])
    if len(out) < len(MARKETS) // 2:
        for e in errors[:2]:
            print("  ! CFTC", e)
        return 0
    data = {"updated": now.isoformat(), "source": "CFTC Commitments of Traders", "markets": out,
            "asof": max(m["d"] for m in out)}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(out)
