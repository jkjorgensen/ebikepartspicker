"""Generate static crawlable pages from the app data. Run: python scripts/seo_extract.py /tmp/seo.json && python scripts/build_seo.py /tmp/seo.json"""
import json,sys,os,html,shutil,urllib.parse,re
D=json.load(open(sys.argv[1])); ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE='https://ebikepartspicker.net'; V='4.17.44'; IMGV='4.5.0'; TODAY='2026-12-12'; STOCK_CHECKED='Dec 12, 2026'
# PWA service-worker registration snippet (plain string, NOT an f-string:
# its braces would break the page() f-string below).
SWREG="<script>if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){});});}</script>"
# PWA install banner is off for now (Josh, Nov 17). Keep the manifest and
# service worker so it can come back later. preventDefault stops the browser
# native mini-infobar; do not call prompt(). Plain string, not an f-string.
NOPROMPT="<script>window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();});</script>"
e=lambda s: html.escape(str(s if s is not None else ''),quote=True)
money=lambda p: '${:,.0f}'.format(p) if p is not None else ''

def load_buy_urls():
  raw=open(os.path.join(ROOT,'buy.js')).read()
  m=re.search(r'var BUY_URLS\s*=\s*(\{.*?\});\s*\n', raw, re.S)
  if not m: raise SystemExit('could not parse BUY_URLS from buy.js')
  obj=re.sub(r',\s*}', '}', m.group(1), count=1)
  return json.loads(obj)
BUY_URLS=load_buy_urls()
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import seo_growth as G  # Nov 28: price-drop badges, partner buy buttons, bike FAQ/compare
def bike_buy_html(bid, name):
  """Same markup as buy.js buyBikeEl(bid, name): .buybox/.buybtn, rel=sponsored + disclosure for affiliate/Voro links."""
  buy=BUY_URLS.get(bid)
  if not buy or not buy.get('url'): return ''
  aff=bool(buy.get('aff')) or ('sjv.io' in buy['url'])
  rel='noopener sponsored' if aff else 'noopener'
  out=['<div class="buybox">',
       f'<a class="buybtn" href="{e(buy["url"])}" target="_blank" rel="{rel}">Buy the {e(name)} \u2014 {e(buy.get("source") or "store")}</a>']
  if aff:
    out.append('<a class="buyalt" href="/affiliate-disclosure">Affiliate link \u2014 disclosure</a>')
  if buy.get('alt'):
    out.append(f'<a class="buyalt" href="{e(buy["alt"])}" target="_blank" rel="noopener">Also at {e(buy.get("altSource") or "another store")}</a>')
  out.append('</div>')
  return ''.join(out)

FONTQ='https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap'
FONTS=(\
'<link rel="preconnect" href="https://fonts.googleapis.com">\n'
'<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
f'<link rel="preload" as="style" href="{FONTQ}">\n'
f'<link href="{FONTQ}" rel="stylesheet" media="print" onload="this.media=\'all\'">\n'
f'<noscript><link href="{FONTQ}" rel="stylesheet"></noscript>\n')
def thumb_src(img):
  if not img: return img
  base=os.path.splitext(os.path.basename(img))[0]
  tpath=f'img/parts/thumbs/{base}.webp'
  if os.path.exists(os.path.join(ROOT,tpath)): return tpath
  webp=os.path.splitext(img)[0]+'.webp'
  if img.endswith(('.jpg','.jpeg','.png','.gif')) and os.path.exists(os.path.join(ROOT,webp)): return webp
  return img
def img96(src, alt):
  return f'<img src="/{e(thumb_src(src))}" alt="{e(alt)}" loading="lazy" decoding="async" width="96" height="96">'
SNAP=json.load(open(os.path.join(ROOT,'data','seo-fit-snapshot.json')))
FIT={o['pid']:o['fit'] for c in SNAP['cats'] for o in c['opts']}
# Nov 28 audit P1 (1b): the "stock checked" date follows the newest per-part stockChk in the data
# (written by tools/stock_check.py --apply), not a hand-edited constant. Synced into data.js and
# index.html at the end of this script, so home, FAQ, FAQ schema, bike/category pages and part pages agree.
def _last_stock_check():
  from datetime import datetime
  ds=sorted({o.get('stockChk') for c in SNAP['cats'] for o in c['opts'] if re.fullmatch(r'\d{4}-\d{2}-\d{2}',o.get('stockChk') or '')})
  if not ds: return None
  d=datetime.strptime(ds[-1],'%Y-%m-%d'); return d
_lsc=_last_stock_check()
if _lsc: STOCK_CHECKED=_lsc.strftime('%b ')+str(_lsc.day)+_lsc.strftime(', %Y')
def fitattrs(pid):
  f=FIT.get(pid,{}); g=lambda st:' '.join(k for k,v in f.items() if v==st)
  return f' data-pid="{e(pid)}" data-fit="{g("confirmed")}" data-mod="{g("requires_mod")}" data-no="{g("no_fit")}"'
TOOLS='<div class="ux-tools"><button type="button" class="ux-sbtn" data-ux-search aria-label="Search parts, bikes and categories"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="ux-sbtn-t">Search</span><kbd>/</kbd></button><button type="button" class="ux-bike" data-ux-bike><span class="ux-bike-t">Pick your bike</span></button></div>'
CAT={c['id']:c for c in D['cats']}; BK={b['id']:b for b in D['bikes']}
TIER={'budget':'Budget','smart':'Smart money','dream':'Dream'}
def host(u):
  try:
    q=urllib.parse.urlparse(u)
    if 'sjv.io' in q.netloc: return 'Voro Motors'
    return q.netloc.replace('www.','')
  except Exception: return 'retailer'
def buy(pr,label=None):
  if not pr or not pr.get('url'): return ''
  vendor = pr.get('v') or host(pr['url'])
  if pr.get('aff'): return f'<a class="sbuy sbuy-voro" href="{e(pr["url"])}" rel="sponsored noopener" target="_blank">Buy at {e(vendor)}</a> <a class="sp-chk" href="/affiliate-disclosure">(affiliate link)</a>'
  return f'<a class="sbuy" href="{e(pr["url"])}" rel="noopener" target="_blank">View at {e(vendor)}</a>'
