from __future__ import annotations

import json
import os
import statistics
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "attention.json")
API = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/{a}/daily/{d0}/{d1}"
UA = "EconNews/1.0 (+https://github.com/venerablesoul/econnews)"
DAYS = 400

TOPICS = [
    ("Recession", "macro", ["Recession", "Рецессия", "经济衰退", "الركود الاقتصادي"]),
    ("Economic_depression", "macro", ["Economic depression", "Экономическая депрессия", "经济萧条", "الكساد الاقتصادي"]),
    ("Stagflation", "macro", ["Stagflation", "Стагфляция", "滞胀", "الركود التضخمي"]),
    ("Inflation", "macro", ["Inflation", "Инфляция", "通货膨胀", "التضخم"]),
    ("Hyperinflation", "macro", ["Hyperinflation", "Гиперинфляция", "恶性通货膨胀", "التضخم المفرط"]),
    ("Deflation", "macro", ["Deflation", "Дефляция", "通货紧缩", "الانكماش"]),
    ("Consumer_price_index", "macro", ["Consumer price index", "Индекс потребительских цен", "消费者物价指数", "مؤشر أسعار المستهلك"]),
    ("Unemployment", "jobs", ["Unemployment", "Безработица", "失业", "البطالة"]),
    ("Unemployment_benefits", "jobs", ["Unemployment benefits", "Пособие по безработице", "失业救济金", "إعانات البطالة"]),
    ("Layoff", "jobs", ["Layoff", "Увольнения", "裁员", "تسريح العمال"]),
    ("Federal_Reserve", "policy", ["Federal Reserve", "ФРС", "美联储", "الاحتياطي الفيدرالي"]),
    ("Interest_rate", "policy", ["Interest rate", "Процентная ставка", "利率", "سعر الفائدة"]),
    ("Quantitative_easing", "policy", ["Quantitative easing", "Количественное смягчение", "量化宽松", "التيسير الكمي"]),
    ("Tariff", "policy", ["Tariff", "Пошлины", "关税", "الرسوم الجمركية"]),
    ("Government_shutdowns_in_the_United_States", "policy", ["US government shutdown", "Шатдаун правительства США", "美国政府停摆", "إغلاق الحكومة الأمريكية"]),
    ("United_States_debt_ceiling", "policy", ["US debt ceiling", "Потолок госдолга США", "美国债务上限", "سقف الدين الأمريكي"]),
    ("Sovereign_default", "policy", ["Sovereign default", "Суверенный дефолт", "主权债务违约", "التخلف السيادي عن السداد"]),
    ("Stock_market_crash", "markets", ["Stock market crash", "Обвал фондового рынка", "股市崩盘", "انهيار سوق الأسهم"]),
    ("Market_trend", "markets", ["Bull and bear markets", "Бычий и медвежий рынок", "牛市与熊市", "السوق الصاعدة والهابطة"]),
    ("Economic_bubble", "markets", ["Economic bubble", "Экономический пузырь", "经济泡沫", "الفقاعة الاقتصادية"]),
    ("AI_bubble", "markets", ["AI bubble", "Пузырь ИИ", "人工智能泡沫", "فقاعة الذكاء الاصطناعي"]),
    ("Housing_bubble", "markets", ["Housing bubble", "Пузырь на рынке жилья", "房地产泡沫", "فقاعة الإسكان"]),
    ("Short_squeeze", "markets", ["Short squeeze", "Шорт-сквиз", "轧空", "الضغط على البائعين على المكشوف"]),
    ("Yield_curve", "markets", ["Yield curve", "Кривая доходности", "收益率曲线", "منحنى العائد"]),
    ("Bank_run", "stress", ["Bank run", "Набег на банк", "银行挤兑", "التهافت على البنوك"]),
    ("Financial_crisis", "stress", ["Financial crisis", "Финансовый кризис", "金融危机", "الأزمة المالية"]),
    ("Bankruptcy", "stress", ["Bankruptcy", "Банкротство", "破产", "الإفلاس"]),
    ("Economic_collapse", "stress", ["Economic collapse", "Экономический коллапс", "经济崩溃", "الانهيار الاقتصادي"]),
    ("Mortgage", "stress", ["Mortgage", "Ипотека", "抵押贷款", "الرهن العقاري"]),
    ("Gold_as_an_investment", "assets", ["Gold as an investment", "Золото как инвестиция", "黄金投资", "الذهب كاستثمار"]),
    ("Price_of_oil", "assets", ["Price of oil", "Цена на нефть", "油价", "سعر النفط"]),
    ("Bitcoin", "assets", ["Bitcoin", "Биткоин", "比特币", "بيتكوين"]),
]


def _get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def series(payload):
    out = []
    for it in (payload or {}).get("items") or []:
        ts, v = str(it.get("timestamp") or ""), it.get("views")
        if len(ts) >= 8 and isinstance(v, (int, float)):
            out.append([f"{ts[:4]}-{ts[4:6]}-{ts[6:8]}", int(v)])
    return out


def dense(pts):
    d0 = datetime.strptime(pts[0][0], "%Y-%m-%d")
    n = (datetime.strptime(pts[-1][0], "%Y-%m-%d") - d0).days + 1
    v = [None] * n
    for d, x in pts:
        v[(datetime.strptime(d, "%Y-%m-%d") - d0).days] = x
    return {"h0": pts[0][0], "h": v}


def stats(pts):
    if not pts:
        return {}
    vals = [v for _, v in pts]
    base = vals[-91:-1] or vals
    med = statistics.median(base) if base else None
    last = vals[-1]
    w7 = vals[-7:]
    return {"d": pts[-1][0], "v": last, "w7": round(sum(w7) / len(w7)), "med": round(med) if med else None,
            "x": round(last / med, 2) if med else None, "x7": round(sum(w7) / len(w7) / med, 2) if med else None,
            "pk": max(vals), "pkd": pts[vals.index(max(vals))][0]}


def build(now=None, path=OUT, fetch=_get, max_age_h=6):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    d1 = (now - timedelta(days=1)).strftime("%Y%m%d")
    d0 = (now - timedelta(days=DAYS)).strftime("%Y%m%d")
    prev = {t["k"]: t for t in old.get("topics") or []}

    def one(t):
        try:
            return t[0], series(fetch(API.format(a=urllib.parse.quote(t[0], safe=""), d0=d0, d1=d1)))
        except Exception as e:
            return t[0], e

    with ThreadPoolExecutor(max_workers=4) as ex:
        got = dict(ex.map(one, TOPICS))
    out, ok = [], 0
    for k, grp, names in TOPICS:
        pts = got.get(k)
        if isinstance(pts, list) and len(pts) >= 30:
            ok += 1
            out.append({"k": k, "g": grp, "n": names, **stats(pts), **dense(pts)})
        elif k in prev:
            out.append(prev[k])
    if not ok:
        e = next((v for v in got.values() if isinstance(v, Exception)), None)
        if e:
            print(f"  ! Wikimedia pageviews: {type(e).__name__}: {e}"[:200])
        return 0
    data = {"updated": now.isoformat(), "source": "Wikimedia pageviews · English Wikipedia, people only", "topics": out}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return ok
