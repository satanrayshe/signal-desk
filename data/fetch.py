#!/usr/bin/env python3
"""Fetch a live NSE market snapshot for Signal Desk.

Sources
-------
* Prices and fundamentals: Yahoo Finance via the ``yfinance`` package.
* Headlines: Google News RSS search feeds.

Output: ``data/snapshot/manifest.json``, ``companies.json``, ``prices.json.gz``
and ``feed.json.gz``. The two large files are gzipped JSON to keep the repository
small; the app and the Node tools decompress them on load. Every record carries a
source attribution and every file a ``fetched_at`` timestamp.

Usage: ``python data/fetch.py``. Exits non-zero only if no prices could be fetched.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

OUT = Path(__file__).resolve().parent / "snapshot"
INDEX_ID = "NIFTY50"
INDEX_SYMBOL = "^NSEI"
PRICE_SOURCE = "Yahoo Finance via yfinance"
NEWS_SOURCE = "Google News RSS"
IST = timezone(timedelta(hours=5, minutes=30))
NEWS_PER_QUERY = 12
NEWS_MAX_AGE_DAYS = 120
USER_AGENT = "Mozilla/5.0 (compatible; market-snapshot-fetcher/1.0)"

# (id, display name, sector). Sector labels are curated to match the engine's rate-sensitivity map.
UNIVERSE = [
    ("HDFCBANK", "HDFC Bank", "Banks"),
    ("ICICIBANK", "ICICI Bank", "Banks"),
    ("SBIN", "State Bank of India", "Banks"),
    ("AXISBANK", "Axis Bank", "Banks"),
    ("TCS", "Tata Consultancy Services", "IT"),
    ("INFY", "Infosys", "IT"),
    ("HCLTECH", "HCL Technologies", "IT"),
    ("MARUTI", "Maruti Suzuki", "Auto"),
    ("EICHERMOT", "Eicher Motors", "Auto"),
    ("RELIANCE", "Reliance Industries", "Energy"),
    ("ONGC", "Oil and Natural Gas Corporation", "Energy"),
    ("NTPC", "NTPC", "Energy"),
    ("HINDUNILVR", "Hindustan Unilever", "FMCG"),
    ("ITC", "ITC", "FMCG"),
    ("NESTLEIND", "Nestle India", "FMCG"),
    ("SUNPHARMA", "Sun Pharmaceutical", "Pharma"),
    ("DRREDDY", "Dr Reddy's Laboratories", "Pharma"),
    ("BAJFINANCE", "Bajaj Finance", "NBFC"),
    ("SHRIRAMFIN", "Shriram Finance", "NBFC"),
    ("LT", "Larsen & Toubro", "Infra"),
    ("ULTRACEMCO", "UltraTech Cement", "Infra"),
    ("TATASTEEL", "Tata Steel", "Metals"),
    ("HINDALCO", "Hindalco Industries", "Metals"),
    ("DLF", "DLF", "Real Estate"),
]
MARKET_QUERIES = ["RBI repo rate MPC decision", "India CPI inflation"]


def publisher_type(publisher: str) -> str:
    """Rough source class from the publisher name: official, social, blog or news."""
    p = publisher.lower()
    if re.search(r"gov\.in|\bpib\b|\brbi\b|reserve bank|\bsebi\b|nse india|bse india|nseindia|bseindia", p):
        return "official"
    if re.search(r"facebook|instagram|linkedin|twitter|x\.com|reddit|telegram|youtube|threads", p):
        return "social"
    if re.search(r"blog|substack|medium|wordpress|newsletter", p):
        return "blog"
    return "news"


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def write_json(name: str, obj) -> None:
    """Write compact JSON. Names ending in .gz are gzipped with a fixed mtime so
    an unchanged snapshot produces identical bytes and no new commit."""
    OUT.mkdir(parents=True, exist_ok=True)
    data = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if name.endswith(".gz"):
        data = gzip.compress(data, compresslevel=9, mtime=0)
        stale = OUT / name[:-3]
        if stale.exists():
            stale.unlink()
    (OUT / name).write_bytes(data)


def num(value, digits: int = 2):
    """Round a number, returning None for missing or non-finite values."""
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    if f != f or f in (float("inf"), float("-inf")):
        return None
    return round(f, digits)


def fetch_prices(yf, fetched_at: str) -> list[dict]:
    symbols = {cid: cid + ".NS" for cid, _, _ in UNIVERSE}
    symbols[INDEX_ID] = INDEX_SYMBOL
    records: list[dict] = []
    for cid, sym in symbols.items():
        hist = None
        for attempt in range(2):
            try:
                hist = yf.Ticker(sym).history(period="1y", interval="1d", auto_adjust=True)
                if hist is not None and len(hist):
                    break
            except Exception as exc:  # noqa: BLE001 - tolerate per-ticker failures
                print(f"  prices {sym}: {exc}", file=sys.stderr)
            time.sleep(3)
        if hist is None or not len(hist):
            print(f"  prices {sym}: no data", file=sys.stderr)
            continue
        src = f"{PRICE_SOURCE} ({sym})"
        for ts, row in hist.iterrows():
            close = num(row.get("Close"))
            if close is None or close <= 0:
                continue
            vol = num(row.get("Volume"), 0)
            records.append({
                "date": ts.strftime("%Y-%m-%d"), "ticker": cid,
                "open": num(row.get("Open")), "high": num(row.get("High")), "low": num(row.get("Low")),
                "close": close, "volume": int(vol) if vol is not None else None, "source": src,
            })
    return records


def fetch_companies(yf, fetched_at: str) -> list[dict]:
    out = []
    for cid, name, sector in UNIVERSE:
        sym = cid + ".NS"
        pe = de = earn = None
        try:
            info = yf.Ticker(sym).info or {}
            pe = num(info.get("trailingPE"))
            raw_de = num(info.get("debtToEquity"), 4)
            if raw_de is not None and sector not in ("Banks", "NBFC"):
                de = round(raw_de / 100.0, 2)  # Yahoo reports debt/equity in percent
            ts = info.get("earningsTimestampStart") or info.get("earningsTimestamp")
            if ts:
                earn = datetime.fromtimestamp(int(ts), IST).strftime("%Y-%m-%d")
        except Exception as exc:  # noqa: BLE001
            print(f"  info {sym}: {exc}", file=sys.stderr)
        out.append({
            "id": cid, "name": name, "sector": sector, "pe": pe, "debt_to_equity": de,
            "next_earnings_date": earn, "yahoo_symbol": sym, "source": f"{PRICE_SOURCE} ({sym})",
        })
    return out


def rss(query: str) -> list[dict]:
    url = ("https://news.google.com/rss/search?q=" + urllib.parse.quote_plus(query)
           + "&hl=en-IN&gl=IN&ceid=IN:en")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        root = ET.fromstring(resp.read())
    items = []
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        pub = it.findtext("pubDate")
        src_el = it.find("source")
        publisher = (src_el.text or "").strip() if src_el is not None else ""
        if not title or not link or not pub:
            continue
        try:
            dt = parsedate_to_datetime(pub)
        except (TypeError, ValueError):
            continue
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        if publisher and title.endswith(" - " + publisher):
            title = title[: -len(" - " + publisher)].strip()
        elif not publisher:
            m = re.match(r"^(.*) - ([^-]{2,60})$", title)
            if m:
                title, publisher = m.group(1).strip(), m.group(2).strip()
        items.append({"title": title, "link": link, "dt": dt, "publisher": publisher or "Unknown publisher"})
    items.sort(key=lambda x: x["dt"], reverse=True)
    return items


def fetch_feed() -> list[dict]:
    cutoff = datetime.now(timezone.utc) - timedelta(days=NEWS_MAX_AGE_DAYS)
    by_link: dict[str, dict] = {}
    ok = 0
    queries = [(name + " NSE", [cid]) for cid, name, _ in UNIVERSE] + [(q, []) for q in MARKET_QUERIES]
    for query, companies in queries:
        try:
            found = rss(query)
            ok += 1
        except Exception as exc:  # noqa: BLE001
            print(f"  news '{query}': {exc}", file=sys.stderr)
            continue
        kept = 0
        for it in found:
            if it["dt"] < cutoff:
                continue
            if it["link"] in by_link:
                rec = by_link[it["link"]]
                for c in companies:
                    if c not in rec["companies"]:
                        rec["companies"].append(c)
                continue
            by_link[it["link"]] = {
                "id": "gn-" + hashlib.sha1(it["link"].encode("utf-8")).hexdigest()[:10],
                "date": it["dt"].astimezone(IST).strftime("%Y-%m-%d"),
                "published_at": it["dt"].astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
                "source": it["publisher"], "source_type": publisher_type(it["publisher"]), "companies": list(companies),
                "title": it["title"], "text": "", "url": it["link"], "attribution": NEWS_SOURCE,
            }
            kept += 1
            if kept >= NEWS_PER_QUERY:
                break
        time.sleep(0.4)
    if not ok:
        raise RuntimeError("all news queries failed")
    return sorted(by_link.values(), key=lambda r: (r["published_at"], r["id"]))


def main() -> int:
    try:
        import yfinance as yf
    except ImportError:
        print("yfinance is not installed: pip install yfinance", file=sys.stderr)
        return 1
    fetched_at = now_iso()

    print("Fetching prices...")
    records = fetch_prices(yf, fetched_at)
    if not records:
        time.sleep(15)
        records = fetch_prices(yf, fetched_at)
    if not records:
        print("No prices fetched; keeping the previous snapshot.", file=sys.stderr)
        return 1
    records.sort(key=lambda r: (r["date"], r["ticker"]))
    write_json("prices.json.gz", {"fetched_at": fetched_at, "source": PRICE_SOURCE, "records": records})

    print("Fetching fundamentals...")
    companies = fetch_companies(yf, fetched_at)
    have = {r["ticker"] for r in records}
    companies = [c for c in companies if c["id"] in have]
    write_json("companies.json", {"fetched_at": fetched_at, "source": PRICE_SOURCE, "companies": companies})

    print("Fetching headlines...")
    n_feed = None
    try:
        items = fetch_feed()
        write_json("feed.json.gz", {"fetched_at": fetched_at, "source": NEWS_SOURCE, "items": items})
        n_feed = len(items)
    except Exception as exc:  # noqa: BLE001
        print(f"News fetch failed ({exc}); keeping the previous feed.json.gz.", file=sys.stderr)
        if not (OUT / "feed.json.gz").exists():
            write_json("feed.json.gz", {"fetched_at": fetched_at, "source": NEWS_SOURCE, "items": []})

    write_json("manifest.json", {
        "label": "NSE live snapshot", "synthetic": False, "fetched_at": fetched_at,
        "sources": {"prices": PRICE_SOURCE, "news": NEWS_SOURCE},
        "index": f"{INDEX_ID} ({INDEX_SYMBOL})",
        "files": ["prices.json.gz", "companies.json", "feed.json.gz"],
    })

    dates = sorted({r["date"] for r in records})
    print(f"prices: {len(records)} rows, {len(have)} tickers, {dates[0]} to {dates[-1]} ({len(dates)} days)")
    print(f"companies: {len(companies)}, with pe: {sum(c['pe'] is not None for c in companies)}, "
          f"with debt_to_equity: {sum(c['debt_to_equity'] is not None for c in companies)}, "
          f"with earnings date: {sum(c['next_earnings_date'] is not None for c in companies)}")
    print(f"feed: {n_feed if n_feed is not None else 'kept previous'} items")
    return 0


if __name__ == "__main__":
    sys.exit(main())
