from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "docs", "universe")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
NASDAQ_URL = "https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true&exchange={x}"
SPARK_URL = "https://query1.finance.yahoo.com/v7/finance/spark?symbols={syms}&range=5d&interval=1d"
SPARK_URL2 = "https://query2.finance.yahoo.com/v8/finance/spark?symbols={syms}&range=5d&interval=1d"
GECKO_URL = ("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1"
             "&sparkline=true&price_change_percentage=1h,24h,7d")
US_SYM = re.compile(r"^[A-Z]{1,5}(\.[A-Z])?$")
NOT_STOCK = re.compile(r"\bwarrants?\b|\bzones\b|\brights?$|\bpreferred\b|\bpreference shares?\b|\bnotes? due\b|\bdebentures?\b|\b(?:senior|subordinated|global) notes?\b|"
                       r"\b(?:tangible equity|corporate|stock purchase|equity)\s+units?\b|\bunits?$|\bunits?, each\b|(?<!american )depositary shares? each\b|"
                       r"(?<!american )depositary shares? representing\b", re.I)

WORLD = {
    "DE": ("DAX", "DE", "SAP SIE ALV DTE MBG BMW VOW3 MUV2 BAS BAYN DBK DB1 ADS IFX RWE EOAN HEN3 BEI DHL AIR MTX RHM HNR1 CBK SHL ENR VNA "
                        "MRK FRE P911 PAH3 CON QIA SY1 HEI BNR ZAL DTG SRT3 G1A"),
    "FR": ("CAC 40", "PA", "MC OR RMS TTE SAN AIR SU AI BNP CS SAF EL DG KER RI GLE ACA BN CAP ORA EN HO ENGI VIE SGO STLAP ML PUB DSY LR "
                           "CA AC RNO STMPA TEP ERF URW VIV EDEN"),
    "GB": ("FTSE 100", "L", "AZN SHEL HSBA ULVR BP RIO GSK REL DGE BATS LSEG BARC LLOY NWG RR BA NG CPG GLEN AAL PRU LGEN AV TSCO SSE VOD "
                            "BT-A IMB EXPN HLN RKT STAN III ABF WPP NXT IHG SGE ANTO SMT HLMA BNZL SPX ITRK MNG AUTO RTO SMIN JD KGF "
                            "SBRY MKS PSON INF ADM BKG PSN TW BTRW LAND SGRO UU SVT CNA IAG EZJ WTB ENT FRES AAF HIK CCH DCC WEIR IMI "
                            "MRO HSX ICG HWDN BME CTEC SN LMP"),
    "NL": ("AEX", "AS", "ASML PRX INGA AD HEIA PHIA WKL ASM MT ADYEN NN ABN RAND KPN AKZA DSFIR IMCD EXO BESI UMG"),
    "ES": ("IBEX 35", "MC", "ITX IBE SAN BBVA CABK TEF AENA REP AMS CLNX ELE NTGY ACS SAB BKT GRF RED"),
    "IT": ("FTSE MIB", "MI", "ENEL ISP UCG ENI RACE STLAM G PST SRG TRN MONC PRY LDO MB BAMI TIT CPR"),
    "CH": ("SMI", "SW", "NESN NOVN RO UBSG ZURN CFR ABBN SIKA LONN HOLN GIVN ALC SREN PGHN SLHN GEBN SCMN KNIN LOGN SOON"),
    "DK": ("OMX Copenhagen", "CO", "NOVO-B DSV MAERSK-B ORSTED CARL-B VWS"),
    "SE": ("OMX Stockholm", "ST", "ATCO-A INVE-B VOLV-B ERIC-B HM-B SEB-A SAND"),
    "NO": ("Oslo", "OL", "EQNR DNB NHY TEL"),
    "FI": ("OMX Helsinki", "HE", "NOKIA NDA-FI KNEBV SAMPO UPM"),
    "BE": ("BEL 20", "BR", "ABI KBC UCB ARGX SOLB"),
    "JP": ("Nikkei 225", "T", "7203 6758 8306 6861 9984 8035 9983 6098 4063 9432 8316 8411 7974 6501 4568 8058 8001 8031 6367 7267 6902 "
                              "4502 9433 9434 6954 6981 6594 4519 7741 6273 6702 6503 8766 8053 7011 6857 4661 2914 3382 4543 6301 "
                              "7751 6752 4901 8801 8802 9020 9022 5108 7269 7201 6146 6920 6723 4503 8591 8725 6326 9101 9104 5401"),
    "HK": ("Hang Seng", "HK", "0700 9988 3690 1299 0005 0939 1398 3988 0941 1810 2318 0388 9618 9999 1211 0883 0857 0386 2628 0016 1113 "
                              "0001 0002 0003 0027 1928 2020 2331 0175 2015 9868 9866 1024 9888 9961 0669 0066 0823 0267 2388 "
                              "3968 2269 1093 0981 0992 6862 2382 0288 0291 0960 1109 0688 0762 0728 1088 0285"),
    "CN": ("Shanghai · Shenzhen", "", "600519.SS 300750.SZ 601318.SS 600036.SS 000858.SZ 601398.SS 600900.SS 000333.SZ 002594.SZ "
                                      "601899.SS 600276.SS 300059.SZ 601012.SS 000651.SZ 601857.SS 601288.SS 600030.SS 688981.SS "
                                      "601166.SS 600309.SS"),
    "KR": ("KOSPI", "KS", "005930 000660 373220 207940 005380 000270 068270 005490 035420 051910 006400 035720 105560 055550 012330 "
                          "028260 032830 015760 017670 034730"),
    "TW": ("TAIEX", "TW", "2330 2317 2454 2308 2412 2881 2882 2303 2382 3711 2891 1301 2002 3008 2357"),
    "IN": ("NIFTY 50", "NS", "RELIANCE TCS HDFCBANK ICICIBANK INFY BHARTIARTL SBIN HINDUNILVR ITC LT KOTAKBANK BAJFINANCE HCLTECH "
                             "AXISBANK MARUTI SUNPHARMA ASIANPAINT TITAN ULTRACEMCO WIPRO NTPC ONGC POWERGRID M&M TATASTEEL "
                             "ADANIENT ADANIPORTS NESTLEIND BAJAJFINSV COALINDIA JSWSTEEL HINDALCO TECHM DRREDDY CIPLA"),
}
EUROPE = ("DE", "FR", "GB", "NL", "ES", "IT", "CH", "DK", "SE", "NO", "FI", "BE")
CUR = {"DE": "EUR", "PA": "EUR", "AS": "EUR", "MC": "EUR", "MI": "EUR", "HE": "EUR", "BR": "EUR", "L": "GBp", "SW": "CHF", "CO": "DKK",
       "ST": "SEK", "OL": "NOK", "T": "JPY", "HK": "HKD", "SS": "CNY", "SZ": "CNY", "KS": "KRW", "TW": "TWD", "NS": "INR"}


