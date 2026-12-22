#!/usr/bin/env python3
"""Recheck store-link stock for eBikePartsPicker.

Stock in data.js is a part-level flag (stock / stockChk). A part is in_stock
if ANY successfully checked store has it. out_of_stock is only set when at
least one URL was checked and every successful check is out of stock.
Failed or unknown checks are never treated as out of stock.

The live site also refuses to show "out of stock" when stockChk is older than
14 days (see STOCK_RECENT_DAYS in app.js and scripts/build_seo.py). This
script is what keeps those flags fresh.

Usage (from the repo root, or with this path):

  python3 tools/stock_check.py
      Dry run. Writes a mismatch report (default:
      tools/stock_check_report.json) and prints a summary. Does not edit
      data.js.

  python3 tools/stock_check.py --apply
      Same check, then surgically update data.js stock / stockChk and
      per-offer stock fields, and offer prices where the store's own
      product JSON gives one unambiguous price for that link (a ?variant=
      id in the URL, or every variant at one price). A drop of at least
      $1 and 2% from the previously checked price also writes
      was:<old>, wasChk:'<old chk>' on the offer, which the site shows as
      a "Price dropped" badge for 14 days. Use --no-prices to skip prices.
      Never changes fitment or protected files (track.js, forms.js,
      Google verification). After
      --apply, regenerate static pages:

        python3 scripts/dump_snapshot.py \\
          && python3 scripts/seo_extract.py /tmp/seo.json \\
          && python3 scripts/build_seo.py /tmp/seo.json \\
          && python3 scripts/build_upgrades_vs.py

  python3 tools/stock_check.py --apply-prices
      Prices only (no stock flag changes).

  python3 tools/stock_check.py --pids ebmx-xlb-60,ventus-ryuga-81kw
  python3 tools/stock_check.py --hosts gritshift.com
  python3 tools/stock_check.py --limit 50
  python3 tools/stock_check.py --report /tmp/stock_check_report.json
  python3 tools/stock_check.py --workers 6 --delay 0.15

Daily schedule (example crontab, America/Denver):

  15 6 * * * cd /workspace/ebikepartspicker && python3 tools/stock_check.py --report tools/stock_check_report.json >> tools/stock_check.log 2>&1

Review the report, then run --apply and the SEO rebuild when you want the
catalog updated. Only run --apply unattended if you also have a deploy step
you trust.
"""
from __future__ import annotations

import argparse, json, os, re, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from html import unescape
from typing import Optional
from urllib.parse import urlparse, urlunparse, parse_qs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JS = os.path.join(ROOT, "data.js")
DEFAULT_REPORT = os.path.join(ROOT, "tools", "stock_check_report.json")
TODAY = date.today().isoformat()
UA = (
    "eBikePartsPicker-stock-check/1.0 (+https://ebikepartspicker.net; "
    "stock availability refresh)"
)
TIMEOUT = 20
RETRIES = 2

# Shopify-style stores (and lookalikes) where /products/{handle}.js works.
SHOPIFY_HOSTS = {
    "chargedcycleworks.com",
    "gritshift.com",
    "tbelectricmoto.com",
    "parts.electriccyclerider.com",
    "wiredwhips.com",
    "revrides.com",
    "tuttiosport.com",
    "howlingmoto.com",
    "www.eridepro.com",
    "voromotors.com",
    "lithiumpowersports.com",
    "warp9racing.com",
    "ventusbikes.us",
    "mtnmotoworks.com",
    "titaniumsurron.com",
    "emotobykes.com",
    "shop.sur-ron.com",
    "pinnedelectric.com",
    "darwinev.com",
    "ridesirris.com",
    "rippinmoto.com",
    "www.altispowersports.com",
    "electroandcompany.com",
    "e-moto-culture.com",
}

