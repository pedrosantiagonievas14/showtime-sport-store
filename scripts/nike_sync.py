#!/usr/bin/env python3
"""Refresh the public Nike US basketball wall. Run from any working directory."""
import argparse
import concurrent.futures
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from urllib.error import HTTPError
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

WALL = 'https://www.nike.com/w/basketball-shoes-3glsmzy7ok'
API = 'https://api.nike.com'
OUTPUT = Path(__file__).resolve().parents[1] / 'data' / 'nike-usa.json'
SKU = re.compile(r'[A-Z0-9]{5,9}-[0-9]{3}\Z')
NEXT_DATA = re.compile(r'<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
CODE = re.compile(r'extra (\d{1,2}(?:\.\d+)?)% off (?:w/|with) code ([a-z0-9_-]+)', re.I)
UTC = timezone.utc


def iso(date):
    return date.astimezone(UTC).isoformat(timespec='seconds').replace('+00:00', 'Z')


def date_value(value):
    date = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if date.tzinfo is None:
        raise ValueError('Falta la zona horaria.')
    return date


def get(url):
    host = urlsplit(url).hostname
    if host not in ('www.nike.com', 'api.nike.com') or urlsplit(url).scheme != 'https':
        raise ValueError('Dominio de origen inválido.')
    headers = {'User-Agent': 'ShowtimeCatalog/1.0 (+https://showtimesportstore.com.ar)'}
    if host == 'api.nike.com':
        headers['nike-api-caller-id'] = 'showtimesportstore.com.ar'
    for attempt in range(2):
        try:
            with urlopen(Request(url, headers=headers), timeout=25) as response:
                if urlsplit(response.geturl()).hostname != host:
                    raise ValueError('Redirección fuera del origen.')
                now = datetime.now(UTC)
                age = max(0, int(response.headers.get('Age', 0)))
                from datetime import timedelta
                observed = now - timedelta(seconds=age)
                if response.headers.get('Date'):
                    observed = min(observed, parsedate_to_datetime(response.headers['Date']))
                if (now-observed).total_seconds() >= 86400:
                    raise ValueError('La respuesta de Nike tiene más de 24 horas.')
                return response.read().decode('utf-8'), iso(observed)
        except HTTPError as exc:
            if exc.code not in (502, 503, 504) or attempt:
                raise
        except (TimeoutError, OSError):
            if attempt:
                raise
        time.sleep(2)


def page_props(html):
    match = NEXT_DATA.search(html)
    if not match:
        raise ValueError('La página no contiene datos de catálogo.')
    return json.loads(match[1])['props']['pageProps']


def next_url(value):
    if not value:
        return None
    url = urljoin(API, value)
    parsed = urlsplit(url)
    if (parsed.scheme, parsed.netloc) != ('https', 'api.nike.com') or not parsed.path.startswith('/discover/product_wall/v1/marketplace/US/language/en/'):
        raise ValueError('Enlace de paginación fuera del catálogo Nike US.')
    return url


def scan_wall(fetch):
    # The HTML wall and its JSON continuation can be served by different CDN
    # caches. Follow the continuation's own previous link to get page one
    # from the same result set as its following pages.
    html, stamp = fetch(WALL)
    state = page_props(html)['initialState']
    if state['localization']['country'].upper() != 'US' or state['localization']['currency'] != 'USD':
        raise ValueError('La página inicial no corresponde a Estados Unidos.')
    wall = state['Wall']
    first_next = next_url(wall['pageData']['next'])
    rows, visited, totals, problems = {}, set(), set(), []
    url = WALL
    if first_next:
        try:
            second, _ = fetch(first_next)
            prev = next_url(json.loads(second)['pages']['prev'])
            if prev:
                url = prev
        except (KeyError, OSError, TypeError, ValueError):
            pass  # Keep verifiable HTML rows even when pagination is broken.
    count, info = 0, wall['pageData']
    while url:
        if url in visited:
            problems.append('Nike repitió una página.')
            break
        try:
            if url == WALL:
                page, info = wall, wall['pageData']
            else:
                body, stamp = fetch(url)
                page = json.loads(body)
                if page['marketplace'] != 'US' or page['language'] != 'en':
                    raise ValueError('Nike devolvió otro mercado.')
                info = page['pages']
            groups = [g['products'] for g in page['productGroupings'] if g.get('products')]
            if not groups or not info['totalResources']:
                raise ValueError('Página vacía o sin total verificable.')
            totals.add(info['totalResources'])
            for products in groups:
                for row in products:
                    rows.setdefault(row['productCode'], (row, stamp))
            visited.add(url)
            count += len(groups)
            url = next_url(info['next'])
        except (KeyError, OSError, TypeError, ValueError) as exc:
            problems.append(str(exc))
            break
    if count not in totals or len(visited) != info.get('totalPages'):
        problems.append(f'Paginación parcial: {count} grupos, totales declarados {sorted(totals)}.')
    drift = len(totals) > 1
    return rows, len(visited), problems, drift


def listing(fetch=get):
    rows, pages, problems, drift = scan_wall(fetch)
    if drift and not problems:
        # Regional CDN caches can advertise two totals for the same complete
        # cursor chain. Accept it only after seeing the same SKU set in a
        # second independent traversal which also reaches the terminal page.
        checked, checked_pages, repeated_problems, _ = scan_wall(fetch)
        if repeated_problems or checked_pages != pages or checked.keys() != rows.keys():
            problems.extend(repeated_problems or ['Los resultados cambiaron entre las dos revisiones de Nike.'])
        rows.update(checked)
    return rows, pages, problems


def detail_group(url, fetch=get):
    body, stamp = fetch(url)
    props = page_props(body)
    if props['marketPlace'] != 'US':
        raise ValueError('Ficha de otro mercado.')
    rows = {}
    for group in props['productGroups']:
        for sku, row in group['products'].items():
            if sku == row.get('styleColor') and SKU.fullmatch(sku):
                rows[sku] = row
    if not rows:
        raise ValueError('La ficha no contiene variantes identificables.')
    return rows, stamp


def amount(value):
    return value if type(value) in (int, float) and math.isfinite(value) and value > 0 else None


def category(row, detail):
    description = ' '.join(str(x or '') for x in (row['copy']['subTitle'], detail.get('groupLabel'), *(detail.get('genders') or [])))
    if re.search(r'kid|child|baby|toddler|boys|girls|infant', description, re.I):
        return 'Niños'
    if re.search(r'adult|\b(?:men|women|unisex)\b', description, re.I):
        return 'Adultos'
    return 'Sin especificar'


def image_urls(row, detail):
    images = row.get('colorwayImages') or {}
    candidates = [images.get('squarishURL'), images.get('portraitURL')]
    for media in detail.get('contentImages') or []:
        if media.get('cardType') == 'image':
            props = media.get('properties') or {}
            candidates.append(((props.get('squarish') or props.get('portrait') or {}).get('url')))
    return list(dict.fromkeys(url for url in candidates if isinstance(url, str) and url.startswith('https://static.nike.com/')))


def prices(row, detail, stamp):
    price = row.get('prices') or {}
    current = amount(price.get('currentPrice')) if price.get('currency') == 'USD' else None
    original = amount(price.get('initialPrice')) if price.get('currency') == 'USD' else None
    terms, coupons = [], []
    when = date_value(stamp)
    # The wall associates each message with this exact SKU. Never use sitewide banners.
    for promo in (row.get('promotions') or {}).get('visibilities') or []:
        title = promo.get('title','').strip()
        start, end = promo.get('visibilityStartDate'), promo.get('visibilityEndDate')
        if not title or not start or not end or not date_value(start) <= when < date_value(end):
            continue
        terms.append({'title': title, 'startsAt': start, 'endsAt': end})
        code = CODE.fullmatch(title)
        if code and 0 < float(code[1]) < 100:
            coupons.append({'code': code[2].upper(), 'percent': float(code[1]), 'startsAt': start, 'endsAt': end})
        elif re.search(r'price in (?:bag|cart)|extra\s+[\d.]+%', title, re.I):
            # A hidden bag price or an extra reduction with unclear mechanics needs a quote.
            current = None
    blocked = 'PROMOS_EXCLUDED' in (row.get('featuredAttributes') or []) or detail.get('isPromoExclusion') is True
    if detail and current is not None:
        other = detail.get('prices') or {}
        if other.get('currency') != 'USD' or amount(other.get('currentPrice')) != current:
            current = None
    return original, current, coupons[0] if len(coupons) == 1 and not blocked else None, terms


def make_product(row, stamp, detail=None, detail_stamp=None):
    detail = detail or {}
    sku = row['productCode']
    url = (row.get('pdpUrl') or {}).get('url','')
    if not SKU.fullmatch(sku) or row['productType'] != 'FOOTWEAR' or row['productSubType'] != 'STANDARD':
        return None
    parsed = urlsplit(url)
    if parsed.scheme != 'https' or parsed.netloc != 'www.nike.com':
        return None
    if not (parsed.path.startswith('/t/') and parsed.path.endswith('/'+sku) or parsed.path.startswith('/launch/t/')):
        return None
    title = row['copy']['title']
    subtitle = row['copy']['subTitle']
    if re.search(r'\b(mules?|slides?|hyperboot)\b', title+' '+subtitle, re.I):
        return None
    if detail and detail.get('styleColor') != sku:
        raise ValueError('La ficha no corresponde al código de color.')
    # Keep shoes classified into Nike’s basketball wall. Omit explicitly lifestyle-only products.
    if detail.get('sportTags') and 'Basketball' not in detail['sportTags'] and 'basketball' not in subtitle.lower():
        return None
    original, current, coupon, terms = prices(row, detail, stamp)
    statuses = {'BUYABLE_BUY':'available', 'OUT_OF_STOCK':'sold_out', 'SOLD_OUT':'sold_out',
                'NOTIFY_ME':'coming_soon', 'COMING_SOON':'coming_soon'}
    availability = statuses.get(detail.get('statusModifier'), 'unknown')
    if availability == 'unknown' and {'COMING_SOON','SNKRS_COMING_SOON'} & set(row.get('featuredAttributes') or []):
        availability, detail_stamp = 'coming_soon', stamp
    if detail.get('isRestrictedAccess') or detail.get('isMemberProduct'):
        availability = 'unknown'
    sizes = [s.get('localizedLabel') or s.get('label') for s in (detail.get('sizes') or []) if s.get('status') == 'ACTIVE']
    sizes = list(dict.fromkeys(s for s in sizes if isinstance(s, str) and s)) if availability == 'available' else []
    return {'sku':sku, 'name':title, 'line':re.split(r'\s+["“]', title, maxsplit=1)[0], 'color':row['displayColors']['colorDescription'],
            'category':category(row, detail), 'subtitle':subtitle, 'images':image_urls(row, detail), 'url':url,
            'originalUsd':original, 'currentUsd':current, 'promotion':coupon, 'promotionNotices':terms,
            'sizes':sizes, 'availability':availability, 'verifiedAt':stamp, 'stockVerifiedAt':detail_stamp}


def refresh(previous, fetch=get):
    attempt = iso(datetime.now(UTC))
    prior = {p['sku']:p for p in previous.get('products', [])}
    products = prior.copy()
    issues = []
    pages, seen = 0, 0
    try:
        wall, pages, page_issues = listing(fetch)
        issues.extend(page_issues)
        seen = len(wall)
        groups = {}
        for row, _ in wall.values():
            if row.get('productSubType') == 'STANDARD' and (row.get('pdpUrl') or {}).get('url','').startswith('https://www.nike.com/t/'):
                groups.setdefault(row['groupKey'],row['pdpUrl']['url'])
        # Group pages carry distinct, style-keyed detail for sibling colorways.
        details = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            tasks = {pool.submit(detail_group, url, fetch):key for key,url in groups.items()}
            for task in concurrent.futures.as_completed(tasks):
                key = tasks[task]
                try:
                    rows, stamp = task.result()
                    for sku, row in rows.items():
                        if sku not in details or details[sku][1] < stamp:
                            details[sku] = row, stamp
                except (KeyError, OSError, TypeError, ValueError) as exc:
                    issues.append(f'{key}: {exc}')
        for sku, (wall_row, wall_stamp) in wall.items():
            detail, stamp = details.get(sku,(None,None))
            row = make_product(wall_row, wall_stamp, detail, stamp)
            if row is None:
                continue
            if not stamp and row['availability'] == 'unknown' and sku in prior:
                # Price was checked on the wall. Stock and sizes retain their own clock.
                for field in ('availability','sizes','stockVerifiedAt'):
                    row[field] = prior[sku][field]
            products[sku] = row
        # An absent listing is never proof of no stock. Only explicit SKU evidence
        # can update an old variant; its price/offer timestamp is never renewed here.
        for sku in prior.keys() - wall.keys():
            detail, stamp = details.get(sku,(None,None))
            if detail and detail.get('statusModifier') in ('OUT_OF_STOCK','SOLD_OUT'):
                products[sku] = {**prior[sku], 'availability':'sold_out', 'sizes':[], 'stockVerifiedAt':stamp}
    except (KeyError, OSError, TypeError, ValueError) as exc:
        issues.append(str(exc))
    if not products and not issues:
        issues.append('No se obtuvieron variantes verificables.')
    return {'schema':1,'lastAttemptAt':attempt,'lastSuccessAt':previous.get('lastSuccessAt') if issues else iso(datetime.now(UTC)),
            'complete':not issues, 'pages':pages, 'sourceVariants':seen,'issues':issues, 'products':list(products.values())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,default=OUTPUT)
    args = parser.parse_args()
    path = args.output
    previous = json.loads(path.read_text()) if path.exists() else {}
    result = refresh(previous)
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False, encoding='utf-8') as stream:
        json.dump(result,stream,ensure_ascii=False,separators=(',',':'), allow_nan=False)
        stream.write('\n')
    os.replace(stream.name,path)
    print(f"{result['pages']} páginas, {len(result['products'])} variantes, {len(result['issues'])} incidencias.")
    for issue in result['issues']:
        print(issue,file=sys.stderr)
    return 0 if result['complete'] else 2


if __name__ == '__main__':
    sys.exit(main())