def world_list():
    out = []
    for cc, (ix, suf, codes) in WORLD.items():
        for c in codes.split():
            out.append((c if "." in c else c + "." + suf, cc, ix))
    return out


def _get(url, timeout=40, headers=None):
    h = {"User-Agent": UA, "Accept": "application/json, text/plain, */*", "Accept-Language": "en-US,en;q=0.9"}
    h.update(headers or {})
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _num(x, nd=None):
    if isinstance(x, str):
        x = x.replace("$", "").replace(",", "").replace("%", "").strip()
        if x in ("", "NA", "N/A", "--"):
            return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    if v != v or v in (float("inf"), float("-inf")):
        return None
    return round(v, nd) if nd is not None else v


def _load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return {}


def _dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def _fresh(path, now, hours):
    u = _load(path).get("updated", "")
    return bool(u) and u > (now - timedelta(hours=hours)).isoformat()


NAME_TAIL = re.compile(r"\s+(?:(?:Class [A-Z] )?(?:Common|Ordinary) (?:Stock|Shares?)(?: \(DE\))?|Common Units.*|(?:Common )?Shares of Beneficial "
                       r"Interest|American Deposit[ao]ry Shares?.*|Subordinate Voting Shares|Capital Stock)$", re.I)


def nasdaq_rows(payload):
    d = (payload or {}).get("data") or {}
    rows = d.get("rows")
    if rows is None:
        rows = (d.get("table") or {}).get("rows")
    return rows or []


def parse_nasdaq(payloads):
    out, seen = [], set()
    for x, payload in payloads.items():
        for r in nasdaq_rows(payload):
            s = str(r.get("symbol") or "").strip().upper().replace("/", ".")
            if not US_SYM.match(s) or s in seen or NOT_STOCK.search(str(r.get("name") or "").strip()):
                continue
            px = _num(r.get("lastsale"), 4)
            if not px:
                continue
            seen.add(s)
            mc = _num(r.get("marketCap"))
            out.append([s, NAME_TAIL.sub("", str(r.get("name") or "").strip()),
                        px, _num(r.get("pctchange"), 2), round(mc) if mc else None, _num(r.get("volume")),
                        (r.get("sector") or "").strip() or None, (r.get("industry") or "").strip() or None, x.upper(),
                        (r.get("country") or "").strip() or None])
    out.sort(key=lambda r: -(r[4] or 0))
    return out