IN_STOCK_TOKENS = (
    "instock",
    "in_stock",
    "http://schema.org/instock",
    "https://schema.org/instock",
    "limitedavailability",
    "https://schema.org/limitedavailability",
    "http://schema.org/limitedavailability",
    "preorder",
    "https://schema.org/preorder",
    "http://schema.org/preorder",
    "onlineonly",
    "https://schema.org/onlineonly",
)
OUT_STOCK_TOKENS = (
    "outofstock",
    "out_of_stock",
    "http://schema.org/outofstock",
    "https://schema.org/outofstock",
    "discontinued",
    "https://schema.org/discontinued",
    "soldout",
    "sold_out",
)


# Store prices seen during the check (Nov 28 price-drop badges). Keyed by
# (host without www., handle) -> {variant_id: price in dollars}. Only used to
# record an observed price when it is unambiguous (see observed_price()).
CATALOG_PRICES: dict = {}


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def observed_price(url: str, variants: dict) -> Optional[float]:
    """Price for this offer URL from a Shopify variant map, or None when it is
    ambiguous. A ?variant= id in the URL picks that variant; otherwise every
    variant must share one price. Never guesses between sizes or options."""
    if not variants:
        return None
    try:
        q = parse_qs(urlparse(url).query)
    except Exception:
        q = {}
    vid = (q.get("variant") or [None])[0]
    if vid and str(vid) in variants:
        return variants[str(vid)]
    prices = {v for v in variants.values() if v is not None}
    if len(prices) == 1 and len([v for v in variants.values() if v is None]) == 0:
        return prices.pop()
    return None


def shopify_catalog(host, delay=0.25):
    """Fetch /products.json pages for a Shopify host. Returns {handle: available}."""
    host = host.lower()
    if host.startswith("www."):
        host = host[4:]
    out = {}
    page = 1
    while page <= 40:
        url = f"https://{host}/products.json?limit=250&page={page}"
        try:
            code, body = fetch(url, delay)
        except Exception as e:
            log(f"  catalog {host} page {page}: {e}")
            break
        if code != 200:
            log(f"  catalog {host} page {page}: HTTP {code}")
            break
        try:
            data = json.loads(body)
        except Exception:
            break
        products = data.get("products") or []
        if not products:
            break
        for p in products:
            handle = (p.get("handle") or "").lower()
            variants = p.get("variants") or []
            avail = any(bool(v.get("available")) for v in variants if isinstance(v, dict))
            if "available" in p:
                avail = bool(p["available"]) or avail
            if handle:
                out[handle] = avail
                CATALOG_PRICES[(host, handle)] = {
                    str(v.get("id")): _num(v.get("price"))
                    for v in variants
                    if isinstance(v, dict) and v.get("id") is not None
                }
        page += 1
    return out



def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def host_of(url: str) -> str:
    try:
        return urlparse(url).netloc.lower()
    except Exception:
        return ""


def product_js_url(url: str) -> Optional[str]:
    """Return a Shopify product .js URL when the path looks like /products/handle."""
    try:
        p = urlparse(url)
    except Exception:
        return None
    m = re.match(r"^/products/([^/]+?)/?$", p.path or "")
    if not m:
        # some stores use /products/handle/ and query strings; also /collections/.../products/handle
        m = re.search(r"/products/([^/]+?)/?$", p.path or "")
        if not m:
            return None
    handle = m.group(1)
    if handle.endswith(".js") or handle.endswith(".json"):
        return urlunparse((p.scheme or "https", p.netloc, p.path, "", "", ""))
    return urlunparse((p.scheme or "https", p.netloc, f"/products/{handle}.js", "", "", ""))


