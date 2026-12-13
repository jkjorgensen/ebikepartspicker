"""Generate /builds/ pages from data/featured-builds.json. Called from build_seo.py."""
import json, os, html, shutil

YT_JS = (
    "<script>(function(){document.querySelectorAll('[data-yt]').forEach(function(btn){"
    "btn.addEventListener('click',function(){var id=btn.getAttribute('data-yt');"
    "var title=btn.getAttribute('data-yt-title')||'YouTube video';"
    "var wrap=btn.parentNode;var ifr=document.createElement('iframe');"
    "ifr.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1';"
    "ifr.title=title;ifr.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';"
    "ifr.setAttribute('allowfullscreen','');ifr.setAttribute('referrerpolicy','strict-origin-when-cross-origin');"
    "ifr.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0';"
    "wrap.replaceChildren(ifr);});});})();</script>"
)

FIT_PHRASE = {
    'confirmed': 'Confirmed fit',
    'requires_mod': 'Requires modification',
    'likely_verify': 'Fit needs a check',
    'likely': 'Likely fit — verify',
    'no_fit': 'Listed as no fit',
    'unknown': 'Fit not confirmed',
}

def load(root):
    path = os.path.join(root, 'data', 'featured-builds.json')
    return json.load(open(path)).get('builds') or []

def by_bike(builds):
    out = {}
    for b in builds:
        out.setdefault(b['bike_id'], []).append(b)
    return out

def pid_index(snap):
    idx = {}
    for c in snap['cats']:
        for o in c['opts']:
            idx[o['pid']] = {
                'cat': c['id'],
                'cat_name': c['name'],
                'name': o['name'],
                'fit': o.get('fit') or {},
                'img': o.get('img') or '',
            }
    return idx

def resolve_parts(build, pidx):
    bike = build['bike_id']
    rows = []
    for raw in build.get('parts') or []:
        row = {
            'name': raw['name'],
            'note': raw.get('note') or '',
            'pid': raw.get('pid') or None,
            'picker_ok': False,
            'info': None,
            'fit': None,
        }
        if row['pid']:
            info = pidx.get(row['pid'])
            if not info:
                row['note'] = (row['note'] + ' ' if row['note'] else '') + 'Catalog id was not found; link omitted.'
                row['pid'] = None
            else:
                row['info'] = info
                row['fit'] = info['fit'].get(bike, 'unknown')
                allow = raw.get('picker', True)
                row['picker_ok'] = bool(allow and row['fit'] == 'confirmed')
        rows.append(row)
    # Picker can hold only one part per category.
    counts = {}
    for r in rows:
        if r['picker_ok']:
            counts[r['info']['cat']] = counts.get(r['info']['cat'], 0) + 1
    clashes = {c for c, n in counts.items() if n > 1}
    if clashes:
        for r in rows:
            if r['picker_ok'] and r['info']['cat'] in clashes:
                r['picker_ok'] = False
                extra = 'The picker can only hold one part in this category, so this part is not auto-loaded.'
                r['note'] = (r['note'] + ' ' if r['note'] else '') + extra
    return rows, sorted(clashes)

def yt_embed(sources, e):
    src = next((s for s in sources if s.get('youtube_id')), None)
    if not src:
        return ''
    vid = src['youtube_id']
    title = src.get('youtube_title') or src.get('label') or 'YouTube video'
    thumb = f'https://i.ytimg.com/vi/{e(vid)}/hqdefault.jpg'
    return (
        f'<div class="yt-lite"><button type="button" class="yt-lite-btn" data-yt="{e(vid)}" data-yt-title="{e(title)}" aria-label="Play video: {e(title)}">'
        f'<img src="{thumb}" alt="" width="480" height="360" decoding="async" loading="lazy">'
        f'<span class="yt-lite-play" aria-hidden="true"></span>'
        f'<span class="yt-lite-cap">{e(title)}</span>'
        f'</button></div>'
    )

def sources_html(sources, e):
    lis = []
    for s in sources:
        lis.append(f'<li><a href="{e(s["url"])}" rel="noopener" target="_blank">{e(s["label"])}</a></li>')
    return '<ul class="fb-sources">' + ''.join(lis) + '</ul>'

def strip_html(builds, e):
    if not builds:
        return ''
    lis = []
    for b in builds:
        n = len(b.get('parts') or [])
        lis.append(
            f'<li><a href="/builds/{e(b["id"])}/">{e(b["title"])}</a>'
            f' <span class="sp-chk">{n} sourced part{"s" if n != 1 else ""}</span></li>'
        )
    return (
        '<section class="fb-strip">'
        '<h2>Featured builds</h2>'
        f'<ul class="seo-links">{"".join(lis)}</ul>'
        '<p><a href="/builds/">All featured builds</a></p>'
        '</section>'
    )