US_COLS = ["s", "n", "px", "ch", "mc", "v", "sec", "ind", "x", "co"]
SEC_LISTED_URL = "https://www.sec.gov/files/company_tickers_exchange.json"
YQ_URL = "https://query2.finance.yahoo.com/v7/finance/quote?symbols={syms}&crumb={crumb}"
EXCH = ("NASDAQ", "NYSE", "AMEX")


def sec_listed(payload, exchange="NYSE"):
    ix = {k: i for i, k in enumerate((payload or {}).get("fields") or [])}
    out = {}
    if not all(k in ix for k in ("ticker", "name", "exchange")):
        return out
    for r in (payload or {}).get("data") or []:
        s = str(r[ix["ticker"]] or "").strip().upper().replace("-", ".")
        if r[ix["exchange"]] == exchange and US_SYM.match(s) and s not in out:
            out[s] = str(r[ix["name"]] or "").strip()
    return out


def yahoo_quotes(symbols, get_json, size=150):
    out = {}
    for i in range(0, len(symbols), size):
        part = ",".join(s.replace(".", "-") for s in symbols[i:i + size])
        try:
            d = get_json(part)
        except Exception as e:
            print(f"  ! Yahoo quotes ({symbols[i]}…): {type(e).__name__}: {e}"[:200])
            continue
        for q in ((d or {}).get("quoteResponse") or {}).get("result") or []:
            if q.get("symbol"):
                out[str(q["symbol"]).replace("-", ".")] = q
    return out


def quote_rows(quotes, names, x="NYSE"):
    out = []
    for s, name in names.items():
        q = quotes.get(s)
        if not q or q.get("quoteType") != "EQUITY":
            continue
        px = _num(q.get("regularMarketPrice"), 4)
        n = NAME_TAIL.sub("", str(q.get("longName") or q.get("shortName") or name).strip())
        if not px or NOT_STOCK.search(n):
            continue
        mc = _num(q.get("marketCap"))
        out.append([s, n, px, _num(q.get("regularMarketChangePercent"), 2), round(mc) if mc else None, _num(q.get("regularMarketVolume")),
                    None, None, x, None])
    out.sort(key=lambda r: -(r[4] or 0))
    return out


def nyse_from_sec(now):
    import company
    import stocks
    names = sec_listed(stocks._json(SEC_LISTED_URL, stocks.sec_headers(), timeout=40))
    if len(names) < 500:
        raise RuntimeError(f"SEC list has only {len(names)} NYSE tickers")
    s = company.Session()
    s.yahoo_login()
    rows = quote_rows(yahoo_quotes(sorted(names), lambda part: s.json(
        YQ_URL.format(syms=urllib.parse.quote(part, safe=","), crumb=urllib.parse.quote(s.crumb)), timeout=30)), names)
    if len(rows) < len(names) * 0.5:
        raise RuntimeError(f"Yahoo priced only {len(rows)} of {len(names)} NYSE tickers")
    return rows


def last_close(now):
    import gex
    d = now.astimezone(gex.NY).date()
    while True:
        if gex.trading_day(d):
            c = datetime(d.year, d.month, d.day, gex.close_hour(d), tzinfo=gex.NY)
            if c <= now:
                return c
        d -= timedelta(days=1)


def reprice_us(old, now, fetch=_get):
    import gex
    rows = old.get("rows") or []
    if not rows or not (gex.in_session(now) or old.get("updated", "") < (last_close(now) + timedelta(minutes=20)).isoformat()):
        return None
    got = spark5([r[0].replace(".", "-") for r in rows], fetch)
    out = []
    for r in rows:
        g = got.get(r[0].replace(".", "-"))
        if not g or not g.get("px"):
            continue
        px = g["px"]
        ch = round((px / g["prev"] - 1) * 100, 2) if g.get("prev") else None
        mc = round(r[4] * px / r[2]) if r[4] and r[2] else r[4]
        out.append([r[0], r[1], round(px, 4), ch, mc, None] + list(r[6:]))
    if len(out) < len(rows) * 0.8:
        print(f"  ! all US stocks from Yahoo: only {len(out)} of {len(rows)}")
        return None
    out.sort(key=lambda r: -(r[4] or 0))
    return out