def fetch(url: str, delay: float) -> tuple[int, str]:
    if delay:
        time.sleep(delay)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    last_err = None
    for attempt in range(RETRIES + 1):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                raw = resp.read()
                code = getattr(resp, "status", 200) or 200
                try:
                    body = raw.decode("utf-8", "replace")
                except Exception:
                    body = raw.decode("latin-1", "replace")
                return code, body
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code in (404, 410, 401, 403):
                body = ""
                try:
                    body = e.read().decode("utf-8", "replace")
                except Exception:
                    pass
                return e.code, body
            if e.code == 429:
                retry_after = e.headers.get("Retry-After") if e.headers else None
                try:
                    wait = float(retry_after)
                except (TypeError, ValueError):
                    wait = 8 * (attempt + 1)
                log(f"  429 on {url} — sleeping {wait:.0f}s")
                time.sleep(wait)
                continue
            time.sleep(0.6 * (attempt + 1))
        except Exception as e:
            last_err = e
            time.sleep(0.6 * (attempt + 1))
    raise RuntimeError(str(last_err) if last_err else "fetch failed")


def parse_shopify_js(body: str) -> Optional[bool]:
    try:
        data = json.loads(body)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    if "product" in data and isinstance(data["product"], dict):
        data = data["product"]
    if "available" in data:
        return bool(data["available"])
    variants = data.get("variants") or []
    if variants:
        return any(bool(v.get("available")) for v in variants if isinstance(v, dict))
    return None


def shopify_js_variants(body: str) -> dict:
    """{variant_id: price in dollars} from a Shopify /products/handle.js body
    (prices there are integer cents). Empty dict when not parseable."""
    try:
        data = json.loads(body)
    except Exception:
        return {}
    if not isinstance(data, dict):
        return {}
    if "product" in data and isinstance(data["product"], dict):
        data = data["product"]
    out = {}
    for v in data.get("variants") or []:
        if not isinstance(v, dict) or v.get("id") is None:
            continue
        pr = v.get("price")
        if isinstance(pr, int):
            pr = pr / 100.0
        out[str(v["id"])] = _num(pr)
    return out


def parse_jsonld(html: str) -> Optional[bool]:
    flags = []
    for m in re.finditer(
        r'<script[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        html,
        re.I | re.S,
    ):
        raw = unescape(m.group(1)).strip()
        if not raw:
            continue
        try:
            data = json.loads(raw)
        except Exception:
            continue
        nodes = data if isinstance(data, list) else [data]
        # @graph
        more = []
        for n in nodes:
            if isinstance(n, dict) and "@graph" in n:
                g = n["@graph"]
                if isinstance(g, list):
                    more.extend(g)
            else:
                more.append(n)
        for n in more:
            if not isinstance(n, dict):
                continue
            offers = n.get("offers")
            if offers is None and n.get("@type") in ("Offer", "AggregateOffer"):
                offers = n
            if offers is None:
                continue
            if isinstance(offers, dict):
                offers = [offers]
            if not isinstance(offers, list):
                continue
            for off in offers:
                if not isinstance(off, dict):
                    continue
                avail = off.get("availability") or off.get("availableAtOrFrom")
                if not avail:
                    continue
                if isinstance(avail, list):
                    avail = " ".join(str(x) for x in avail)
                token = re.sub(r"[^a-z_:/]+", "", str(avail).lower())
                if any(tok in token for tok in IN_STOCK_TOKENS):
                    flags.append(True)
                elif any(tok in token for tok in OUT_STOCK_TOKENS):
                    flags.append(False)
    if not flags:
        return None
    return any(flags)


