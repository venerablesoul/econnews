from __future__ import annotations

import html
import json
import os
import re
import urllib.request
from datetime import datetime, timedelta, timezone

import i18n

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "docs", "govc.json")
API = "https://api.usaspending.gov/api/v2/search/spending_by_transaction/"
AWARD_URL = "https://www.usaspending.gov/award/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
MIN_AMOUNT = 10_000_000
DAYS = 45
PAGE = 100
MAX_PAGES = 15
FIELDS = ["Award ID", "Mod", "Recipient Name", "Action Date", "Transaction Amount", "Awarding Agency",
          "Awarding Sub Agency", "Award Type", "Transaction Description", "generated_internal_id", "NAICS", "PSC"]

LISTED = [
    (r"\bLOCKHEED\b|\bSIKORSKY\b", "LMT"),
    (r"\bRAYTHEON\b|\bRTX\b|PRATT (&|AND) WHITNEY|COLLINS AEROSPACE|ROCKWELL COLLINS", "RTX"),
    (r"GENERAL DYNAMICS|ELECTRIC BOAT|BATH IRON WORKS|GULFSTREAM AEROSPACE|NATIONAL STEEL AND SHIPBUILDING", "GD"),
    (r"NORTHROP GRUMMAN", "NOC"),
    (r"\bBOEING\b", "BA"),
    (r"\bL3HARRIS\b|\bL-3 COMMUNICATIONS\b|\bHARRIS CORPORATION\b|AEROJET ROCKETDYNE", "LHX"),
    (r"HUNTINGTON INGALLS|NEWPORT NEWS SHIPBUILDING|INGALLS SHIPBUILDING", "HII"),
    (r"\bLEIDOS\b", "LDOS"),
    (r"BOOZ ALLEN", "BAH"),
    (r"SCIENCE APPLICATIONS INTERNATIONAL", "SAIC"),
    (r"\bCACI\b", "CACI"),
    (r"\bPARSONS (CORPORATION|GOVERNMENT|GOV)", "PSN"),
    (r"^KBR\b|\bKBR (INC|WYLE|SERVICES|GOVERNMENT)", "KBR"),
    (r"\bAMENTUM\b", "AMTM"),
    (r"\bJACOBS (TECHNOLOGY|ENGINEERING|SOLUTIONS|GOVERNMENT)", "J"),
    (r"\bFLUOR\b", "FLR"),
    (r"\bBWX\b|\bBWXT\b", "BWXT"),
    (r"\bHONEYWELL\b", "HON"),
    (r"\bGE AEROSPACE\b|\bGENERAL ELECTRIC\b", "GE"),
    (r"\bPALANTIR\b", "PLTR"),
    (r"\bORACLE\b", "ORCL"),
    (r"\bMICROSOFT\b", "MSFT"),
    (r"AMAZON WEB SERVICES|\bAMAZON\.COM\b", "AMZN"),
    (r"\bGOOGLE\b", "GOOGL"),
    (r"INTERNATIONAL BUSINESS MACHINES", "IBM"),
    (r"\bDELL (FEDERAL|TECHNOLOGIES|MARKETING)", "DELL"),
    (r"\bACCENTURE\b", "ACN"),
    (r"\bMCKESSON\b", "MCK"),
    (r"CARDINAL HEALTH", "CAH"),
    (r"HEALTH NET FEDERAL", "CNC"),
    (r"\bHUMANA\b", "HUM"),
    (r"\bOPTUM\b|UNITEDHEALTH", "UNH"),
    (r"\bPFIZER\b", "PFE"),
    (r"\bMODERNA", "MRNA"),
    (r"\bTEXTRON\b|BELL TEXTRON|BELL HELICOPTER", "TXT"),
    (r"\bTRANSDIGM\b", "TDG"),
    (r"\bKRATOS\b", "KTOS"),
    (r"\bAEROVIRONMENT\b", "AVAV"),
    (r"\bROCKET LAB\b", "RKLB"),
    (r"MERCURY SYSTEMS", "MRCY"),
    (r"\bGEO GROUP\b|\bTHE GEO GROUP\b", "GEO"),
    (r"\bCORECIVIC\b", "CXW"),
    (r"\bV2X\b|\bVECTRUS\b|VERTEX AEROSPACE", "VVX"),
    (r"CURTISS[- ]WRIGHT", "CW"),
    (r"LEONARDO DRS|\bDRS (NETWORK|SUSTAINMENT|LAUREL|SYSTEMS)", "DRS"),
    (r"\bOSHKOSH\b", "OSK"),
    (r"SPACE EXPLORATION TECHNOLOGIES|\bSPACEX\b", "SPCX"),
    (r"MOTOROLA SOLUTIONS", "MSI"),
    (r"\bAXON ENTERPRISE\b", "AXON"),
    (r"\bMAXIMUS\b", "MMS"),
    (r"\bICF (INCORPORATED|INTERNATIONAL)", "ICF"),
    (r"\bAT&T\b|\bAT & T\b", "T"),
    (r"\bVERIZON\b", "VZ"),
    (r"\bGILEAD\b", "GILD"),
    (r"\bMERCK SHARP\b|\bMERCK & CO", "MRK"),
    (r"JOHNSON & JOHNSON|\bJANSSEN\b", "JNJ"),
    (r"\bABBOTT LABORATORIES\b", "ABT"),
    (r"\bELI LILLY\b", "LLY"),
    (r"\bCATERPILLAR\b", "CAT"),
    (r"\bCUMMINS\b", "CMI"),
    (r"\bDEERE\b", "DE"),
    (r"\bTYLER TECHNOLOGIES\b", "TYL"),
    (r"\bCISCO\b", "CSCO"),
    (r"\bHEWLETT PACKARD ENTERPRISE\b", "HPE"),
]
_LISTED = [(re.compile(rx), tk) for rx, tk in LISTED]