def build_us(now, path, fetch=_get, max_age_h=0.25, retry_h=1.0, nyse=nyse_from_sec):
    old = _load(path)
    if _fresh(path, now, max_age_h) or old.get("tried", "") > (now - timedelta(hours=retry_h)).isoformat():
        return 0
    payloads = {}
    for x in ("nasdaq", "nyse", "amex"):
        try:
            payloads[x] = fetch(NASDAQ_URL.format(x=x), headers={"Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"})
        except Exception as e:
            print(f"  ! all US stocks ({x}): {type(e).__name__}: {e}"[:200])
    got = parse_nasdaq(payloads)
    answered = {x for x in EXCH if sum(1 for r in got if r[8] == x) >= 50}
    got = [r for r in got if r[8] in answered]
    if answered == set(EXCH) and len(got) >= 1000:
        _dump(path, {"updated": now.isoformat(), "source": "Nasdaq", "cols": US_COLS, "rows": got})
        return len(got)
    rest = [r for r in old.get("rows") or [] if r and r[8] not in answered]
    if not got and not rest:
        return 0
    src, added = {"Nasdaq"} if got else set(), []
    if "NYSE" not in answered and not any(r[8] in ("NYSE", "AMEX") for r in rest):
        try:
            added = nyse(now) if nyse else []
        except Exception as e:
            print(f"  ! all US stocks, NYSE from SEC and Yahoo: {type(e).__name__}: {e}"[:200])
    fresh = reprice_us({"rows": rest, "updated": old.get("updated", "")}, now, fetch) if rest else None
    if not got and not added and not fresh:
        _dump(path, {**old, "tried": now.isoformat()})
        return 0
    if fresh or added:
        src.add("Yahoo Finance")
    if added:
        src.add("SEC")
    seen, rows = set(), []
    for r in got + added + (fresh or rest):
        if r[0] not in seen:
            seen.add(r[0])
            rows.append(r)
    rows.sort(key=lambda r: -(r[4] or 0))
    order = ["Nasdaq", "SEC", "Yahoo Finance"]
    _dump(path, {**old, "updated": now.isoformat(), "source": " · ".join(x for x in order if x in src or (x == "Nasdaq" and rest)),
                 "cols": US_COLS, "rows": rows, "tried": now.isoformat()})
    return len(rows)


def _day(t, off):
    return datetime.fromtimestamp(int(t) + int(off or 0), timezone.utc).date()


def _spark_one(ts, closes, px, t, off):
    pts = [(a, _num(c)) for a, c in zip(ts or [None] * len(closes or []), closes or []) if _num(c) is not None]
    if not pts:
        return None
    if px is None:
        px, t = pts[-1][1], pts[-1][0]
    cl = [round(c, 4) for _, c in pts]
    if t is not None and pts[-1][0] is not None and _day(t, off) > _day(pts[-1][0], off):
        prev, cl = cl[-1], cl + [round(px, 4)]
    else:
        prev = cl[-2] if len(cl) >= 2 else None
    return round(px, 4), prev, cl[-6:]


def parse_spark5(payload):
    out = {}
    payload = payload or {}
    if isinstance(payload.get("spark"), dict):
        for res in payload["spark"].get("result") or []:
            try:
                x = res["response"][0]
            except (KeyError, IndexError, TypeError):
                continue
            meta = x.get("meta") or {}
            sym = res.get("symbol") or meta.get("symbol")
            closes = (((x.get("indicators") or {}).get("quote") or [{}])[0] or {}).get("close") or []
            got = sym and _spark_one(x.get("timestamp"), closes, _num(meta.get("regularMarketPrice")), meta.get("regularMarketTime"),
                                     meta.get("gmtoffset"))
            if got:
                out[sym] = {"px": got[0], "prev": got[1], "cl": got[2], "cur": meta.get("currency"),
                            "n": meta.get("longName") or meta.get("shortName"), "t": meta.get("regularMarketTime")}
        return out
    for sym, x in payload.items():
        if not isinstance(x, dict):
            continue
        got = _spark_one(x.get("timestamp"), x.get("close"), None, None, 0)
        if got:
            out[sym] = {"px": got[0], "prev": got[1], "cl": got[2], "cur": None, "n": None, "t": None}
    return out