def fit_title(t,mx=60):
  """Shorten titles without ever emitting an ellipsis.
  Prefer <=60 chars by dropping middle phrases. Compare titles with two
  bike names may stay <=70 so a name is not cut off. Long product names
  are trimmed at a word boundary, with no trailing '…'.
  The old ': Parts List & Total' → ' Build' replacement is gone: the guide
  template already contains 'Build' and it produced 'Build Build'."""
  if len(t)<=mx: return t
  for a,b in [(' — Fitment, Specs & Prices',' — Fit & Prices'),(' | Fit-Checked, Prices Checked',''),(' Upgrades & Parts',' Parts'),(': Which Bikes They Fit',''),(' Fit-Checked Parts by Goal',' Parts by Goal'),(' Parts by Goal',' Parts'),(' Upgrades',''),(' — Fit & Prices','')]:
    if len(t)<=mx: break
    t=t.replace(a,b)
  if len(t)<=mx: return t
  if ' vs ' in t and len(t)<=70: return t
  suf=' | eBikePartsPicker'
  main=t[:-len(suf)] if t.endswith(suf) else t
  room=mx-len(suf) if t.endswith(suf) else mx
  if len(main)>room:
    cut=main[:room].rsplit(' ',1)[0].rstrip(' ,-|/:(—')
    main=cut if cut else main[:room].rstrip(' ,-|/:(—')
    drop={'for','the','and','or','of','to','with','on','in','by','at','vs','&','|','-','/','+'}
    while main:
      last=main.split()[-1]
      if last.lower().rstrip(' ,-|/:(—') in drop or last in {'&','|','-','/','+'}:
        main=' '.join(main.split()[:-1]).rstrip(' ,-|/:(—')
      else:
        break
  return main+suf if t.endswith(suf) else main
def fit_desc(d,mn=50,mx=160):
  d=re.sub(r'\s+',' ',d or '').strip()
  if len(d)>mx: d=d[:mx-1].rsplit(' ',1)[0].rstrip(' ,;:.(—-')+'…'
  if len(d)<mn: d=(d+' Fit-checked e-moto parts, prices and builds on eBikePartsPicker.').strip()
  return d
def builder(bid,sel=None):
  h={'b':bid}; 
  if sel: h['s']=sel
  return '/#'+urllib.parse.quote(json.dumps(h,separators=(',',':')),safe='{}":,')