def ticker_of(name):
    n = re.sub(r"\s+", " ", str(name or "").upper()).strip()
    if not n:
        return None
    for rx, tk in _LISTED:
        if rx.search(n):
            return tk
    return None


def _post(body, timeout=60):
    req = urllib.request.Request(API, data=json.dumps(body).encode(), method="POST",
                                 headers={"User-Agent": UA, "Content-Type": "application/json", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x else None


def _code(v):
    if isinstance(v, dict):
        return str(v.get("code") or "").strip()
    return str(v or "").strip()


def _text(v, n):
    s = re.sub(r"\s+", " ", str(v or "")).strip()
    return s[:n]


def clean(r):
    a = _num(r.get("Transaction Amount"))
    d = str(r.get("Action Date") or "")[:10]
    who = _text(r.get("Recipient Name"), 120)
    if a is None or not re.match(r"^\d{4}-\d\d-\d\d$", d) or not who:
        return None
    out = {"d": d, "a": round(a, 2), "r": who, "ag": _text(r.get("Awarding Agency"), 80), "sub": _text(r.get("Awarding Sub Agency"), 100),
           "id": _text(r.get("Award ID"), 60), "mod": _text(r.get("Mod"), 20), "type": _text(r.get("Award Type"), 60),
           "desc": _text(r.get("Transaction Description"), 280)}
    tk = ticker_of(who)
    if tk:
        out["tk"] = tk
    u = _text(r.get("generated_internal_id"), 160)
    if re.match(r"^[A-Z0-9_\-.]+$", u):
        out["u"] = u
    n, p = _code(r.get("NAICS")), _code(r.get("PSC"))
    if n:
        out["naics"] = n[:8]
    if p:
        out["psc"] = p[:8]
    return out


def key_of(x):
    return "|".join(str(x.get(k) or "") for k in ("id", "mod", "d", "a", "r"))


def fetch(now, post=_post, days=DAYS, min_amount=MIN_AMOUNT, max_pages=MAX_PAGES):
    end = now.date()
    start = end - timedelta(days=days)
    out, seen = [], set()
    for page in range(1, max_pages + 1):
        body = {"filters": {"award_type_codes": ["A", "B", "C", "D"],
                            "time_period": [{"start_date": start.isoformat(), "end_date": end.isoformat()}]},
                "fields": FIELDS, "page": page, "limit": PAGE, "sort": "Transaction Amount", "order": "desc"}
        d = post(body)
        rows = (d or {}).get("results") or []
        low = False
        for r in rows:
            x = clean(r)
            if not x:
                continue
            if x["a"] < min_amount:
                low = True
                break
            k = key_of(x)
            if k not in seen:
                seen.add(k)
                out.append(x)
        meta = (d or {}).get("page_metadata") or {}
        if low or not rows or not meta.get("hasNext"):
            break
    out.sort(key=lambda x: (x["d"], x["a"]), reverse=True)
    return out


def build(now=None, path=OUT, post=_post, max_age_h=1.0):
    now = now or datetime.now(timezone.utc)
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except (FileNotFoundError, ValueError):
        old = {}
    if old.get("updated", "") > (now - timedelta(hours=max_age_h)).isoformat():
        return 0
    try:
        rows = fetch(now, post=post)
    except Exception as e:
        print(f"  ! USAspending: {type(e).__name__}: {e}"[:200])
        return 0
    if not rows:
        return 0
    data = {"updated": now.isoformat(), "source": "USAspending.gov · FPDS", "days": DAYS, "min": MIN_AMOUNT,
            "from": (now.date() - timedelta(days=DAYS)).isoformat(), "to": now.date().isoformat(), "actions": rows}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return len(rows)


S = {
    "head": {"en": "🏛 <b>US government contracts</b>", "ru": "🏛 <b>Госконтракты США</b>",
             "zh": "🏛 <b>美国政府合同</b>", "ar": "🏛 <b>عقود الحكومة الأمريكية</b>"},
    "row": {"en": "{amt} · <b>{who}</b>{tk}\n{agency} · {date}"},
    "link": {"en": "award", "ru": "контракт", "zh": "合同", "ar": "العقد"},
}


def _t(lang, key, **kw):
    v = S[key].get(i18n.norm_lang(lang)) or S[key]["en"]
    return v.format(**kw) if kw else v


def money(v, lang):
    a = abs(v)
    for lim, unit in i18n.units(lang):
        if a >= lim:
            n = a / lim
            s = f"{n:,.2f}" if n < 10 else f"{n:,.1f}" if n < 100 else f"{n:,.0f}"
            if lang == "ru":
                s = s.replace(",", " ").replace(".", ",")
            return ("−" if v < 0 else "") + "$" + s + unit
    return ("−" if v < 0 else "") + f"${a:,.0f}"


def _date(d, lang):
    try:
        x = datetime.strptime(d, "%Y-%m-%d")
    except ValueError:
        return d
    if lang == "zh":
        return f"{x.month}月{x.day}日"
    return f"{x.day} {i18n.month(lang, x.month)}"


def alerts(st, data, min_any=500e6, min_listed=100e6, limit=6):
    rows = (data or {}).get("actions") or []
    sent = st.get("govc_sent")
    first = not isinstance(sent, list)
    sent = [] if first else sent
    have = set(sent)
    new = []
    for x in rows:
        k = key_of(x)
        if k in have:
            continue
        if x["a"] >= min_any or (x.get("tk") and x["a"] >= min_listed):
            new.append(x)
            sent.append(k)
            have.add(k)
    st["govc_sent"] = sent[-600:]
    if first:
        return []
    new.sort(key=lambda x: -x["a"])
    return new[:limit]


def messages(items, lang="en"):
    if not items:
        return []
    blocks = []
    for x in items:
        tk = f" <code>{html.escape(x['tk'])}</code>" if x.get("tk") else ""
        ag = x.get("sub") or x.get("ag") or ""
        line = _t(lang, "row", amt=money(x["a"], lang), who=html.escape(x["r"]), tk=tk, agency=html.escape(ag), date=_date(x["d"], lang))
        if x.get("desc"):
            line += "\n<i>" + html.escape(x["desc"][:200]) + "</i>"
        if x.get("u"):
            line += f' · <a href="{AWARD_URL}{html.escape(x["u"])}">{_t(lang, "link")}</a>'
        blocks.append(line)
    return [_t(lang, "head") + "\n\n" + "\n\n".join(blocks)]
