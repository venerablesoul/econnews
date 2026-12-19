from __future__ import annotations

import html
import json
import os
from datetime import datetime, timedelta, timezone

import i18n

HERE = os.path.dirname(os.path.abspath(__file__))
STOCKS = os.path.join(HERE, "docs", "stocks.json")

S = {
    "head": {"en": "🔔 <b>Wall Street close</b> · {d}", "ru": "🔔 <b>Закрытие Уолл-стрит</b> · {d}",
             "zh": "🔔 <b>华尔街收盘</b> · {d}", "ar": "🔔 <b>إغلاق وول ستريت</b> · {d}"},
    "up": {"en": "📈 <b>Leaders</b>", "ru": "📈 <b>Лидеры роста</b>", "zh": "📈 <b>领涨</b>", "ar": "📈 <b>الأكثر ارتفاعًا</b>"},
    "down": {"en": "📉 <b>Laggards</b>", "ru": "📉 <b>Лидеры падения</b>", "zh": "📉 <b>领跌</b>", "ar": "📉 <b>الأكثر انخفاضًا</b>"},
    "sectors": {"en": "🧭 <b>Sectors</b>", "ru": "🧭 <b>Секторы</b>", "zh": "🧭 <b>板块</b>", "ar": "🧭 <b>القطاعات</b>"},
    "news": {"en": "📰 <b>What moved markets</b>", "ru": "📰 <b>Что двигало рынок</b>", "zh": "📰 <b>市场驱动因素</b>", "ar": "📰 <b>ما حرّك الأسواق</b>"},
    "ai": {"en": "🤖 <i>{t}</i>"},
    "bp": {"en": "{v} bp", "ru": "{v} б.п.", "zh": "{v}个基点", "ar": "{v} نقطة أساس"},
}
NAMES = {
    "S&P": ["S&P 500", "S&P 500", "标普500", "S&P 500"], "Nasdaq": ["Nasdaq", "Nasdaq", "纳斯达克", "ناسداك"],
    "DJI": ["Dow", "Dow Jones", "道琼斯", "داو جونز"], "RTY": ["Russell 2000", "Russell 2000", "罗素2000", "راسل 2000"],
    "VIX": ["VIX", "VIX", "VIX", "VIX"], "UST10": ["UST 10Y", "UST 10 лет", "10年期美债", "عائد 10 سنوات"],
    "DXY": ["DXY", "DXY", "美元指数", "مؤشر الدولار"], "WTI": ["WTI", "WTI", "WTI原油", "خام غرب تكساس"],
    "Brent": ["Brent", "Brent", "布伦特", "برنت"], "Золото": ["Gold", "Золото", "黄金", "الذهب"],
    "BTC": ["Bitcoin", "Биткоин", "比特币", "بيتكوين"],
}
LINES = (("S&P", "Nasdaq", "DJI", "RTY"), ("VIX", "UST10", "DXY"), ("WTI", "Brent", "Золото", "BTC"))
SECTORS = {
    "Communication": ["Communication", "Связь", "通信服务", "الاتصالات"],
    "Consumer Discretionary": ["Consumer discretionary", "Потребительские товары", "非必需消费品", "السلع الكمالية"],
    "Consumer Staples": ["Consumer staples", "Товары первой необходимости", "必需消费品", "السلع الأساسية"],
    "Energy": ["Energy", "Энергетика", "能源", "الطاقة"], "Financials": ["Financials", "Финансы", "金融", "المالية"],
    "Health Care": ["Health care", "Здравоохранение", "医疗保健", "الرعاية الصحية"], "Industrials": ["Industrials", "Промышленность", "工业", "الصناعة"],
    "Materials": ["Materials", "Сырьё и материалы", "原材料", "المواد"], "Real Estate": ["Real estate", "Недвижимость", "房地产", "العقارات"],
    "Technology": ["Technology", "Технологии", "信息技术", "التكنولوجيا"], "Utilities": ["Utilities", "Коммунальные услуги", "公用事业", "المرافق"],
}
LI = {"en": 0, "ru": 1, "zh": 2, "ar": 3}


def t(lang, key, **kw):
    v = S[key].get(lang) or S[key]["en"]
    return v.format(**kw) if kw else v


def et_of(dt):
    try:
        from zoneinfo import ZoneInfo
        return dt.astimezone(ZoneInfo("America/New_York"))
    except Exception:
        return dt - timedelta(hours=5)


def num(v, lang, nd):
    s = f"{v:,.{nd}f}"
    return s.replace(",", " ").replace(".", ",") if lang == "ru" else s


def pct(v, lang, nd=2):
    if v is None:
        return "—"
    return ("+" if v > 0 else "−" if v < 0 else "") + num(abs(v), lang, nd) + "%"


def session(q, day):
    pts = [(et_of(ts), v) for ts, v in q.get("series") or [] if v]
    today = [v for ts, v in pts if ts.date() == day]
    before = [v for ts, v in pts if ts.date() < day]
    if not today or not before:
        return None
    return today[-1], before[-1]


def traded(quotes, day):
    for q in quotes or []:
        if q.get("short") == "S&P":
            return session(q, day) is not None
    return False