def generate(ctx):
    """Build /builds/ index and per-build pages; return (urls, builds, by_bike)."""
    ROOT, SNAP, e, page, builder, BASE, BK = (
        ctx['ROOT'], ctx['SNAP'], ctx['e'], ctx['page'], ctx['builder'], ctx['BASE'], ctx['BK']
    )
    STOCK_CHECKED = ctx['STOCK_CHECKED']
    builds = load(ROOT)
    pidx = pid_index(SNAP)
    urls = []

    # Index
    cards = []
    for b in builds:
        n = len(b.get('parts') or [])
        bike_name = (BK.get(b['bike_id']) or {}).get('name') or b.get('bike_label') or b['bike_id']
        yt = next((s for s in b.get('sources') or [] if s.get('youtube_id')), None)
        media = ''
        if yt:
            media = (
                f'<p class="fb-card-media"><a href="/builds/{e(b["id"])}/">Watch the source video on the build page</a></p>'
            )
        cards.append(
            f'<li class="fb-card"><h2><a href="/builds/{e(b["id"])}/">{e(b["title"])}</a></h2>'
            f'<p class="fb-meta">{e(b["creator"])} · {e(b.get("bike_label") or bike_name)} · {e(b.get("source_date_label") or "Date not stated")}</p>'
            f'<p>{e(b.get("blurb") or "")}</p>'
            f'<p class="sp-chk">{n} sourced part{"s" if n != 1 else ""}</p>{media}</li>'
        )
    index_body = (
        '<h1>Featured builds</h1>'
        '<p class="seo-lede">Builds from riders and channels who published a parts list. '
        'A part is listed only when they named it in the source below. Lists can be partial. '
        'We do not use their photos. Linked parts go to our catalog pages when the same part is listed there. '
        'Pick these parts loads only confirmed catalog matches into the builder.</p>'
        f'<ul class="fb-index">{"".join(cards)}</ul>'
    )
    urls.append(page(
        '/builds/',
        'Featured e-moto builds | eBikePartsPicker',
        'Sourced parts lists from notable e-moto riders and YouTube channels, linked to fit-checked catalog pages when the same part is listed.',
        index_body,
        [('Home', '/'), ('Featured builds', '/builds/')],
    ))

    # Detail pages
    for b in builds:
        rows, clashes = resolve_parts(b, pidx)
        bike = BK.get(b['bike_id']) or {}
        bike_name = bike.get('name') or b.get('bike_label') or b['bike_id']
        sel = {}
        for r in rows:
            if r['picker_ok']:
                sel[r['info']['cat']] = r['pid']
        items = []
        for r in rows:
            fit_html = ''
            link = e(r['name'])
            if r['pid'] and r['info']:
                href = f'/parts/{e(r["info"]["cat"])}/{e(r["pid"])}/'
                link = f'<a href="{href}">{e(r["name"])}</a>'
                phrase = FIT_PHRASE.get(r['fit'], 'Fit not confirmed')
                cls = 'fb-fit fb-fit-' + (r['fit'] or 'unknown')
                fit_html = f'<span class="{cls}">{e(phrase)}</span>'
            note = f'<p class="fb-note">{e(r["note"])}</p>' if r['note'] else ''
            items.append(f'<li class="fb-part"><div class="fb-part-n">{link}{fit_html}{note}</div></li>')
        cta = ''
        if sel:
            cta = (
                f'<p class="seo-cta"><a class="cta" href="{e(builder(b["bike_id"], sel))}">Pick these parts</a>'
                f' <span class="sp-chk">Loads {len(sel)} confirmed catalog match{"es" if len(sel) != 1 else ""} into the builder. '
                'Other sourced parts stay on this list.</span></p>'
            )
        else:
            cta = '<p class="sp-chk">None of the sourced parts are a confirmed catalog match that can be loaded into the picker yet. The list below is still from the source.</p>'
        bike_note = f'<p class="fb-bike-note">{e(b["bike_note"])}</p>' if b.get('bike_note') else ''
        clash_note = ''
        if clashes:
            clash_note = '<p class="fb-note">The builder can only hold one part per category, so some confirmed matches were left out of Pick these parts.</p>'
        more = (
            f'<p>More: <a href="/bikes/{e(b["bike_id"])}/">all {e(bike_name)} parts</a>'
            f' · <a href="/builds/">all featured builds</a></p>'
        )
        body = (
            f'<h1>{e(b["title"])}</h1>'
            f'<p class="fb-meta">{e(b["creator"])} · {e(b.get("bike_label") or bike_name)} · {e(b.get("source_date_label") or "Date not stated")}</p>'
            f'<p class="seo-lede">{e(b.get("blurb") or "")}</p>{bike_note}'
            f'{yt_embed(b.get("sources") or [], e)}'
            f'<h2>Source</h2>{sources_html(b.get("sources") or [], e)}'
            f'<h2>Sourced parts</h2>'
            '<p class="sp-chk">Named in the source above. Catalog links are conservative matches to the same part. '
            f'Prices and stock on linked parts were last checked {e(STOCK_CHECKED)} and are not what the creator paid.</p>'
            f'{cta}{clash_note}<ul class="fb-parts">{"".join(items)}</ul>{more}{YT_JS if any(s.get("youtube_id") for s in (b.get("sources") or [])) else ""}'
        )
        og = BASE + f'/img/og/{b["bike_id"]}.jpg' if os.path.exists(os.path.join(ROOT, 'img', 'og', b['bike_id'] + '.jpg')) else None
        urls.append(page(
            f'/builds/{b["id"]}/',
            f'{b["title"]} — sourced parts | eBikePartsPicker',
            f'{b["creator"]}: {b.get("blurb") or b["title"]} {len(rows)} sourced parts, with catalog links when the same part is listed.',
            body,
            [('Home', '/'), ('Featured builds', '/builds/'), (b['title'], f'/builds/{b["id"]}/')],
            og,
        ))

    # Drop stale build folders from older runs
    keep = {b['id'] for b in builds}
    bdir = os.path.join(ROOT, 'builds')
    if os.path.isdir(bdir):
        for name in os.listdir(bdir):
            p = os.path.join(bdir, name)
            if os.path.isdir(p) and name not in keep:
                shutil.rmtree(p)

    print('featured builds:', len(builds), 'pages', len(urls))
    return urls, builds, by_bike(builds)
