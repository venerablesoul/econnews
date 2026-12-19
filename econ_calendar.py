from __future__ import annotations

import json
import urllib.parse
import re
import urllib.request
from datetime import datetime, timedelta, timezone

URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"
UA = "Mozilla/5.0 (compatible; EconNewsBot/1.0)"
CACHE_HOURS = 6
MSK = timezone(timedelta(hours=3))

FLAGS = {"USD": "🇺🇸", "EUR": "🇪🇺", "GBP": "🇬🇧", "JPY": "🇯🇵", "CNY": "🇨🇳", "CHF": "🇨🇭",
         "CAD": "🇨🇦", "AUD": "🇦🇺", "NZD": "🇳🇿", "ALL": "🌐"}
COUNTRY = {"USD": "США", "EUR": "еврозона", "GBP": "Великобритания", "JPY": "Япония",
           "CNY": "Китай", "CHF": "Швейцария", "CAD": "Канада", "AUD": "Австралия", "NZD": "Н. Зеландия"}

NAMES = [
    (r"^Core CPI m/m", "Базовая инфляция (CPI), м/м", "核心CPI月率", "مؤشر أسعار المستهلكين الأساسي (شهري)"),
    (r"^Core CPI y/y", "Базовая инфляция (CPI), г/г", "核心CPI年率", "مؤشر أسعار المستهلكين الأساسي (سنوي)"),
    (r"^CPI m/m", "Инфляция (CPI), м/м", "CPI月率", "مؤشر أسعار المستهلكين (شهري)"),
    (r"^CPI y/y", "Инфляция (CPI), г/г", "CPI年率", "مؤشر أسعار المستهلكين (سنوي)"),
    (r"^CPI Flash Estimate y/y", "Инфляция, предв. оценка, г/г", "CPI年率初值", "مؤشر أسعار المستهلكين، قراءة أولية (سنوي)"),
    (r"^Core CPI Flash Estimate y/y", "Базовая инфляция, предв. оценка, г/г", "核心CPI年率初值", "مؤشر أسعار المستهلكين الأساسي، قراءة أولية (سنوي)"),
    (r"^Core PCE Price Index m/m", "Базовый индекс PCE, м/м", "核心PCE物价指数月率", "مؤشر نفقات الاستهلاك الشخصي الأساسي (شهري)"),
    (r"^Core PPI m/m", "Базовые цены производителей (PPI), м/м", "核心PPI月率", "مؤشر أسعار المنتجين الأساسي (شهري)"),
    (r"^PPI m/m", "Цены производителей (PPI), м/м", "PPI月率", "مؤشر أسعار المنتجين (شهري)"),
    (r"^Non-Farm Employment Change", "Занятость вне с/х (NFP)", "非农就业人数变化", "التغير في الوظائف غير الزراعية"),
    (r"^ADP Non-Farm Employment Change", "Занятость ADP", "ADP就业人数变化", "التغير في وظائف القطاع الخاص (ADP)"),
    (r"^Unemployment Rate", "Уровень безработицы", "失业率", "معدل البطالة"),
    (r"^Unemployment Claims", "Заявки на пособие по безработице", "初请失业金人数", "طلبات إعانة البطالة"),
    (r"^Average Hourly Earnings m/m", "Средняя почасовая зарплата, м/м", "平均时薪月率", "متوسط الأجر في الساعة (شهري)"),
    (r"^Federal Funds Rate", "Решение ФРС по ставке", "美联储利率决议", "قرار الاحتياطي الفيدرالي بشأن الفائدة"),
    (r"^FOMC Statement", "Заявление ФРС", "美联储政策声明", "بيان الاحتياطي الفيدرالي"),
    (r"^FOMC Press Conference", "Пресс-конференция ФРС", "美联储新闻发布会", "المؤتمر الصحفي للاحتياطي الفيدرالي"),
    (r"^FOMC Meeting Minutes", "Протокол заседания ФРС", "美联储会议纪要", "محضر اجتماع الاحتياطي الفيدرالي"),
    (r"^FOMC Economic Projections", "Прогнозы ФРС", "美联储经济预测", "التوقعات الاقتصادية للاحتياطي الفيدرالي"),
    (r"^Fed Chair (\w+) Speaks", r"Выступление главы ФРС (\1)", r"美联储主席\1讲话", r"كلمة رئيس الاحتياطي الفيدرالي (\1)"),
    (r"^Main Refinancing Rate", "Решение ЕЦБ по ставке", "欧洲央行利率决议", "قرار البنك المركزي الأوروبي بشأن الفائدة"),
    (r"^ECB Press Conference", "Пресс-конференция ЕЦБ", "欧洲央行新闻发布会", "المؤتمر الصحفي للبنك المركزي الأوروبي"),
    (r"^ECB President (\w+) Speaks", r"Выступление главы ЕЦБ (\1)", r"欧洲央行行长\1讲话", r"كلمة رئيس البنك المركزي الأوروبي (\1)"),
    (r"^Official Bank Rate", "Решение Банка Англии по ставке", "英国央行利率决议", "قرار بنك إنجلترا بشأن الفائدة"),
    (r"^BOJ Policy Rate", "Решение Банка Японии по ставке", "日本央行利率决议", "قرار بنك اليابان بشأن الفائدة"),
    (r"^Advance GDP q/q", "ВВП, предв. оценка, кв/кв", "GDP季率初值", "الناتج المحلي الإجمالي، قراءة أولية (فصلي)"),
    (r"^Prelim GDP q/q", "ВВП, предв. оценка, кв/кв", "GDP季率初值", "الناتج المحلي الإجمالي، قراءة أولية (فصلي)"),
    (r"^Final GDP q/q", "ВВП, финальная оценка, кв/кв", "GDP季率终值", "الناتج المحلي الإجمالي، قراءة نهائية (فصلي)"),
    (r"^GDP q/q", "ВВП, кв/кв", "GDP季率", "الناتج المحلي الإجمالي (فصلي)"),
    (r"^GDP m/m", "ВВП, м/м", "GDP月率", "الناتج المحلي الإجمالي (شهري)"),
    (r"^Core Retail Sales m/m", "Базовые розничные продажи, м/м", "核心零售销售月率", "مبيعات التجزئة الأساسية (شهري)"),
    (r"^Retail Sales m/m", "Розничные продажи, м/м", "零售销售月率", "مبيعات التجزئة (شهري)"),
    (r"^ISM Manufacturing PMI", "Деловая активность в промышленности (ISM)", "ISM制造业PMI", "مؤشر مديري المشتريات الصناعي (ISM)"),
    (r"^ISM Services PMI", "Деловая активность в услугах (ISM)", "ISM服务业PMI", "مؤشر مديري المشتريات للخدمات (ISM)"),
    (r"^JOLTS Job Openings", "Вакансии JOLTS", "JOLTS职位空缺", "الوظائف الشاغرة (JOLTS)"),
    (r"^Prelim UoM Consumer Sentiment", "Потребительские настроения (Мичиган)", "密歇根大学消费者信心指数初值", "ثقة المستهلك لجامعة ميشيغان (أولية)"),
    (r"^Prelim UoM Inflation Expectations", "Инфляционные ожидания (Мичиган)", "密歇根大学通胀预期初值", "توقعات التضخم لجامعة ميشيغان (أولية)"),
    (r"^Crude Oil Inventories", "Запасы нефти в США", "美国原油库存", "مخزونات النفط الخام الأمريكية"),
    (r"^Trade Balance", "Торговый баланс", "贸易差额", "الميزان التجاري"),
    (r"^UoM Consumer Sentiment", "Потребительские настроения (Мичиган)", "密歇根大学消费者信心指数", "ثقة المستهلك لجامعة ميشيغان"),
    (r"^UoM Inflation Expectations", "Инфляционные ожидания (Мичиган)", "密歇根大学通胀预期", "توقعات التضخم لجامعة ميشيغان"),
    (r"^Manufacturing PMI", "Деловая активность в промышленности (PMI)", "制造业PMI", "مؤشر مديري المشتريات الصناعي"),
    (r"^Services PMI", "Деловая активность в услугах (PMI)", "服务业PMI", "مؤشر مديري المشتريات للخدمات"),
    (r"^Composite PMI", "Композитный индекс PMI", "综合PMI", "مؤشر مديري المشتريات المركب"),
    (r"^Empire State Manufacturing Index", "Промышленный индекс ФРБ Нью-Йорка", "纽约联储制造业指数", "مؤشر التصنيع في ولاية نيويورك"),
    (r"^Philly Fed Manufacturing Index", "Промышленный индекс ФРБ Филадельфии", "费城联储制造业指数", "مؤشر التصنيع للاحتياطي الفيدرالي في فيلادلفيا"),
    (r"^Industrial Production m/m", "Промышленное производство, м/м", "工业产出月率", "الإنتاج الصناعي (شهري)"),
    (r"^Industrial Production y/y", "Промышленное производство, г/г", "工业产出年率", "الإنتاج الصناعي (سنوي)"),
    (r"^Building Permits", "Разрешения на строительство", "营建许可", "تصاريح البناء"),
    (r"^Housing Starts", "Закладки новых домов", "新屋开工", "بدء إنشاء المساكن"),
    (r"^Existing Home Sales", "Продажи жилья на вторичном рынке", "成屋销售", "مبيعات المنازل القائمة"),
    (r"^New Home Sales", "Продажи новых домов", "新屋销售", "مبيعات المنازل الجديدة"),
    (r"^Pending Home Sales m/m", "Незавершённые сделки с жильём, м/м", "成屋签约销售月率", "مبيعات المنازل المعلقة (شهري)"),
    (r"^CB Consumer Confidence", "Доверие потребителей (Conference Board)", "谘商会消费者信心指数", "ثقة المستهلك (كونفرنس بورد)"),
    (r"^Core Durable Goods Orders m/m", "Базовые заказы товаров длительного пользования, м/м", "核心耐用品订单月率", "طلبيات السلع المعمرة الأساسية (شهري)"),
    (r"^Durable Goods Orders m/m", "Заказы товаров длительного пользования, м/м", "耐用品订单月率", "طلبيات السلع المعمرة (شهري)"),
    (r"^Core PCE Price Index y/y", "Базовый индекс PCE, г/г", "核心PCE物价指数年率", "مؤشر نفقات الاستهلاك الشخصي الأساسي (سنوي)"),
    (r"^PCE Price Index m/m", "Индекс цен PCE, м/м", "PCE物价指数月率", "مؤشر نفقات الاستهلاك الشخصي (شهري)"),
    (r"^PCE Price Index y/y", "Индекс цен PCE, г/г", "PCE物价指数年率", "مؤشر نفقات الاستهلاك الشخصي (سنوي)"),
    (r"^Personal Income m/m", "Личные доходы, м/м", "个人收入月率", "الدخل الشخصي (شهري)"),
    (r"^Personal Spending m/m", "Личные расходы, м/м", "个人支出月率", "الإنفاق الشخصي (شهري)"),
    (r"^Employment Cost Index q/q", "Индекс стоимости рабочей силы, кв/кв", "就业成本指数季率", "مؤشر تكلفة التوظيف (فصلي)"),
    (r"^Natural Gas Storage", "Запасы природного газа в США", "美国天然气库存", "مخزونات الغاز الطبيعي الأمريكية"),
    (r"^GDP Price Index q/q", "Дефлятор ВВП, кв/кв", "GDP平减指数季率", "مؤشر أسعار الناتج المحلي الإجمالي (فصلي)"),
    (r"^Retail Sales y/y", "Розничные продажи, г/г", "零售销售年率", "مبيعات التجزئة (سنوي)"),
    (r"^Claimant Count Change", "Изменение числа получателей пособия по безработице", "失业金申请人数变化", "التغير في عدد طالبي إعانة البطالة"),
    (r"^Average Earnings Index 3m/y", "Средний заработок, 3 мес. г/г", "平均薪资指数（三个月年率）", "مؤشر متوسط الأجور (3 أشهر، سنوي)"),
    (r"^Employment Change", "Изменение занятости", "就业人数变化", "التغير في التوظيف"),
    (r"^ZEW Economic Sentiment", "Индекс экономических настроений ZEW", "ZEW经济景气指数", "مؤشر الثقة الاقتصادية ZEW"),
    (r"^ifo Business Climate", "Индекс делового климата Ifo", "Ifo商业景气指数", "مؤشر مناخ الأعمال Ifo"),
    (r"^Cash Rate", "Решение Резервного банка Австралии по ставке", "澳洲联储利率决议", "قرار بنك الاحتياطي الأسترالي بشأن الفائدة"),
    (r"^Official Cash Rate", "Решение Резервного банка Новой Зеландии по ставке", "新西兰联储利率决议", "قرار بنك الاحتياطي النيوزيلندي بشأن الفائدة"),
    (r"^Overnight Rate", "Решение Банка Канады по ставке", "加拿大央行利率决议", "قرار بنك كندا بشأن الفائدة"),
    (r"^SNB Policy Rate", "Решение Швейцарского нацбанка по ставке", "瑞士央行利率决议", "قرار البنك الوطني السويسري بشأن الفائدة"),
    (r"^Tokyo Core CPI y/y", "Базовая инфляция в Токио, г/г", "东京核心CPI年率", "مؤشر أسعار المستهلكين الأساسي في طوكيو (سنوي)"),
    (r"^National Core CPI y/y", "Базовая инфляция в Японии, г/г", "全国核心CPI年率", "مؤشر أسعار المستهلكين الأساسي في اليابان (سنوي)"),
    (r"^BOJ Press Conference", "Пресс-конференция Банка Японии", "日本央行新闻发布会", "المؤتمر الصحفي لبنك اليابان"),
    (r"^MPC Official Bank Rate Votes", "Голосование Банка Англии по ставке", "英国央行利率投票结果", "تصويت بنك إنجلترا على الفائدة"),
    (r"^Beige Book", "«Бежевая книга» ФРС", "美联储褐皮书", "الكتاب البيج للاحتياطي الفيدرالي"),
    (r"^FOMC Member (\w+) Speaks", r"Выступление члена FOMC (\1)", r"FOMC委员\1讲话", r"كلمة عضو لجنة السوق المفتوحة (\1)"),
    (r"^BOE Gov (\w+) Speaks", r"Выступление главы Банка Англии (\1)", r"英国央行行长\1讲话", r"كلمة محافظ بنك إنجلترا (\1)"),
    (r"^BOJ Gov (\w+) Speaks", r"Выступление главы Банка Японии (\1)", r"日本央行行长\1讲话", r"كلمة محافظ بنك اليابان (\1)"),
    (r"^RBA Gov (\w+) Speaks", r"Выступление главы РБА (\1)", r"澳洲联储主席\1讲话", r"كلمة محافظ بنك الاحتياطي الأسترالي (\1)"),
    (r"^BOC Gov (\w+) Speaks", r"Выступление главы Банка Канады (\1)", r"加拿大央行行长\1讲话", r"كلمة محافظ بنك كندا (\1)"),
]
_PREFIX = [("German ", "Германия: ", "德国", "ألمانيا: "), ("French ", "Франция: ", "法国", "فرنسا: "),
           ("Italian ", "Италия: ", "意大利", "إيطاليا: "), ("Spanish ", "Испания: ", "西班牙", "إسبانيا: ")]