def check_url(url: str, delay: float) -> dict:
    result = {
        "url": url,
        "host": host_of(url),
        "method": None,
        "available": None,
        "error": None,
        "http": None,
        "observed_price": None,
    }
    if not url or not url.startswith("http"):
        result["error"] = "no-url"
        return result
    js = product_js_url(url)
    # Try Shopify .js first for known hosts, then always fall back to JSON-LD.
    tried_js = False
    if js and (result["host"] in SHOPIFY_HOSTS or result["host"].endswith(".myshopify.com") or js):
        tried_js = True
        try:
            code, body = fetch(js, delay)
            result["http"] = code
            result["method"] = "shopify.js"
            if 200 <= code < 300:
                avail = parse_shopify_js(body)
                if avail is not None:
                    result["available"] = avail
                    result["observed_price"] = observed_price(url, shopify_js_variants(body))
                    return result
            # 404 .js does not prove OOS; fall through to HTML
        except Exception as e:
            result["error"] = f"shopify.js:{e}"
    try:
        code, body = fetch(url, delay)
        result["http"] = code
        if result["method"] is None:
            result["method"] = "jsonld"
        else:
            result["method"] = (result["method"] or "") + "+jsonld"
        if 200 <= code < 300:
            avail = parse_jsonld(body)
            if avail is not None:
                result["available"] = avail
                result["error"] = None
                return result
            if result["available"] is None:
                result["error"] = result.get("error") or "no-availability-signal"
        elif code in (404, 410):
            # page gone is not a reliable OOS (moved handle); leave unknown
            result["error"] = f"http-{code}"
        else:
            result["error"] = f"http-{code}"
    except Exception as e:
        err = f"html:{e}"
        result["error"] = (result.get("error") + ";" + err) if result.get("error") else err
    if not tried_js and result["available"] is None and js:
        # last try .js for unknown hosts
        try:
            code, body = fetch(js, delay)
            result["http"] = code
            result["method"] = (result.get("method") or "") + "+shopify.js"
            if 200 <= code < 300:
                avail = parse_shopify_js(body)
                if avail is not None:
                    result["available"] = avail
                    result["error"] = None
        except Exception:
            pass
    return result


def extract_parts(text: str) -> list[dict]:
    """Load parts from data.js via a tiny Node eval so we match the app."""
    import subprocess, tempfile

    script = r"""
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync(process.argv[2], 'utf8');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(code + '\nthis.CATEGORIES=CATEGORIES;', ctx);
const parts = [];
for (const c of ctx.CATEGORIES) {
  for (const o of (c.options || [])) {
    if (!o || !o.pid) continue;
    parts.push({
      cat: c.id,
      pid: o.pid,
      name: o.name,
      stock: o.stock || '',
      stockChk: o.stockChk || '',
      prices: (o.prices || []).map(p => ({v:p.v, p:p.p, url:p.url, chk:p.chk, stock:p.stock || ''})),
    });
  }
}
process.stdout.write(JSON.stringify(parts));
"""
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f:
        f.write(script)
        helper = f.name
    try:
        out = subprocess.check_output(["node", helper, DATA_JS], cwd=ROOT)
        return json.loads(out.decode("utf-8"))
    finally:
        os.unlink(helper)


def propose_part_stock(checks: list[dict]) -> tuple[str, str]:
    """Return (stock, reason). reason is 'in_stock' | 'out_of_stock' | 'unchanged-unknown'."""
    known = [c for c in checks if c.get("available") is True or c.get("available") is False]
    if any(c.get("available") is True for c in known):
        return "in_stock", "any-store-in-stock"
    if known and all(c.get("available") is False for c in known):
        return "out_of_stock", "all-checked-stores-oos"
    return "", "no-successful-check"


def iter_pid_hits(text: str, pid: str):
    pat = re.compile(r"pid:\s*(['\"])" + re.escape(pid) + r"\1")
    return pat.finditer(text)


def object_span(text: str, pid_match) -> Optional[tuple[int, int]]:
    i = pid_match.start()
    window_start = max(0, i - 400)
    chunk = text[window_start:i]
    rel = chunk.rfind("{name:")
    if rel < 0:
        rel = chunk.rfind("{name\":")
    if rel < 0:
        rel = chunk.rfind("{")
    if rel < 0:
        return None
    start = window_start + rel
    depth = 0
    for j, ch in enumerate(text[start:], start):
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return (start, j + 1)
    return None


