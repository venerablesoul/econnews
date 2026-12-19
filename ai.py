from __future__ import annotations

import json
import os
import re
import urllib.request

API_URL = "https://api.anthropic.com/v1/messages"
DEFAULT_MODEL = "claude-haiku-5-5"

PROMPT = """You are an analyst for a financial terminal. Below are numbered economic news stories (headline and summary).
For each story return an object:
  "i": story number,
  "sum": one short English sentence (up to 160 characters): what happened and why it matters for markets,
  "sum_ru": the same sentence in Russian,
  "sum_zh": the same sentence in simplified Chinese,
  "sum_ar": the same sentence in Arabic,
  "assets": up to 3 assets the story may noticeably move: [{"a": "asset name", "d": "up" or "down"}].
     Names: US stock tickers (AAPL), indices (S&P 500, Nasdaq, MOEX), "Brent", "gold", "USD", "EUR", "RUB",
     "UST 10Y", "bitcoin". If the effect is unclear, an empty list.
Reply with a JSON array ONLY, no explanations.

Stories:
"""


def enabled():
    return bool(os.environ.get("ANTHROPIC_API_KEY", "").strip())


def _call(prompt, key, model, timeout=40, max_tokens=3000):
    body = json.dumps({"model": model, "max_tokens": max_tokens, "temperature": 0,
                       "messages": [{"role": "user", "content": prompt}]}).encode()
    req = urllib.request.Request(API_URL, data=body, headers={
        "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = json.loads(r.read().decode("utf-8"))
    return "".join(b.get("text", "") for b in data.get("content") or [] if b.get("type") == "text")


def parse_answer(text, n):
    m = re.search(r"\[.*\]", text or "", re.S)
    if not m:
        return {}
    try:
        arr = json.loads(m.group(0))
    except ValueError:
        return {}
    out = {}
    for x in arr if isinstance(arr, list) else []:
        if not isinstance(x, dict):
            continue
        try:
            i = int(x.get("i"))
        except (TypeError, ValueError):
            continue
        if not 1 <= i <= n:
            continue
        s = str(x.get("sum") or "").strip()[:220]
        s_ru = str(x.get("sum_ru") or "").strip()[:220]
        more = {k: str(x.get(k) or "").strip()[:220] for k in ("sum_zh", "sum_ar")}
        assets = []
        for a in x.get("assets") or []:
            if isinstance(a, dict) and a.get("a") and a.get("d") in ("up", "down"):
                assets.append({"a": str(a["a"])[:24], "d": a["d"]})
        if s or s_ru:
            out[i] = {"sum": s or s_ru, "sum_ru": s_ru or s, **{k: v for k, v in more.items() if v}, "assets": assets[:3]}
    return out


def annotate(items, limit=8, call=None):
    key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not key and call is None:
        return 0
    todo = [it for it in items if not it.get("ai")][:limit]
    if not todo:
        return 0
    lines = []
    for k, it in enumerate(todo, 1):
        lead = it.get("lead") or ""
        lines.append(f"{k}. {it['title']}" + (f" — {lead[:300]}" if lead else ""))
    model = os.environ.get("AI_MODEL", "").strip() or DEFAULT_MODEL
    try:
        text = (call or _call)(PROMPT + "\n".join(lines), key, model)
    except Exception as e:
        print(f"  ! AI notes: {type(e).__name__}: {e}"[:200])
        return 0
    res = parse_answer(text, len(todo))
    for k, it in enumerate(todo, 1):
        if k in res:
            it["ai"] = res[k]
    return len(res)


BRIEF_PROMPT = """You are an options-market analyst for a financial terminal. Below are today's dealer-positioning estimates
(gamma exposure, the gamma flip, call and put walls, the expected 1-day move) before the US open.
In two short sentences (at most 300 characters in all) say what they imply for today: where support and resistance
from options are, and whether moves are likely damped (positive gamma) or amplified (negative gamma).
Plain facts, no advice to buy or sell. Reply with JSON ONLY:
{"en": "English text", "ru": "the same in Russian", "zh": "the same in simplified Chinese", "ar": "the same in Arabic"}

Numbers:
"""


CLOSE_PROMPT = """You are a markets editor for a financial terminal. Below are today's closing figures for US stocks, rates,
the dollar, commodities and bitcoin, the biggest movers and sectors, and the day's top headlines.
In two short sentences (at most 300 characters in all) say what drove the session: name the main move and the
headline or data that best explains it. Use only the facts given, no forecasts and no advice to buy or sell.
Reply with JSON ONLY:
{"en": "English text", "ru": "the same in Russian", "zh": "the same in simplified Chinese", "ar": "the same in Arabic"}

Facts:
"""


def brief_note(facts, call=None):
    return _note(BRIEF_PROMPT, facts, call)


def close_note(facts, call=None):
    return _note(CLOSE_PROMPT, facts, call)


def _note(prompt, facts, call=None):
    key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not key and call is None:
        return None
    model = os.environ.get("AI_MODEL", "").strip() or DEFAULT_MODEL
    text = (call or _call)(prompt + facts, key, model)
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        return None
    try:
        d = json.loads(m.group(0))
    except ValueError:
        return None
    if not isinstance(d, dict):
        return None
    en, ru = str(d.get("en") or "").strip()[:400], str(d.get("ru") or "").strip()[:400]
    if not (en or ru):
        return None
    out = {"en": en or ru, "ru": ru or en}
    for lang in ("zh", "ar"):
        out[lang] = str(d.get(lang) or "").strip()[:400] or out["en"]
    return out


TR_PROMPT = """Translate these economic news headlines for a financial terminal.
For each numbered headline return {"i": number, "en": English, "ru": Russian, "zh": simplified Chinese, "ar": Arabic}.
Keep tickers, company names, numbers and units exact; a headline already in a language is copied as is.
Reply with a JSON array ONLY, no explanations.

Headlines:
"""


def translate_titles(titles, call=None):
    key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not titles or (not key and call is None):
        return {}
    model = os.environ.get("AI_MODEL", "").strip() or DEFAULT_MODEL
    lines = "\n".join(f"{k}. {' '.join(str(t).split())[:300]}" for k, t in enumerate(titles, 1))
    if call:
        text = call(TR_PROMPT + lines, key, model)
    else:
        text = _call(TR_PROMPT + lines, key, model, timeout=60, max_tokens=4000)
    m = re.search(r"\[.*\]", text or "", re.S)
    if not m:
        return {}
    try:
        arr = json.loads(m.group(0))
    except ValueError:
        return {}
    out = {}
    for x in arr if isinstance(arr, list) else []:
        if not isinstance(x, dict):
            continue
        try:
            i = int(x.get("i"))
        except (TypeError, ValueError):
            continue
        if 1 <= i <= len(titles):
            out[i] = {lang: str(x.get(lang) or "").strip()[:300] for lang in ("en", "ru", "zh", "ar") if str(x.get(lang) or "").strip()}
    return out