_QUAL = [("Flash ", ", предв.", "初值", " (أولية)"), ("Prelim ", ", предв.", "初值", " (أولية)"),
         ("Advance ", ", предв.", "初值", " (أولية)"), ("Final ", ", оконч.", "终值", " (نهائية)"),
         ("Revised ", ", уточн.", "修正值", " (معدلة)")]


def fetch_events(timeout=15):
    req = urllib.request.Request(URL, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = json.loads(r.read().decode("utf-8"))
    out = []
    for e in raw:
        try:
            ts = datetime.fromisoformat(e["date"]).astimezone(timezone.utc)
        except (KeyError, ValueError):
            continue
        out.append({
            "title": (e.get("title") or "").strip(),
            "country": (e.get("country") or "").strip().upper(),
            "ts": ts.isoformat(),
            "impact": (e.get("impact") or "").strip(),
            "forecast": (e.get("forecast") or "").strip(),
            "previous": (e.get("previous") or "").strip(),
        })
    return out


def get_events(st, now, countries, impacts=("High",)):
    cal = st.setdefault("calendar", {"fetched": "", "events": []})
    stale = not cal["fetched"] or \
        datetime.fromisoformat(cal["fetched"]) < now - timedelta(hours=CACHE_HOURS)
    if cal["fetched"] and datetime.fromisoformat(cal["fetched"]).isocalendar()[1] != now.isocalendar()[1]:
        stale = True
    if stale:
        try:
            cal["events"] = fetch_events()
            cal["fetched"] = now.isoformat()
        except Exception as e:
            print(f"  ! calendar unavailable: {type(e).__name__}: {e}")
            if not cal["fetched"]:
                cal["fetched"] = (now - timedelta(hours=CACHE_HOURS - 1)).isoformat()
    return [e for e in cal["events"]
            if e["impact"] in impacts and (e["country"] in countries or e["country"] == "ALL")]


def event_id(e):
    return f"{e['country']}|{e['ts']}|{e['title']}"


_COL = {"ru": 1, "zh": 2, "ar": 3}


def known_name(e, lang):
    col = _COL.get(lang)
    if not col:
        return None
    return _known(e["title"].strip(), col)


def _known(t, col):
    for row in NAMES:
        if re.search(row[0], t):
            return re.sub(row[0], row[col], t).strip()
    for p in _PREFIX:
        if t.startswith(p[0]):
            n = _known(t[len(p[0]):], col)
            return p[col] + n if n else None
    for q in _QUAL:
        if t.startswith(q[0]):
            n = _known(t[len(q[0]):], col)
            return n + q[col] if n else None
    return None


def ru_name(e, translate=None):
    return xl_name(e, "ru", translate)


def xl_name(e, lang, translate=None):
    name = known_name(e, lang)
    if name:
        return name
    if translate:
        tr = translate(e["title"], lang)
        if tr:
            return tr
    return e["title"]


def event_name(e, lang="en", translate=None):
    return xl_name(e, lang, translate) if lang in _COL else e["title"]


_FP = {"en": ("fcst ", "prev "), "ru": ("прогноз ", "пред. "), "zh": ("预期 ", "前值 "), "ar": ("المتوقع ", "السابق ")}
_VERDICT = {"en": ("as expected", "above forecast", "below forecast"),
            "ru": ("как ожидали", "выше прогноза", "ниже прогноза"),
            "zh": ("符合预期", "高于预期", "低于预期"),
            "ar": ("كما كان متوقعًا", "أعلى من المتوقع", "أقل من المتوقع")}


def _fp(e, lang):
    fc, pv = _FP.get(lang, _FP["en"])
    extra = []
    if e.get("forecast"):
        extra.append(fc + _esc(e["forecast"]))
    if e.get("previous"):
        extra.append(pv + _esc(e["previous"]))
    return extra


def fmt_event(e, lang="en", translate=None, with_time=True):
    t_msk = datetime.fromisoformat(e["ts"]).astimezone(MSK)
    flag = FLAGS.get(e["country"], "🏳")
    s = (f"<b>{t_msk:%H:%M}</b> " if with_time else "") + f"{flag} {_esc(event_name(e, lang, translate))}"
    extra = _fp(e, lang)
    if extra:
        s += f" <i>({', '.join(extra)})</i>"
    return s


def fmt_released(e, actual, lang="en", translate=None):
    extra = _fp(e, lang)
    v = verdict(actual, e.get("forecast"), lang)
    return (f"{FLAGS.get(e['country'], '')} {_esc(event_name(e, lang, translate))}: <b>{_esc(actual)}</b>"
            + (f" <i>({', '.join(extra)})</i>" if extra else "") + (f" — {v}" if v else ""))


def _esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def events_between(events, start, end):
    res = [e for e in events if start <= datetime.fromisoformat(e["ts"]) < end]
    res.sort(key=lambda e: e["ts"])
    return res


# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
FRED_URL = "https://api.stlouisfed.org/fred/series/observations"

FRED_MAP = [
    (r"^CPI m/m", "CPIAUCSL", "pch", "pct"),
    (r"^CPI y/y", "CPIAUCSL", "pc1", "pct"),
    (r"^Core CPI m/m", "CPILFESL", "pch", "pct"),
    (r"^Core CPI y/y", "CPILFESL", "pc1", "pct"),
    (r"^Core PCE Price Index m/m", "PCEPILFE", "pch", "pct"),
    (r"^PPI m/m", "PPIFIS", "pch", "pct"),
    (r"^Core PPI m/m", "PPIFES", "pch", "pct"),
    (r"^Non-Farm Employment Change", "PAYEMS", "chg", "k"),
    (r"^Unemployment Rate", "UNRATE", "lin", "pct"),
    (r"^Unemployment Claims", "ICSA", "lin", "k_raw"),
    (r"^Average Hourly Earnings m/m", "CES0500000003", "pch", "pct"),
    (r"^Retail Sales m/m", "RSAFS", "pch", "pct"),
    (r"^Core Retail Sales m/m", "RSFSXMV", "pch", "pct"),
    (r"^(Advance|Prelim|Final) GDP q/q", "A191RL1Q225SBEA", "lin", "pct"),
    (r"^Federal Funds Rate", "DFEDTARU", "lin", "pct"),
]


def fred_spec(e):
    if e.get("country") != "USD":
        return None
    for rx, series, units, fmt in FRED_MAP:
        if re.search(rx, e["title"]):
            return series, units, fmt
    return None


def _fmt_actual(v, fmt):
    if fmt == "k":
        return f"{round(v):.0f}K"
    if fmt == "k_raw":
        return f"{round(v / 1000):.0f}K"
    if fmt == "pct":
        return f"{v:.1f}%"
    return f"{v:g}"


def fetch_actual(e, key, timeout=15):
    spec = fred_spec(e)
    if not spec or not key:
        return None
    series, units, fmt = spec
    q = urllib.parse.urlencode({"series_id": series, "api_key": key, "file_type": "json",
                                "units": units, "sort_order": "desc", "limit": 1})
    req = urllib.request.Request(f"{FRED_URL}?{q}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        obs = json.loads(r.read().decode("utf-8")).get("observations") or []
    if not obs or obs[0].get("value") in (None, "", "."):
        return None
    ev_day = (datetime.fromisoformat(e["ts"]) - timedelta(hours=5)).date().isoformat()
    if obs[0].get("realtime_start", "") < ev_day:
        return None
    return _fmt_actual(float(obs[0]["value"]), fmt)


def _num(s):
    m = re.search(r"-?\d+(?:\.\d+)?", (s or "").replace(",", "."))
    if not m:
        return None
    return float(m.group())


def verdict(actual, forecast, lang="en"):
    a, f = _num(actual), _num(forecast)
    if a is None or f is None:
        return ""
    same, above, below = _VERDICT.get(lang, _VERDICT["en"])
    if abs(a - f) < 1e-9:
        return same
    return above if a > f else below