def apply_updates(text: str, updates: list[dict]) -> tuple[str, int]:
    """Surgically update stock / stockChk and per-offer stock in data.js text."""
    changed = 0
    for u in updates:
        if not u.get("apply"):
            continue
        hits = list(iter_pid_hits(text, u["pid"]))
        spans = []
        for h in hits:
            sp = object_span(text, h)
            if not sp:
                continue
            obj = text[sp[0] : sp[1]]
            if "prices:" not in obj:
                continue
            spans.append(sp)
        if not spans:
            log(f"apply: no object for {u['pid']}")
            continue
        for start, end in reversed(spans):
            obj = text[start:end]
            orig = obj
            new_stock = u["new_stock"]
            # part-level stock (the field immediately before stockChk, not
            # the first stock: inside prices[]).
            if new_stock in ("in_stock", "out_of_stock"):
                obj2, n = re.subn(
                    r"stock:\s*'[^']*'(?=\s*,\s*stockChk:)",
                    f"stock:'{new_stock}'",
                    obj,
                    count=1,
                )
                if n == 0:
                    obj2, n = re.subn(
                        r'stock:\s*"[^"]*"(?=\s*,\s*stockChk:)',
                        f'stock:"{new_stock}"',
                        obj,
                        count=1,
                    )
                if n == 0:
                    # insert before closing of object
                    obj2 = re.sub(r"(\s*)}$", f", stock:'{new_stock}', stockChk:'{TODAY}'\\1}}", obj, count=1)
                    n = 1 if obj2 != obj else 0
                obj = obj2
                obj2, n2 = re.subn(r"stockChk:\s*'[^']*'", f"stockChk:'{TODAY}'", obj, count=1)
                if n2 == 0:
                    obj2, n2 = re.subn(r'stockChk:\s*"[^"]*"', f'stockChk:"{TODAY}"', obj, count=1)
                if n2 == 0 and f"stock:'{new_stock}'" in obj and "stockChk:" not in obj:
                    obj2 = obj.replace(f"stock:'{new_stock}'", f"stock:'{new_stock}', stockChk:'{TODAY}'", 1)
                obj = obj2
            # per-offer stock
            for c in u.get("checks") or []:
                url = c.get("url") or ""
                avail = c.get("available")
                if not url or avail is None:
                    continue
                flag = "in_stock" if avail else "out_of_stock"
                # existing stock field on this offer
                pat = r"(url:'" + re.escape(url) + r"', chk:')([^']+)(')(, stock:'[^']*')?"
                def repl(m, flag=flag):
                    return m.group(1) + TODAY + m.group(3) + f", stock:'{flag}'"
                obj2, n = re.subn(pat, repl, obj, count=1)
                if n == 0:
                    # chk may use double quotes, or no chk, or stock already in a different order
                    pat2 = r"(url:'" + re.escape(url) + r"')([^}]*?)(})"
                    def repl2(m, flag=flag):
                        rest = m.group(2)
                        rest = re.sub(r",?\s*stock:\s*'[^']*'", "", rest)
                        rest = re.sub(r"chk:\s*'[^']*'", f"chk:'{TODAY}'", rest)
                        if "chk:" not in rest:
                            rest = rest.rstrip(",") + f", chk:'{TODAY}'"
                        return m.group(1) + rest.rstrip(",") + f", stock:'{flag}'" + m.group(3)
                    obj2, n = re.subn(pat2, repl2, obj, count=1)
                obj = obj2
            if obj != orig:
                text = text[:start] + obj + text[end:]
                changed += 1
    return text, changed


# A drop only earns the "Price dropped" badge (was/wasChk) when it is at least
# this big. Smaller moves still update p/chk so the listed price stays true.
DROP_MIN_USD = 1.0
DROP_MIN_PCT = 0.02


def price_changes(updates: list[dict]) -> list[dict]:
    """Offers whose unambiguous observed store price differs from the listed p."""
    out = []
    seen = set()
    for u in updates:
        for c in u.get("checks") or []:
            obs, old, url = c.get("observed_price"), c.get("listed_price"), c.get("url") or ""
            if obs is None or not isinstance(old, (int, float)) or not url:
                continue
            if abs(obs - old) < 0.005:
                continue
            key = (u["pid"], url)
            if key in seen:
                continue
            seen.add(key)
            drop = (old - obs) >= max(DROP_MIN_USD, DROP_MIN_PCT * old)
            out.append({"pid": u["pid"], "name": u.get("name"), "vendor": c.get("vendor"), "url": url,
                        "old": old, "old_chk": c.get("listed_chk") or "", "new": round(obs, 2),
                        "badge": bool(drop and c.get("listed_chk"))})
    return out