def page(path,title,desc,body,crumbs,img=None,ld_extra=None,preload='',robots=None):
  title=fit_title(title); desc=fit_desc(desc)
  url=BASE+path; img=img or BASE+'/img/bikes/og-ventus-plus.jpg'
  bl={"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":i+1,"name":n,"item":BASE+u} for i,(n,u) in enumerate(crumbs)]}
  lds=[bl]+(ld_extra or [])
  cr=' <span>/</span> '.join(f'<a href="{e(u)}">{e(n)}</a>' for n,u in crumbs[:-1])+f' <span>/</span> {e(crumbs[-1][0])}'
  nav='<a href="/builds/">Featured builds</a>'+''.join(f'<a href="/{s}">{t}</a>' for s,t in [x for x in [('about','About'),('fitment-methodology','Fitment methodology'),('affiliate-disclosure','Affiliate disclosure'),('privacy','Privacy'),('terms','Terms'),('contact','Contact')] if os.path.exists(os.path.join(ROOT,x[0]+'.html'))])
  AFF=' (<a href="/affiliate-disclosure">disclosure</a>)' if os.path.exists(os.path.join(ROOT,'affiliate-disclosure.html')) else ''
  out=f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title>{('<meta name="robots" content="'+e(robots)+'">') if robots else ''}<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="eBikePartsPicker"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{url}"><meta property="og:image" content="{e(img)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{e(title)}"><meta name="twitter:description" content="{e(desc)}"><meta name="twitter:image" content="{e(img)}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M13 2 4 14h6l-1 8 9-12h-6l1-8z' fill='%23c8f04a'/%3E%3C/svg%3E">
<link rel="manifest" href="/manifest.json">
<meta name="theme-color" content="#0b0d10">
<link rel="apple-touch-icon" href="/img/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="eBikePartsPicker">
<link rel="stylesheet" href="/styles.css?v={V}">
<link rel="stylesheet" href="/ui-polish.css?v={V}">
{FONTS}{preload}
<script type="application/ld+json">{json.dumps(lds if len(lds)>1 else bl,ensure_ascii=False)}</script>
</head><body class="tp seo">
<header class="tp-head"><a class="tp-brand" href="/">eBikePartsPicker</a>{TOOLS}<a class="tp-back" href="/">Open the parts builder \u2192</a></header>
<main class="tp-main seo-main"><nav class="crumbs">{cr}</nav>{body}
<p class="seo-fine">Prices and stock were checked on the retailer\u2019s page on the date shown and can change. Confirm fitment, price and stock before you buy. Some links are affiliate links{AFF}.</p></main>
<footer class="sitefoot tp-foot"><nav class="tp-nav">{nav}</nav></footer>
<script src="/ux.js?v={V}" defer></script>
<script src="/track.js?v=1" defer></script>
<script src="/view.js?v=1" defer></script>
{NOPROMPT}
{SWREG}
</body></html>
"""
  d=os.path.join(ROOT,path.strip('/')); os.makedirs(d,exist_ok=True); open(os.path.join(d,'index.html'),'w').write(out)
  return url
# Owner ride reports (data/bikes.json "owner_reports"): shown verbatim as owner data points, never as specs.
_BJ=json.load(open(os.path.join(ROOT,'data','bikes.json')))
OWNER_REPORTS={b['id']:b.get('owner_reports') or [] for b in (_BJ['bikes'] if isinstance(_BJ,dict) else _BJ)}
def owner_reports_html(bid):
  rs=OWNER_REPORTS.get(bid) or []
  if not rs: return ''
  li=''.join(f'<li>{e(r["text"])}</li>' for r in rs)
  return f'<section class="seo-owner"><h2>Owner range reports</h2><ul>{li}</ul><p class="sp-chk">Owner-reported, not a manufacturer spec or a lab test.</p></section>\n'
urls=[]
NOINDEX=set()
KIND={'onewheel':'board','antic':'electric mini bike'}  # hero alt text by bike class
THIN=10  # fewer confirmed+mod parts than this: noindex, omit from /bikes/ and the sitemap
def bike_price(b):
  if b['price'] is None: return 'Price not yet verified'
  t={'msrp':' MSRP','voro':' at Voro Motors'}.get(b['src'],'')
  return money(b['price'])+t
def partrow(p,bid):
  pr=p['price']; img=img96(p["img"], f'{p["name"]} for the {BK[bid]["name"]}') if p['img'] else '<span class="sp-noimg"></span>'
  st='<span class="sp-mod">Requires modification</span>' if p['status']!='confirmed' else ('<span class="sp-uni">Universal fit</span>' if 'universal' in p.get('note','').lower() else '')
  price=f'<span class="sp-price">{money(pr["p"])}</span>{G.drop_html(pr,TODAY)}<span class="sp-chk">{e(pr.get("v") or "")}{(", checked "+e(pr["chk"])) if pr.get("chk") else ""}</span>' if pr and pr.get('p') is not None else '<span class="sp-chk">Price not listed</span>'
  return f'<li class="sp-row">{img}<div class="sp-info"><strong><a class="sp-pl" href="/parts/{e(p["cat"])}/{e(p["pid"])}/">{e(p["name"])}</a></strong>{st}<div>{price}</div></div><div class="sp-act">{buy(pr)}<a class="sp-open" href="{e(builder(bid,{p["cat"]:p["pid"]}))}">Add to build</a></div></li>'
guides_by_bike={}
for g in D['guides']: guides_by_bike.setdefault(g['bike'],[]).append(g)
power_bikes={pw['bike'] for pw in D['power']}
import importlib.util as _ilu
_spec=_ilu.spec_from_file_location('featured_builds', os.path.join(ROOT,'scripts','featured_builds.py'))
_fb=_ilu.module_from_spec(_spec); _spec.loader.exec_module(_fb)
_fb_urls, FEATURED, FEATURED_BY_BIKE = _fb.generate({'ROOT':ROOT,'SNAP':SNAP,'e':e,'page':page,'builder':builder,'BASE':BASE,'BK':BK,'STOCK_CHECKED':STOCK_CHECKED})
urls.extend(_fb_urls)
seo_bikes=[b for b in D['bikes'] if len(b['parts'])>=3 or os.path.exists(os.path.join(ROOT,'bikes',b['id'],'index.html'))]
# bike pages
for b in seo_bikes:
  bid=b['id']; parts=b['parts']; cats=[]
  for c in D['cats']:
    ps=[p for p in parts if p['cat']==c['id']]
    if ps: cats.append((c,sorted(ps,key=lambda p:(not (p['price'] or {}).get('aff'),p['status']!='confirmed',(p['price'] or {}).get('p') or 9e9))))
  nconf=sum(p['status']=='confirmed' for p in parts)
  if nconf:
    pw,vf=('part','fits') if nconf==1 else ('parts','fit')
    lede=f'{nconf} aftermarket {pw} that {vf} the {e(b["name"])}: each is either listed for this bike by the seller or manufacturer, or sold as a universal-fit part. Prices were checked on the retailer\u2019s page. Pick parts to see your build\u2019s total price, weight and estimated power.'
    desc=f'{nconf} aftermarket {pw} that {vf} the {b["name"]}: suspension, wheels, brakes, controls and more, with retailer prices (stock last checked {STOCK_CHECKED}). Build and price your {b["name"]}.'
  else:
    lede=f'No aftermarket parts are confirmed to fit the {e(b["name"])} yet. Open the builder to browse unverified options, or check back as we add exact-model evidence.'
    desc=f'Build and price the {b["name"]}. No confirmed aftermarket fitment yet. Specs and a link to the parts builder are below.'
  # no real photo on file yet: neutral placeholder + default OG image (never a lookalike)
  pimg=bid if os.path.exists(os.path.join(ROOT,'img','bikes',bid+'.webp')) else 'no-photo'
  FM='<a href="/fitment-methodology">How we confirm fitment</a> \u00b7 ' if os.path.exists(os.path.join(ROOT,'fitment-methodology.html')) else ''
  spec=[('Price',bike_price(b))]+([('Peak power',f'{b["kw"]} kW')] if b.get('kw') else [])+([('Top speed',b['top'])] if b.get('top') else [])+([('Range',b['range'])] if b.get('range') else [])+([('Weight',f'{b["weight"]} lb')] if b.get('weight') else [])+([('Feature',b['feat'])] if b.get('feat') else [])
  specs=''.join(f'<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>' for k,v in spec)
  bikebuy=bike_buy_html(bid, b['name'])
  faqh,faqld=G.bike_faq(b,D,ROOT,BUY_URLS,bike_price,{c['id']:c['name'] for c in D['cats']},lambda d: os.path.isdir(os.path.join(ROOT,'compare',d)),BASE)
  gl=''.join(f'<li><a href="/guides/{bid}-{g["tier"]}/">{e(b["name"])} {e(TIER.get(g["tier"],g["tier"]))} build</a></li>' for g in guides_by_bike.get(bid,[]))
  extra=_fb.strip_html(FEATURED_BY_BIKE.get(bid,[]), e)+(f'<h2>Build guides</h2><ul class="seo-links">{gl}</ul>' if gl else '')+(f'<p><a href="/power/#{bid}">Power upgrades for the {e(b["name"])}</a></p>' if bid in power_bikes else '')+('<p><a href="/guides/">All build guides</a></p>')
  toc=' '.join(f'<a href="#{c["id"]}">{e(c["name"])}</a>' for c,_ in cats)
  secs=''.join(f'<section id="{c["id"]}" class="bk-sec" style="--n:{len(ps)}"><h2>{e(c["name"])} for the {e(b["name"])}</h2><ul class="sp-list" data-ux-fitlist>{"".join(partrow(p,bid) for p in ps)}</ul></section>' for c,ps in cats)
  body=f"""<h1>{e(b['name'])} upgrades &amp; parts</h1>
<p class="seo-lede">{lede}</p>
<figure class="seo-hero" data-ux-pagebike="{e(bid)}" data-name="{e(b['name'])}"><img src="/img/bikes/{pimg}-800.webp?v={IMGV}" srcset="/img/bikes/{pimg}-800.webp?v={IMGV} 800w, /img/bikes/{pimg}.webp?v={IMGV} 1600w" sizes="(max-width: 900px) 100vw, 720px" fetchpriority="high" decoding="async" alt="{e(b['name'])} {KIND.get(b.get('size'),'electric dirt bike')}" width="1600" height="1000"></figure>
<dl class="seo-specs">{specs}</dl>
{owner_reports_html(bid)}{bikebuy}
<p class="seo-cta"><a class="cta" href="{e(builder(bid))}">Build your {e(b['name'])}</a></p>
{extra}<nav class="seo-toc">{toc}</nav>{secs}
{faqh}{G.guide_bike_buy(b,BUY_URLS,bike_buy_html)}<p>{FM}<a href="/bikes/">All bikes</a></p>"""
  shown=parts[:100]
  il={"@context":"https://schema.org","@type":"ItemList","name":f"{b['name']} upgrades and parts","numberOfItems":len(shown),"itemListElement":[{"@type":"ListItem","position":i+1,"name":p['name']} for i,p in enumerate(shown)]}
  u=page(f'/bikes/{bid}/',f"{b['name']} Upgrades & Parts | Fit-Checked, Prices Checked | eBikePartsPicker",
    desc,
    body,[('Home','/'),('Bikes','/bikes/'),(b['name'],f'/bikes/{bid}/')],(BASE+f'/img/og/{bid}.jpg' if pimg==bid else None),[il]+([faqld] if faqld else []),preload=f'<link rel="preload" as="image" href="/img/bikes/{pimg}-800.webp?v={IMGV}" imagesrcset="/img/bikes/{pimg}-800.webp?v={IMGV} 800w, /img/bikes/{pimg}.webp?v={IMGV} 1600w" imagesizes="(max-width: 900px) 100vw, 720px" fetchpriority="high">',robots=('noindex,follow' if len(parts)<THIN else None))
  urls.append(u)
  if len(parts)<THIN: NOINDEX.add(u)
# bikes index
def _bli(bs): return ''.join(f'<li><a href="/bikes/{b["id"]}/">{e(b["name"])} upgrades &amp; parts</a> <span class="sp-chk">{sum(p["status"]=="confirmed" for p in b["parts"])} confirmed parts</span></li>' for b in bs if len(b['parts'])>=THIN)
li=_bli([b for b in seo_bikes if b.get('size') not in KIND])
for _k,_h in (('onewheel','Onewheel boards'),('antic','Antic electric mini bikes')):
  _l=_bli([b for b in seo_bikes if b.get('size')==_k])
  if _l: li+=f'</ul><h2>{_h}</h2><ul class="seo-links">{_l}'
urls.append(page('/bikes/','E-Moto Bikes: Upgrades & Parts by Model | eBikePartsPicker','Browse fit-checked aftermarket parts for the Sur-Ron Light Bee, Ultra Bee, Talaria Sting MX4, E Ride Pro and more, with checked prices.',
  f'<h1>Upgrades &amp; parts by bike</h1><ul class="seo-links">{li}</ul>',[('Home','/'),('Bikes','/bikes/')]))
# guides
for g in D['guides']:
  b=BK[g['bike']]; tn=TIER.get(g['tier'],g['tier']); tot=sum(r['p'] for r in g['rows'])
  rows=''.join(f'<li class="sp-row">'+(img96(r["img"], f'{r["name"]} for the {b["name"]}') if r['img'] else '<span class="sp-noimg"></span>')+f'<div class="sp-info"><span class="sp-cat">{e(r["cat"])}</span><strong>{e(r["name"])}</strong><div><span class="sp-price">{money(r["p"])}</span>{G.drop_html(r,TODAY)}<span class="sp-chk">{e(r["v"])}, checked {e(r["chk"])}</span></div></div><div class="sp-act">{buy(r)}</div></li>' for r in g['rows'])
  sel={}
  for bb in D['bikes']:
    if bb['id']==b['id']:
      m={p['pid']:p['cat'] for p in bb['parts']}
  for r in g['rows']:
    if r['pid'] in m: sel[m[r['pid']]]=r['pid']
  pc=''.join(f'<li>{e(x)}</li>' for x in g['pros']); cc=''.join(f'<li>{e(x)}</li>' for x in g['cons'])
  pw=f'<p><a href="/power/#{b["id"]}">Add the power upgrade for the {e(b["name"])}</a> (priced separately)</p>' if g.get('power') else ''
  body=f"""<h1>{e(b['name'])} {e(tn)} build</h1><p class="seo-lede">{e(g['blurb'])} Every part is a confirmed fit for the {e(b['name'])} (the seller listing names it) and every price was checked on the retailer\u2019s page.</p>
<ul class="sp-list">{rows}</ul>
<p class="seo-total">Parts total: <strong>{money(tot)}</strong>{(' \u00b7 With the bike ('+e(bike_price(b))+'): <strong>'+money(tot+b['price'])+'</strong>') if b['price'] else ''}</p>
<p class="seo-cta"><a class="cta" href="{e(builder(b['id'],sel))}">Customize this build</a>{(' <a class="sbuy sbuy-voro" href="'+e(b['srcUrl'])+'" rel="sponsored noopener" target="_blank">Buy the '+e(b['name'])+' at Voro Motors</a> <a class="sp-chk" href="/affiliate-disclosure">(affiliate link)</a>') if b['src']=='voro' and b['srcUrl'] and not G.is_aff_buy(BUY_URLS.get(b['id'])) else ''}</p>{G.guide_bike_buy(b,BUY_URLS,bike_buy_html)}{pw}
<div class="seo-pc"><div><h2>Pros</h2><ul>{pc}</ul></div><div><h2>Cons</h2><ul>{cc}</ul></div></div>
<p>More: <a href="/bikes/{b['id']}/">all {e(b['name'])} parts</a>{''.join(f' \u00b7 <a href="/guides/{b["id"]}-{o["tier"]}/">{e(TIER.get(o["tier"]))} build</a>' for o in guides_by_bike[b['id']] if o['tier']!=g['tier'])}</p>"""
  st={'budget':'Budget','smart':'Smart','dream':'Dream'}.get(g['tier'],tn)
  gdesc=None
  tail=f'Every part fit-confirmed, prices checked {STOCK_CHECKED}. Total {money(tot)}.'
  for k in (3,2,1,0):
    names=', '.join(r['name'] for r in g['rows'][:k])
    cand=f"{tn} {b['name']} build"+ (f": {names}." if names else ".")+f" {tail}"
    if len(cand)<=160:
      gdesc=cand; break
  if gdesc is None: gdesc=cand
  gt=f"{b['name']} {st} Build {money(tot)} | eBikePartsPicker"
  if len(gt)>60: gt=f"{b['name']} {st} {money(tot)} | eBikePartsPicker"
  urls.append(page(f'/guides/{b["id"]}-{g["tier"]}/',gt,
    gdesc,
    body,[('Home','/'),('Bikes','/bikes/'),(b['name'],f'/bikes/{b["id"]}/'),(f'{tn} build',f'/guides/{b["id"]}-{g["tier"]}/')],BASE+f'/img/og/{b["id"]}.jpg'))
# guides index
_gi=[]
for b in seo_bikes:
  gs=guides_by_bike.get(b['id']) or []
  if not gs: continue
  items=''.join(f'<li><a href="/guides/{b["id"]}-{g["tier"]}/">{e(TIER.get(g["tier"],g["tier"]))} build</a> <span class="sp-chk">{money(sum(r["p"] for r in g["rows"]))}</span></li>' for g in gs)
  _gi.append(f'<h2 id="{e(b["id"])}">{e(b["name"])}</h2><ul class="seo-links">{items}</ul>')
if _gi:
  urls.append(page('/guides/','E-Moto Build Guides | eBikePartsPicker',
    f'{len(D["guides"])} fit-checked e-moto build guides, grouped by bike, with confirmed parts and checked prices. Stock last checked {STOCK_CHECKED}.',
    f'<h1>Build guides</h1><p class="seo-lede">{len(D["guides"])} guides grouped by bike. Every part is a confirmed fit for that bike (the seller listing names it) and every price was checked on the retailer’s page.</p>'+''.join(_gi),
    [('Home','/'),('Build guides','/guides/')]))
# power
ps=''
for pw in D['power']:
  b=BK[pw['bike']]; tot=sum(r['p'] for r in pw['rows'])
  rows=''.join(f'<li class="sp-row"><span class="sp-noimg"></span><div class="sp-info"><span class="sp-cat">{e(r["cat"])}</span><strong>{e(r["name"])}</strong><div><span class="sp-price">{money(r["p"])}</span><span class="sp-chk">{e(r["v"])}, checked {e(r["chk"])}</span></div></div><div class="sp-act">{buy(r)}</div></li>' for r in pw['rows'])
  ps+=f'<section id="{b["id"]}"><h2>{e(b["name"])}: {e(pw["title"])}</h2><ul class="sp-list">{rows}</ul><p class="seo-total">Power upgrade total: <strong>{money(tot)}</strong></p><p><a href="/#power-{b["id"]}">See fit evidence, estimated system power and the limiting part</a></p></section>'
urls.append(page('/power/','E-Moto Power Upgrades: Ultra Bee & MX4 | eBikePartsPicker',
  'Sourced power-upgrade combos for the Sur-Ron Ultra Bee and Talaria Sting MX4: motor, controller, battery and harness that the sellers say work together, with checked prices.',
  f'<h1>Power upgrades</h1><p class="seo-lede">Motor, controller and battery combos are only listed when seller or manufacturer listings show the parts fit the bike and work together (voltage, connectors or harness, mounting).</p>{ps}',
  [('Home','/'),('Power upgrades','/power/')]))
# categories
for cid in [c['id'] for c in D['cats']]:
  c=CAT[cid]; rows=[]
  seen={}
  for b in D['bikes']:
    for p in b['parts']:
      if p['cat']==cid and p['status']=='confirmed': seen.setdefault(p['pid'],[p,[]])[1].append(b)
  # every listed part in this category gets an inbound link from its hub (no orphan part pages)
  snapc=next((sc for sc in SNAP['cats'] if sc['id']==cid),None)
  others=sorted([o for o in (snapc['opts'] if snapc else []) if o['pid'] not in seen],key=lambda o:o['name'].lower())
  if len(seen)<3 and not others: continue
  items=sorted(seen.values(),key=lambda x:x[0]['name'])
  li=''.join(f'<li class="sp-row" id="{e(p["pid"])}"{fitattrs(p["pid"])}>'+(img96(p["img"], p["name"]) if p['img'] else '<span class="sp-noimg"></span>')+f'<div class="sp-info"><strong><a class="sp-pl" href="/parts/{cid}/{e(p["pid"])}/">{e(p["name"])}</a></strong><div class="sp-chk">Confirmed for: '+', '.join(f'<a href="/bikes/{bb["id"]}/">{e(bb["name"])}</a>' if bb in seo_bikes else e(bb['name']) for bb in bs[:8])+(' and more' if len(bs)>8 else '')+'</div>'+(f'<div><span class="sp-price">{money(p["price"]["p"])}</span><span class="sp-chk">{e(p["price"].get("v") or "")}{", checked "+e(p["price"]["chk"]) if p["price"].get("chk") else ""}</span></div>' if p['price'] and p['price'].get('p') is not None else '')+f'</div><div class="sp-act">{buy(p["price"])}</div></li>' for p,bs in items)
  urls.append(page(f'/parts/{cid}/',f"E-Moto {c['name']} Upgrades: Which Bikes They Fit | eBikePartsPicker",
    f"{len(items)+len(others)} aftermarket {c['name'].lower()} options for Sur-Ron, Talaria, E Ride Pro and more, with the bikes each seller confirms, and retailer prices, stock last checked {STOCK_CHECKED}.",
    f'<h1>{e(c["name"])} upgrades</h1><p class="seo-lede">{e(c["blurb"])}</p>'+(f'<ul class="sp-list" data-ux-fitlist>{li}</ul>' if li else '')+(f'<h2 id="more">More {e(c["name"].lower())} listings</h2><p class="sp-chk">Fit not confirmed for a specific bike yet. Open a part to see store prices and the fit status for each bike.</p><ul class="seo-links seo-az">'+''.join(f'<li><a href="/parts/{cid}/{e(o["pid"])}/">{e(o["name"])}</a></li>' for o in others)+'</ul>' if others else ''),[('Home','/'),('Parts','/parts/'),(c['name'],f'/parts/{cid}/')]))
cats_done=[u for u in urls if '/parts/' in u]
li=''.join(f'<li><a href="{u.replace(BASE,"")}">{e(CAT[u.rstrip("/").split("/")[-1]]["name"])}</a></li>' for u in cats_done)
urls.append(page('/parts/','E-Moto Parts by Category | eBikePartsPicker','Aftermarket e-moto parts by category, with the bikes each part is confirmed to fit.',f'<h1>Parts by category</h1><ul class="seo-links">{li}</ul>',[('Home','/'),('Parts','/parts/')]))
# per-part pages: real catalog fields only; unknown values say "Not verified"; affiliate store links marked when the offer has aff
BN={b['id']:b['name'] for b in SNAP['bikes']}
seob0={b['id'] for b in seo_bikes}
SPECL=[('wtKg','Part weight',lambda v:f'{v*2.20462:.1f} lb ({v:g} kg)'),('motorKw','Motor power (continuous)',lambda v:f'{v:g} kW'),('motorPeakKw','Motor power (peak)',lambda v:f'{v:g} kW'),('ctrlMaxKw','Controller max output',lambda v:f'{v:g} kW'),('battKwh','Battery capacity',lambda v:f'{v:g} kWh'),('battMaxKw','Battery continuous output',lambda v:f'{v:g} kW'),('battPeakKw','Battery peak output',lambda v:f'{v:g} kW')]
STK={'in_stock':'In stock','out_of_stock':'Out of stock','preorder':'Pre-order','verify':'Not verified'}
STOCK_RECENT_DAYS=14
def effective_stock(o):
  """Don't publish 'Out of stock' unless the flag was checked within STOCK_RECENT_DAYS."""
  s=o.get('stock') or ''
  if s!='out_of_stock': return s
  chk=o.get('stockChk')
  if not chk: return 'verify'
  try:
    from datetime import datetime
    today=datetime.strptime(TODAY,'%Y-%m-%d').date()
    d=datetime.strptime(chk,'%Y-%m-%d').date()
    if (today-d).days>STOCK_RECENT_DAYS: return 'verify'
  except Exception:
    return 'verify'
  return s
STL={'confirmed':('yes','\u2713 Fits'),'requires_mod':('mod','Fits with modifications'),'likely_verify':('nv','Likely \u2014 verify'),'no_fit':('no','Doesn\u2019t fit')}
def plain(pr):
  if not pr.get('url'): return '<span class="sp-chk">No link on file</span>'
  vendor = pr.get('v') or host(pr.get('url',''))
  if pr.get('aff'): return f'<a class="sbuy sbuy-voro" href="{e(pr["url"])}" rel="sponsored noopener" target="_blank">View at {e(vendor)}</a> <a class="sp-chk" href="/affiliate-disclosure">(affiliate link)</a>'
  return f'<a class="sbuy" href="{e(pr["url"])}" rel="noopener" target="_blank">View at {e(vendor)}</a>'
SCHEMA_AVAIL={'in_stock':'https://schema.org/InStock','out_of_stock':'https://schema.org/OutOfStock','preorder':'https://schema.org/PreOrder'}
def product_ld(o,path,desc):
  """Nov 28 audit P1 (1e): Product + AggregateOffer (product snippet). eBPP is a comparison site, not the
  seller, so no plain Offer, no seller, no shippingDetails / hasMerchantReturnPolicy, no ratings.
  Only checked store prices go in; availability only when the part-level stock flag is a real, recent value."""
  prs=[x for x in o['prices'] if isinstance(x.get('p'),(int,float)) and x['p']>0 and x.get('url')]
  if not prs: return None
  lo=min(x['p'] for x in prs); hi=max(x['p'] for x in prs)
  num=lambda v: int(v) if float(v).is_integer() else round(float(v),2)
  agg={"@type":"AggregateOffer","priceCurrency":"USD","lowPrice":num(lo),"highPrice":num(hi),"offerCount":len(prs),"url":BASE+path}
  av=SCHEMA_AVAIL.get(effective_stock(o))
  if av: agg["availability"]=av
  pr={"@context":"https://schema.org","@type":"Product","name":o['name'],"description":fit_desc(desc),"sku":o['pid'],"url":BASE+path,"offers":agg}
  if o.get('img'): pr["image"]=BASE+'/'+o['img']
  # no brand: the catalog badge field mixes brands, model names and category words, so it is not a reliable brand
  return [pr]
PARTURL={}
for c in SNAP['cats']:
  for o in c['opts']:
    path=f'/parts/{c["id"]}/{o["pid"]}/'; PARTURL[o['pid']]=path
    fit=o['fit']; why=o.get('why',{})
    sp=o.get('spec',{})
    known=[o['pid'] and (lab,fmt(sp[k])) for k,lab,fmt in SPECL if sp.get(k) is not None]
    prs=[x for x in o['prices'] if x.get('p') is not None]
    lo=min(prs,key=lambda x:x['p']) if prs else None
    keys=[('Category',e(c['name'])),('Brand',e(o.get('badge')) or 'Not verified'),('Lowest checked price',f'{money(lo["p"])} {G.drop_html(lo,TODAY)}<span class="sp-chk">{e(lo["v"])}, checked {e(lo.get("chk") or "date not recorded")}</span>' if lo else 'Not verified'),('Stock',(e(STK.get(effective_stock(o),'Not verified'))+(f' <span class="sp-chk">checked {e(o["stockChk"])}</span>' if o.get('stockChk') else '')) if effective_stock(o) or o.get('stock') else 'Not verified')]+[(l,e(v)) for l,v in known]
    dl=''.join(f'<div><dt>{l}</dt><dd>{v}</dd></div>' for l,v in keys)
    if not known: dl+='<div><dt>Weight &amp; power specs</dt><dd>Not verified</dd></div>'
    rows=''.join(f'<tr><td>{e(x.get("v") or host(x.get("url","")))}</td><td class="pp-num">{money(x["p"]) if x.get("p") is not None else "Not verified"}{G.drop_html(x,TODAY)}</td><td>{e(x.get("chk") or "Not re-checked")}</td><td>{plain(x)}</td></tr>' for x in G.sort_offers(o['prices']))
    pt=f'<table class="pp-tab"><thead><tr><th>Store</th><th>Price</th><th>Checked</th><th></th></tr></thead><tbody>{rows}</tbody></table>' if rows else '<p class="seo-lede">No store price on file \u2014 Not verified.</p>'
    order=['confirmed','requires_mod','likely_verify','no_fit']
    fr=sorted([(k,v) for k,v in fit.items() if v in STL],key=lambda kv:(order.index(kv[1]),BN.get(kv[0],'')))
    def bl(k): return f'<a href="/bikes/{k}/">{e(BN.get(k,k))}</a>' if k in seob0 else e(BN.get(k,k))
    ft=''.join(f'<tr data-ux-fitrow="{e(k)}"><td>{bl(k)}</td><td><span class="ux-fit {STL[v][0]}">{STL[v][1]}</span></td><td class="pp-why">{e(why.get(k,""))}</td></tr>' for k,v in fr)
    nv=len([1 for v in fit.values() if v not in STL])
    ftab=(f'<table class="pp-tab pp-fit"><thead><tr><th>Bike</th><th>Fit</th><th>Why (from our data)</th></tr></thead><tbody>{ft}</tbody></table>' if ft else '')+(f'<p class="sp-chk">Not verified for {nv} other bike{"s" if nv!=1 else ""} in the catalog.</p>' if nv else '')
    pf=json.dumps({k:v for k,v in fit.items() if v in ('confirmed','requires_mod','no_fit')},separators=(',',':'))
    img=(f'<a class="pp-zoom" href="/{e(o["img"])}" data-ux-zoom><img src="/{e(o["img"])}" alt="{e(o["name"])}" width="560" height="560" fetchpriority="high"><span class="pp-zh" aria-hidden="true">Tap to zoom</span></a>') if o['img'] else '<div class="pp-noimg">No photo on file</div>'
    firstfit=[k for k,v in fit.items() if v=='confirmed']
    cta=f'<a class="pp-cta" href="{builder(firstfit[0],{c["id"]:o["pid"]})}">Add to a build \u2192</a>' if firstfit else ''
    body=(f'<article class="pp" data-ux-part="{e(o["pid"])}" data-name="{e(o["name"])}" data-img="{e(o["img"])}" data-url="{path}"><div class="pp-top"><figure class="pp-fig">{img}</figure><div class="pp-head"><span class="sp-cat">{e(c["name"])}</span><h1>{e(o["name"])}</h1><div data-ux-partfit=\'{pf}\' hidden></div><dl class="pp-specs">{dl}</dl>{G.part_buy_cta(o,host)}{cta}</div></div>'
      f'<h2>Store prices</h2>{pt}<h2>Which bikes it fits</h2>{ftab}</article>')
    nfit=len(firstfit)
    desc=f"{o['name']}: {('confirmed to fit '+str(nfit)+' bike'+('s' if nfit!=1 else '')) if nfit else 'fitment not verified'}"+(f", from {money(lo['p'])} at {lo['v']} (checked {lo.get('chk') or SNAP.get('checked','')})" if lo else '')+'. Specs and store prices from seller listings.'
    urls.append(page(path,f"{o['name']} \u2014 Fitment, Specs & Prices | eBikePartsPicker",desc,body,[('Home','/'),('Parts','/parts/')]+([(c['name'],f'/parts/{c["id"]}/')] if BASE+f'/parts/{c["id"]}/' in urls else [])+[(o['name'],path)],(BASE+'/'+o['img']) if o['img'] else None,ld_extra=product_ld(o,path,desc)))
# search index for ux.js instant search (local JSON, real catalog data only)
catpage={u.replace(BASE,'').strip('/').split('/')[-1] for u in cats_done}
oncat={}
for cid in catpage:
  for b in D['bikes']:
    for p in b['parts']:
      if p['cat']==cid and p['status']=='confirmed': oncat[p['pid']]=cid
seob={b['id'] for b in seo_bikes}
SI={'b':[],'c':[],'p':[]}
for b in D['bikes']:
  SI['b'].append([b['id'],b['name'],f'/bikes/{b["id"]}/' if b['id'] in seob else builder(b['id']),''])
for c in SNAP['cats']:
  n=len(c['opts']); SI['c'].append([c['id'],c['name'],f'/parts/{c["id"]}/' if c['id'] in catpage else '/',n])
for c in SNAP['cats']:
  for o in c['opts']:
    fits=[k for k,v in o['fit'].items() if v=='confirmed']
    if o['pid'] in PARTURL: u=PARTURL[o['pid']]
    elif o['pid'] in oncat: u=f'/parts/{oncat[o["pid"]]}/#{o["pid"]}'
    elif any(f in seob for f in fits): u=f'/bikes/{[f for f in fits if f in seob][0]}/#{c["id"]}'
    elif fits: u=builder(fits[0],{c['id']:o['pid']})
    elif c['id'] in catpage: u=f'/parts/{c["id"]}/'
    else: u='/'
    pr=min([x['p'] for x in o['prices'] if x.get('p') is not None] or [None]) if o['prices'] else None
    SI['p'].append([o['pid'],o['name'],c['id'],u,o['img'],fits,pr])
open(os.path.join(ROOT,'search-index.json'),'w').write(json.dumps(SI,separators=(',',':'),ensure_ascii=False))

def load_upcoming():
  """Parse upcoming.js (UPCOMING + UPCOMING_CHECKED) with Node; never invent entries."""
  import subprocess
  src=os.path.join(ROOT,'upcoming.js')
  js=('const fs=require("fs");const vm=require("vm");const c={};'
      'vm.createContext(c);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),c);'
      'process.stdout.write(JSON.stringify({checked:c.UPCOMING_CHECKED,items:c.UPCOMING}));')
  out=subprocess.check_output(['node','-e',js,src])
  data=json.loads(out)
  if not data.get('checked') or not isinstance(data.get('items'),list):
    raise SystemExit('could not parse UPCOMING from upcoming.js')
  return data

# Static /upcoming/ page: same entries as the Upcoming tab (skip status=shipping).
_UPSTATUS={'shipping':'Shipping now','preorder':'Pre-order','announced':'Announced','rumored':'Rumored'}
_up=load_upcoming()
_up_items=[u for u in _up['items'] if u.get('status')!='shipping']
_cards=[]
_seob={b['id'] for b in seo_bikes}
for u in _up_items:
  bid=u.get('bikeId') or ''
  img=''
  if bid and os.path.exists(os.path.join(ROOT,'img','bikes',bid+'.webp')):
    img=f'<img src="/img/bikes/{e(bid)}-800.webp?v={IMGV}" alt="{e(u["name"])} electric dirt bike" width="800" height="500" loading="lazy" decoding="async">'
  else:
    img='<div class="imgph">Official photo not released yet</div>'
  st=u.get('status') or ''
  lab=_UPSTATUS.get(st,st)
  date=f'<div class="udate">{e(u["date"])}</div>' if u.get('date') else ''
  blurb=f'<p class="blurb">{e(u["blurb"])}</p>' if u.get('blurb') else ''
  meta=[]
  if u.get('price'): meta.append(f'<span>{money(u["price"])} MSRP</span>')
  if u.get('source'): meta.append(f'<a href="{e(u["source"])}" target="_blank" rel="noopener">Source</a>')
  metah=f'<div class="umeta">{"".join(meta)}</div>' if meta else ''
  cta=''
  if bid and bid in BK:
    if bid in _seob:
      cta=f'<p><a class="cta" href="/bikes/{e(bid)}/">See {e(u["name"])} parts</a></p>'
    else:
      cta=f'<p><a class="cta" href="{e(builder(bid))}">Build the {e(u["name"])}</a></p>'
  _cards.append(f'<div class="card">{img}<div class="body"><div class="urow"><h3>{e(u["name"])}</h3><span class="ustatus {e(st)}">{e(lab)}</span></div>{date}{blurb}{metah}{cta}</div></div>')
_up_body=(f'<h1>Upcoming e-motos</h1>'
          f'<p class="seo-lede">Release dates change — checked {e(_up["checked"])}. This list matches the Upcoming tab: announced and pre-order bikes only. Bikes already shipping are on the Parts by bike pages.</p>'
          f'<div class="cards">{"".join(_cards)}</div>')
urls.append(page('/upcoming/','Upcoming E-Motos | eBikePartsPicker',
  f'Announced and pre-order e-motos, with listed prices and sources. Release dates change — checked {_up["checked"]}.',
  _up_body,[('Home','/'),('Upcoming e-motos','/upcoming/')]))

static=['/','/about.html','/fitment-methodology.html','/affiliate-disclosure.html','/contact.html','/privacy.html','/terms.html','/report-a-part.html','/submission-guidelines.html','/submit-build.html']
allu=[BASE+(s[:-5] if s.endswith('.html') else s) for s in static if os.path.exists(os.path.join(ROOT,s.strip('/') or 'index.html'))]+[u for u in urls if u not in NOINDEX]
open(os.path.join(ROOT,'sitemap.xml'),'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+''.join(f'  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod></url>\n' for u in allu)+'</urlset>\n')
open(os.path.join(ROOT,'robots.txt'),'w').write(f'User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap.xml\n')
print(len(allu),'urls',len(NOINDEX),'thin bike pages noindex')
# keep site-wide additions on generated pages: click tracking + upgrades-by-goal link
import glob as _g
for _f in _g.glob(os.path.join(ROOT,'bikes','**','index.html'),recursive=True)+_g.glob(os.path.join(ROOT,'guides','*','index.html'))+_g.glob(os.path.join(ROOT,'parts','**','index.html'),recursive=True)+[os.path.join(ROOT,'power','index.html')]:
  if not os.path.exists(_f): continue
  _s=open(_f).read(); _o=_s
  _b=os.path.basename(os.path.dirname(_f))
  if '/bikes/' in _f and os.path.exists(os.path.join(ROOT,'upgrades',_b,'index.html')) and '/upgrades/'+_b+'/' not in _s:
    _s=_s.replace('</p></main>',f'</p><p><a href="/upgrades/{_b}/">Upgrades by goal (power, suspension, brakes, tires) →</a></p></main>',1)
  if 'track.js' not in _s:
    _s=_s.replace('</body></html>','<!-- Cloudflare Web Analytics: enable in Pages project > Metrics (auto-injected, cookieless) -->\n<script src="/track.js?v=1" defer></script>\n</body></html>',1)
  if 'view.js' not in _s:
    _s=_s.replace('</body></html>','<script src="/view.js?v=1" defer></script>\n</body></html>',1)
  if _s!=_o: open(_f,'w').write(_s)

# PWA: stamp the service worker from V so nobody has to bump it by hand.
# sw.js's CACHE name and APP_SHELL ?v= values track the release version:
# a new V changes sw.js bytes, the browser installs the new worker, and
# activate() purges the old cache. Runs on every regen (every release).
# A push that skips regen cannot change the app shell, so nothing goes stale.
def _stamp_sw():
  _p=os.path.join(ROOT,'sw.js')
  _s=open(_p).read(); _o=_s
  _s=re.sub(r"const CACHE = 'ebpp-[^']*';","const CACHE = 'ebpp-"+V+"';",_s,count=1)
  # Only stamp assets that track V (ux.js joined Nov 28: it changes with each release). Leave
  # any motion.js / vendor ?v= alone if they ever land in APP_SHELL.
  for _name in ('styles.css', 'app.js', 'ux.js'):
    _s=re.sub(r"/"+_name+r"\?v=[^']+", "/"+_name+"?v="+V, _s)
  if _s!=_o:
    open(_p,'w').write(_s); print('sw.js stamped to',V)
  else:
    print('sw.js already at',V)
_stamp_sw()

def _stamp_index_v():
  """Bump index.html cache-busters that track V. Leave motion.*, vendor, track.js and forms.js alone."""
  ip=os.path.join(ROOT,'index.html'); t=open(ip).read(); o=t
  for _name in ('styles.css','data.js','upcoming.js','builds.js','buy.js','ux.js','app.js','quiz.js','compare.js','used.js'):
    t=re.sub(r'((?:src|href)="'+re.escape(_name)+r'\?v=)[^"]+"', r'\g<1>'+V+'"', t)
  if t!=o: open(ip,'w').write(t); print('index.html ?v= stamped to',V)
  else: print('index.html ?v= already at',V)
_stamp_index_v()

# Nov 28 audit P1 (1b): home page, FAQ text, FAQ schema and data.js follow the real last stock-check
# date and the real catalog counts, so crawlers and no-JS readers never see stale placeholders.
def _sync_home():
  if not _lsc: print('no stockChk dates found; home date left as is'); return
  longd=_lsc.strftime('%B ')+str(_lsc.day)+_lsc.strftime(', %Y')
  nb=len(SNAP['bikes']); seen=set()
  for c in SNAP['cats']:
    for o in c['opts']: seen.add(o['pid'])
  npart=len(seen); ncat=len(SNAP['cats'])
  ip=os.path.join(ROOT,'index.html'); t=open(ip).read(); o=t
  t=re.sub(r'(<span id="(?:homeCheckedDate|checkedDate)">)[^<]*(</span>)',lambda m:m.group(1)+STOCK_CHECKED+m.group(2),t)
  t=re.sub(r'(Stock was last checked )([A-Z][a-z]+) \d{1,2}, \d{4}',lambda m:m.group(1)+(longd if len(m.group(2))>3 else STOCK_CHECKED),t)
  t=re.sub(r'(<strong id="statBikes">)\d+(</strong>)',lambda m:m.group(1)+str(nb)+m.group(2),t)
  t=re.sub(r'(<strong id="statParts">)\d+(</strong>)',lambda m:m.group(1)+str(npart)+m.group(2),t)
  t=re.sub(r'(<strong id="statCats">)\d+(</strong>)',lambda m:m.group(1)+str(ncat)+m.group(2),t)
  t=re.sub(r'\b\d+ bikes and [\d,]+ (aftermarket )?parts( in )?(\d+)?',lambda m:f'{nb} bikes and {npart:,} {m.group(1) or ""}parts'+(f' in {ncat}' if m.group(2) else ''),t)
  if t!=o: open(ip,'w').write(t); print('index.html synced:',STOCK_CHECKED,nb,'bikes',npart,'parts',ncat,'categories')
  dp=os.path.join(ROOT,'data.js'); d=open(dp).read()
  d2=re.sub(r"var STOCK_CHECKED = '[^']*';","var STOCK_CHECKED = '"+STOCK_CHECKED+"';",d,count=1)
  if d2!=d: open(dp,'w').write(d2); print('data.js STOCK_CHECKED ->',STOCK_CHECKED)
_sync_home()