def market_lines(quotes, day, lang):
    by = {q.get("short"): q for q in quotes or []}
    out, facts = [], []
    for group in LINES:
        parts = []
        for k in group:
            q = by.get(k)
            s = session(q, day) if q else None
            if not s:
                continue
            last, prev = s
            name = NAMES[k][LI.get(lang, 0)]
            if k == "UST10":
                y, y0 = (last / 10, prev / 10) if last > 20 else (last, prev)
                bp = round((y - y0) * 100)
                parts.append(f"{name} {num(y, lang, 2)}% ({'+' if bp > 0 else '−' if bp < 0 else ''}{t(lang, 'bp', v=abs(bp))})")
                facts.append(f"US 10-year yield {y:.2f}% ({bp:+d} bp)")
                continue
            ch = (last / prev - 1) * 100
            nd = q.get("digits", 2)
            parts.append(f"{name} {q.get('prefix', '')}{num(last, lang, nd)} ({pct(ch, lang)})")
            facts.append(f"{NAMES[k][0]} {last:.{nd}f} ({ch:+.2f}%)")
        if parts:
            out.append(" · ".join(parts))
    return out, facts


def movers(stocks, now, n=5):
    rows = []
    for r in (stocks or {}).get("stocks") or []:
        ch, pt = r.get("ch"), r.get("pt") or ""
        if ch is None or pt < (now - timedelta(hours=3)).isoformat():
            continue
        rows.append((r["s"], ch))
    rows.sort(key=lambda x: -x[1])
    return [x for x in rows[:n] if x[1] > 0], [x for x in rows[::-1][:n] if x[1] < 0]


def sectors(stocks):
    out = [(s["sec"], s["ch"]) for s in (stocks or {}).get("sectors") or [] if s.get("ch") is not None]
    out.sort(key=lambda x: -x[1])
    return out


def facts_text(mkt, up, dn, secs, heads):
    rows = list(mkt)
    if up:
        rows.append("Biggest gainers: " + ", ".join(f"{s} {c:+.1f}%" for s, c in up))
    if dn:
        rows.append("Biggest losers: " + ", ".join(f"{s} {c:+.1f}%" for s, c in dn))
    if secs:
        rows.append("Sectors: " + ", ".join(f"{s} {c:+.2f}%" for s, c in secs))
    for h in heads:
        rows.append("Headline: " + h)
    return "\n".join(rows)


def build(now, quotes, recent=(), title_of=None, ai_note=None, stocks_path=STOCKS, n_news=4):
    day = et_of(now).date()
    if not traded(quotes, day):
        return None
    try:
        with open(stocks_path, encoding="utf-8") as f:
            stocks = json.load(f)
    except (OSError, ValueError):
        stocks = {}
    mkt_en, facts = market_lines(quotes, day, "en")
    if not mkt_en:
        return None
    up, dn = movers(stocks, now)
    secs = sectors(stocks)
    start = datetime(day.year, day.month, day.day, tzinfo=timezone.utc) + timedelta(hours=8)
    news = [r for r in recent or [] if r.get("ts", "") >= start.isoformat() and (r.get("score") or 0) >= 3]
    news.sort(key=lambda r: -(r.get("score") or 0))
    news = news[:n_news]
    title_of = title_of or (lambda r, lang: r.get("title_" + lang) or r["title"])
    note = None
    if ai_note:
        try:
            note = ai_note(facts_text(facts, up, dn, secs, [r["title"] for r in news]))
        except Exception as e:
            print(f"  ! AI close note: {type(e).__name__}: {e}"[:200])
            note = None

    def make(lang):
        lang = i18n.norm_lang(lang)
        d = f"{day.month}月{day.day}日" if lang == "zh" else f"{day.day} {i18n.month(lang, day.month)}"
        blocks = [t(lang, "head", d=d) + "\n" + "\n".join(market_lines(quotes, day, lang)[0])]
        if up:
            blocks.append(t(lang, "up") + ": " + " · ".join(f"<code>{html.escape(s)}</code> {pct(c, lang, 1)}" for s, c in up))
        if dn:
            blocks.append(t(lang, "down") + ": " + " · ".join(f"<code>{html.escape(s)}</code> {pct(c, lang, 1)}" for s, c in dn))
        if secs:
            name = lambda s: (SECTORS.get(s) or [s] * 4)[LI.get(lang, 0)]
            blocks.append(t(lang, "sectors") + ": " + " · ".join(f"{html.escape(name(s))} {pct(c, lang, 1)}" for s, c in secs))
        if news:
            items = []
            for k, r in enumerate(news, 1):
                ttl = html.escape(title_of(r, lang))
                items.append(f'{k}. <a href="{html.escape(r["link"])}">{ttl}</a>' if r.get("link") else f"{k}. {ttl}")
            blocks.append(t(lang, "news") + "\n" + "\n".join(items))
        n = (note.get(lang) or note.get("en")) if isinstance(note, dict) else None
        if n:
            blocks.append(t(lang, "ai", t=html.escape(n)))
        return "\n\n".join(blocks)
    return make