def _fmt_price(v: float) -> str:
    v = round(float(v), 2)
    return str(int(v)) if v.is_integer() else ("%.2f" % v).rstrip("0").rstrip(".")


def apply_prices(text: str, changes: list[dict]) -> tuple[str, int]:
    """Rewrite p (and chk) on matching offers. Drops with a previously checked
    price get was:<old>, wasChk:'<old chk>' (the badge data); any other change
    clears an older was/wasChk on that offer."""
    n = 0
    for ch in changes:
        hits = list(iter_pid_hits(text, ch["pid"]))
        for h in reversed(hits):
            sp = object_span(text, h)
            if not sp:
                continue
            start, end = sp
            obj = text[start:end]
            pat = re.compile(r"\{v:'((?:[^'\\]|\\.)*)', ?p:" + re.escape(_fmt_price(ch["old"])) + r"(?:\.0+)?, ?url:'" + re.escape(ch["url"]) + r"'([^{}]*)\}")
            def repl(m, ch=ch):
                rest = m.group(2)
                rest = re.sub(r",\s*was:\s*[0-9.]+", "", rest)
                rest = re.sub(r",\s*wasChk:\s*'[^']*'", "", rest)
                if re.search(r"chk:\s*'[^']*'", rest):
                    rest = re.sub(r"chk:\s*'[^']*'", f"chk:'{TODAY}'", rest, count=1)
                else:
                    rest = f", chk:'{TODAY}'" + rest
                extra = f", was:{_fmt_price(ch['old'])}, wasChk:'{ch['old_chk']}'" if ch["badge"] else ""
                return "{v:'" + m.group(1) + "', p:" + _fmt_price(ch["new"]) + ", url:'" + ch["url"] + "'" + rest + extra + "}"
            obj2, k = pat.subn(repl, obj)
            if k:
                text = text[:start] + obj2 + text[end:]
                n += k
    return text, n


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="Update data.js stock flags")
    ap.add_argument("--report", default=DEFAULT_REPORT, help="Write JSON report here")
    ap.add_argument("--pids", default="", help="Comma-separated pid list (default: all parts with a store URL)")
    ap.add_argument("--limit", type=int, default=0, help="Max parts to check (0 = all)")
    ap.add_argument("--workers", type=int, default=6, help="Parallel fetches")
    ap.add_argument("--delay", type=float, default=0.12, help="Per-request delay in each worker (seconds)")
    ap.add_argument("--apply-prices", action="store_true",
                    help="Only update offer prices (not stock) from unambiguous store prices seen in this check")
    ap.add_argument("--no-prices", action="store_true",
                    help="With --apply, update stock flags only and leave prices alone")
    ap.add_argument("--hosts", default="", help="Comma-separated URL host filter, e.g. gritshift.com (default: all stores)")
    args = ap.parse_args()

    if not os.path.isfile(DATA_JS):
        log(f"missing {DATA_JS}")
        return 2

    parts = extract_parts(open(DATA_JS, encoding="utf-8").read())
    want = {p.strip() for p in args.pids.split(",") if p.strip()}
    jobs = []
    for p in parts:
        if want and p["pid"] not in want:
            continue
        hosts = {h.strip().lower().lstrip("www.") for h in args.hosts.split(",") if h.strip()}
        def _ok(url):
            if not url:
                return False
            if not hosts:
                return True
            from urllib.parse import urlparse
            h = (urlparse(url).netloc or "").lower()
            if h.startswith("www."):
                h = h[4:]
            return h in hosts or any(h.endswith("." + x) for x in hosts)
        urls = [pr.get("url") for pr in p["prices"] if _ok(pr.get("url"))]
        if not urls:
            continue
        # When filtering by host, only check those offers (still apply part-level
        # in_stock if any of the filtered stores has the part).
        p = dict(p)
        p["all_store_count"] = len([pr for pr in p["prices"] if pr.get("url")])
        p["prices"] = [pr for pr in p["prices"] if _ok(pr.get("url"))]
        jobs.append(p)
        if args.limit and len(jobs) >= args.limit:
            break

    log(f"checking {len(jobs)} parts, {sum(len(p['prices']) for p in jobs)} offer URLs, workers={args.workers}")
    # flatten unique URLs
    url_to_parts: dict[str, list[str]] = {}
    for p in jobs:
        for pr in p["prices"]:
            u = pr.get("url")
            if not u:
                continue
            url_to_parts.setdefault(u, []).append(p["pid"])

    url_results: dict[str, dict] = {}
    urls = list(url_to_parts)
    all_urls = list(urls)
    # Bulk-fetch Shopify catalogs first (one paginated /products.json per host)
    # so a store like GritShift can be fully checked without per-URL 429s.
    remaining = []
    hosts = {}
    for u in urls:
        hosts.setdefault(host_of(u), []).append(u)
    for host, host_urls in hosts.items():
        h = host.lower().removeprefix("www.")
        if h not in SHOPIFY_HOSTS and not h.endswith(".myshopify.com"):
            remaining.extend(host_urls)
            continue
        if len(host_urls) < 3:
            remaining.extend(host_urls)
            continue
        log(f"bulk catalog {host} ({len(host_urls)} URLs)")
        cat = shopify_catalog(host)
        log(f"  {len(cat)} products from {host}")
        for u in host_urls:
            js = product_js_url(u)
            handle = None
            if js:
                import os as _os
                handle = _os.path.basename(urlparse(js).path).removesuffix(".js").removesuffix(".json").lower()
            if handle and handle in cat:
                url_results[u] = {
                    "url": u,
                    "host": host,
                    "method": "shopify.products.json",
                    "available": bool(cat[handle]),
                    "error": None,
                    "http": 200,
                    "observed_price": observed_price(u, CATALOG_PRICES.get((h, handle)) or {}),
                }
            else:
                remaining.append(u)
    urls = remaining
    done = 0
    if urls:
        log(f"individual checks for {len(urls)} remaining URLs")
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as ex:
        futs = {ex.submit(check_url, u, args.delay): u for u in urls}
        for fut in as_completed(futs):
            u = futs[fut]
            try:
                url_results[u] = fut.result()
            except Exception as e:
                url_results[u] = {"url": u, "host": host_of(u), "available": None, "error": str(e), "method": None}
            done += 1
            if done % 50 == 0 or done == len(urls):
                log(f"  fetched {done}/{len(urls)}")

    mismatches = []
    updates = []
    summary = {
        "checked_on": TODAY,
        "parts": len(jobs),
        "urls": len(all_urls),
        "url_in_stock": 0,
        "url_out_of_stock": 0,
        "url_unknown": 0,
        "part_would_become_in_stock": 0,
        "part_would_become_out_of_stock": 0,
        "part_unchanged": 0,
        "part_unknown": 0,
    }
    for r in url_results.values():
        if r.get("available") is True:
            summary["url_in_stock"] += 1
        elif r.get("available") is False:
            summary["url_out_of_stock"] += 1
        else:
            summary["url_unknown"] += 1

    for p in jobs:
        checks = []
        for pr in p["prices"]:
            u = pr.get("url")
            if not u:
                continue
            r = dict(url_results[u])
            r["vendor"] = pr.get("v")
            r["listed_price"] = pr.get("p")
            r["listed_offer_stock"] = pr.get("stock") or ""
            r["listed_chk"] = pr.get("chk") or ""
            checks.append(r)
        new_stock, reason = propose_part_stock(checks)
        current = p.get("stock") or ""
        apply = False
        # If we only checked a subset of stores (e.g. --hosts gritshift.com),
        # we may raise a part to in_stock, but must not mark it out_of_stock
        # unless every store URL on the original part was successfully checked.
        checked_all = all(
            (c.get("available") is True or c.get("available") is False)
            for c in checks
        ) and len(checks) >= int(p.get("all_store_count") or len(p["prices"]))
        if new_stock == "out_of_stock" and not checked_all:
            new_stock = current
            reason = "oos-not-applied-partial-check"
        if new_stock and new_stock != current:
            apply = True
            if new_stock == "in_stock":
                summary["part_would_become_in_stock"] += 1
            else:
                summary["part_would_become_out_of_stock"] += 1
        elif new_stock and new_stock == current:
            # still refresh stockChk / per-offer flags when we have a successful check
            apply = True
            summary["part_unchanged"] += 1
        else:
            summary["part_unknown"] += 1
        rec = {
            "pid": p["pid"],
            "name": p["name"],
            "cat": p["cat"],
            "current_stock": current,
            "current_stockChk": p.get("stockChk") or "",
            "new_stock": new_stock or current,
            "reason": reason,
            "changed": bool(new_stock and new_stock != current),
            "apply": apply and bool(new_stock),
            "checks": checks,
        }
        if rec["changed"] or reason == "no-successful-check":
            mismatches.append(rec)
        updates.append(rec)

    changes = price_changes(updates)
    summary["price_changes"] = len(changes)
    summary["price_drops_badged"] = sum(1 for c in changes if c["badge"])
    report = {"summary": summary, "mismatches": mismatches, "price_changes": changes, "updates": updates}
    os.makedirs(os.path.dirname(os.path.abspath(args.report)) or ".", exist_ok=True)
    with open(args.report, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
        f.write("\n")
    log(
        "summary: "
        f"{summary['url_in_stock']} URLs in stock, "
        f"{summary['url_out_of_stock']} OOS, "
        f"{summary['url_unknown']} unknown; "
        f"{summary['part_would_become_in_stock']} parts would become in_stock, "
        f"{summary['part_would_become_out_of_stock']} would become out_of_stock, "
        f"{summary['part_unknown']} unchecked/unknown. "
        f"Report: {args.report}"
    )

    if args.apply:
        protected = ("track.js", "forms.js", "google")
        text = open(DATA_JS, encoding="utf-8").read()
        new_text, nobj = apply_updates(text, updates)
        if new_text != text:
            # refuse if we accidentally touched protected filenames in the patch
            # (we only edit data.js, but be loud if the path is wrong)
            if os.path.basename(DATA_JS) in protected:
                log("refusing to write a protected file")
                return 3
            open(DATA_JS, "w", encoding="utf-8").write(new_text)
            log(f"applied updates to {nobj} part objects in data.js. Rebuild SEO pages before deploying.")
            # keep data/parts.json (read by /api/alerts-run for price/stock alerts) in sync with data.js
            try:
                import subprocess
                subprocess.run(["node", os.path.join(ROOT, "scripts", "build_parts_json.mjs")], check=True)
            except Exception as e:  # never fail the stock refresh over this
                log(f"warning: data/parts.json not regenerated ({e}); run: node scripts/build_parts_json.mjs")
        else:
            log("apply: no text changes")
    else:
        log("dry run (no data.js changes). Re-run with --apply to update stock flags.")
    log(f"price changes seen: {len(changes)} ({summary['price_drops_badged']} badge-worthy drops)")
    if (args.apply or args.apply_prices) and not args.no_prices and changes:
        text = open(DATA_JS, encoding="utf-8").read()
        new_text, n = apply_prices(text, changes)
        if new_text != text:
            open(DATA_JS, "w", encoding="utf-8").write(new_text)
            log(f"applied {n} price updates in data.js. Rebuild SEO pages before deploying.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