def spark5(symbols, fetch=_get, workers=4):
    batches = [symbols[i:i + 20] for i in range(0, len(symbols), 20)]

    def one(b):
        q = urllib.parse.quote(",".join(b), safe=",")
        err = "empty answer"
        for url in (SPARK_URL, SPARK_URL2):
            try:
                got = parse_spark5(fetch(url.format(syms=q)))
                if got:
                    return got
            except Exception as e:
                err = f"{type(e).__name__}: {e}"
        print(f"  ! Yahoo 5-day ({b[0]}…): {err}"[:200])
        return {}
    out = {}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for part in ex.map(one, batches):
            out.update(part)
    return out


def build_us_spark(now, path, us_path, fetch=_get, max_age_h=20):
    if _fresh(path, now, max_age_h):
        return 0
    rows = _load(us_path).get("rows") or []
    if not rows:
        return 0
    got = spark5([r[0].replace(".", "-") for r in rows], fetch)
    d = {s.replace("-", "."): v["cl"] for s, v in got.items() if len(v["cl"]) >= 2}
    if len(d) < len(rows) * 0.5:
        print(f"  ! all US stocks, 5 days: only {len(d)} of {len(rows)}")
        if len(d) < 100:
            return 0
    _dump(path, {"updated": now.isoformat(), "source": "Yahoo Finance", "d": d})
    return len(d)


def build_world(now, path, fetch=_get, max_age_h=0.25):
    if _fresh(path, now, max_age_h):
        return 0
    lst = world_list()
    got = spark5([s for s, _, _ in lst], fetch)
    old = {r[0]: r for r in _load(path).get("rows") or [] if r}
    rows = []
    for s, cc, ix in lst:
        g = got.get(s)
        if not g:
            continue
        ch = round((g["px"] / g["prev"] - 1) * 100, 2) if g.get("prev") else None
        o = old.get(s) or [None] * 5
        rows.append([s, g.get("n") or o[1] or s, g["px"], ch, g.get("cur") or o[4] or CUR.get(s.rsplit(".", 1)[-1]), cc, ix, g["cl"]])
    if len(rows) < len(lst) * 0.3:
        return 0
    _dump(path, {"updated": now.isoformat(), "source": "Yahoo Finance", "europe": list(EUROPE),
                 "cols": ["s", "n", "px", "ch", "cur", "cc", "ix", "cl"], "rows": rows})
    return len(rows)


def parse_gecko(arr):
    rows = []
    for x in arr or []:
        sp = ((x.get("sparkline_in_7d") or {}).get("price") or [])
        step = max(1, len(sp) // 42)
        cl = [_num(v, 8) for v in sp[::step] if v is not None]
        if sp and sp[-1] is not None and (not cl or cl[-1] != _num(sp[-1], 8)):
            cl.append(_num(sp[-1], 8))
        px = _num(x.get("current_price"), 10)
        if px is None or not x.get("symbol"):
            continue
        rows.append([str(x["symbol"]).upper(), x.get("name") or x["symbol"], px,
                     _num(x.get("price_change_percentage_1h_in_currency"), 2),
                     _num(x.get("price_change_percentage_24h_in_currency"), 2) if x.get("price_change_percentage_24h_in_currency") is not None
                     else _num(x.get("price_change_percentage_24h"), 2),
                     _num(x.get("price_change_percentage_7d_in_currency"), 2), _num(x.get("market_cap")), _num(x.get("total_volume")),
                     x.get("market_cap_rank"), x.get("id"), cl])
    return rows


def build_crypto(now, path, fetch=_get, max_age_h=0.15):
    if _fresh(path, now, max_age_h):
        return 0
    try:
        rows = parse_gecko(fetch(GECKO_URL))
    except Exception as e:
        print(f"  ! top 250 coins: {type(e).__name__}: {e}"[:200])
        return 0
    if len(rows) < 100:
        return 0
    _dump(path, {"updated": now.isoformat(), "source": "CoinGecko", "cols": ["s", "n", "px", "c1h", "c24h", "c7d", "mc", "v", "rank", "id", "cl"],
                 "rows": rows})
    return len(rows)


def build(now=None, out_dir=OUT_DIR, fetch=_get):
    now = now or datetime.now(timezone.utc)
    us = os.path.join(out_dir, "us.json")
    n = 0
    for step in (lambda: build_us(now, us, fetch), lambda: build_us_spark(now, os.path.join(out_dir, "us_spark.json"), us, fetch),
                 lambda: build_world(now, os.path.join(out_dir, "world.json"), fetch),
                 lambda: build_crypto(now, os.path.join(out_dir, "crypto.json"), fetch)):
        try:
            n += step() or 0
        except Exception as e:
            print(f"  ! markets: {type(e).__name__}: {e}"[:200])
    return n
