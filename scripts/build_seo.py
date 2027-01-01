"""Generate static crawlable pages from the app data. Run: python scripts/seo_extract.py /tmp/seo.json && python scripts/build_seo.py /tmp/seo.json"""
import json,sys,os,html,shutil,urllib.parse,re,glob as _glob
D=json.load(open(sys.argv[1])); ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE='https://ebikepartspicker.net'; V='4.17.95'; IMGV='4.5.0'; TODAY='2027-01-01'; STOCK_CHECKED='Jan 1, 2027'
# PWA service-worker registration snippet (plain string, NOT an f-string:
# its braces would break the page() f-string below).
SWREG="<script>if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){});});}</script>"
# PWA install banner is off for now (Josh, Nov 17). Keep the manifest and
# service worker so it can come back later. preventDefault stops the browser
# native mini-infobar; do not call prompt(). Plain string, not an f-string.
NOPROMPT="<script>window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();});</script>"
def uq(path):
  """Percent-encode non-ASCII (and unsafe) characters in a URL path, so the sitemap <loc>, canonical and og:url are
  byte-identical, valid URLs (a few part slugs contain the Greek letter phi)."""
  return urllib.parse.quote(path,safe="/:#?&=%-._~!$'()*+,;@")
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

FONTQ='https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&display=swap'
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
# Near-duplicate part pages. Google reports "Duplicate, Google chose different canonical" when two pages of the
# same site render the same content but each declares itself canonical (the catalog has several listings of one
# product, e.g. Lithium Powersports Storm Bee fasteners listed 2-9 times as pid, pid-1, pid-2 ...). Group by what a
# visitor/crawler actually sees (category, name, brand, prices, stock, fit table, spec, image); the first pid in
# sort order (shortest, then alphabetical) is the primary. Other pages declare the primary as canonical, stay out
# of the sitemap, and every internal link points at the primary.
def _dupsig(c,o):
  return json.dumps([c['id'],o['name'].strip().lower(),o.get('badge'),o.get('img'),o.get('stock'),
    sorted((x.get('v'),x.get('p'),x.get('chk')) for x in o['prices']),
    sorted(o['fit'].items()),sorted((o.get('why') or {}).items()),sorted((o.get('spec') or {}).items())],default=str)
_grp={}
for _c in SNAP['cats']:
  for _o in _c['opts']: _grp.setdefault(_dupsig(_c,_o),[]).append((_c['id'],_o['pid']))
CANONPID={}   # duplicate pid -> primary pid
DUPPATH={}    # duplicate path -> primary path
for _g in _grp.values():
  if len(_g)<2: continue
  _g=sorted(_g,key=lambda t:(len(t[1]),t[1]))
  for _cid,_pid in _g[1:]:
    CANONPID[_pid]=_g[0][1]; DUPPATH[f'/parts/{_cid}/{_pid}/']=f'/parts/{_g[0][0]}/{_g[0][1]}/'
def ppath(cat,pid): return f'/parts/{cat}/{CANONPID.get(pid,pid)}/'
def fitattrs(pid):
  f=FIT.get(pid,{}); g=lambda st:' '.join(k for k,v in f.items() if v==st)
  return f' data-pid="{e(pid)}" data-fit="{g("confirmed")}" data-mod="{g("requires_mod")}" data-no="{g("no_fit")}"'
TOOLS='<div class="ux-tools"><button type="button" class="ux-sbtn" data-ux-search aria-label="Search parts, bikes and categories"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="ux-sbtn-t">Search</span><kbd>/</kbd></button><button type="button" class="ux-bike" data-ux-bike><span class="ux-bike-t">My Garage</span></button></div>'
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
  for a,b in [(' — Fitment, Specs & Prices',' — Fit & Prices'),(' | Fit-Checked, Prices Checked',''),(' Upgrades & Parts',' Parts'),(': Which Bikes They Fit',''),(': Fit-Checked',''),(' Fit-Checked Parts by Goal',' Parts by Goal'),(' Parts by Goal',' Parts'),(' Upgrades',''),(' — Fit & Prices','')]:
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
def page(path,title,desc,body,crumbs,img=None,ld_extra=None,preload='',robots=None,canonical=None):
  title=fit_title(title); desc=fit_desc(desc)
  url=BASE+uq(canonical or path); img=img or BASE+'/img/bikes/og-ventus-plus.jpg'
  bl={"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":i+1,"name":n,"item":BASE+uq(u)} for i,(n,u) in enumerate(crumbs)]}
  lds=[bl]+(ld_extra or [])
  cr=' <span>/</span> '.join(f'<a href="{e(u)}">{e(n)}</a>' for n,u in crumbs[:-1])+f' <span>/</span> {e(crumbs[-1][0])}'
  nav=''.join(f'<a href="/{s}">{t}</a>' for s,t in [x for x in [('about','About'),('fitment-methodology','Fitment methodology'),('affiliate-disclosure','Affiliate disclosure'),('privacy','Privacy'),('terms','Terms'),('contact','Contact')] if os.path.exists(os.path.join(ROOT,x[0]+'.html'))])
  AFF=' (<a href="/affiliate-disclosure">disclosure</a>)' if os.path.exists(os.path.join(ROOT,'affiliate-disclosure.html')) else ''
  out=f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title>{('<meta name="robots" content="'+e(robots)+'">') if robots else ''}<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="eBikePartsPicker"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{url}"><meta property="og:image" content="{e(img)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{e(title)}"><meta name="twitter:description" content="{e(desc)}"><meta name="twitter:image" content="{e(img)}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='5' fill='%231a1a1a'/%3E%3Cpath d='M13 2 4 14h6l-1 8 9-12h-6l1-8z' fill='%23c6f135'/%3E%3C/svg%3E">
<link rel="manifest" href="/manifest.json">
<meta name="theme-color" content="#1a1a1a">
<link rel="apple-touch-icon" href="/img/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="eBikePartsPicker">
<link rel="stylesheet" href="/styles.css?v={V}">
{FONTS}{preload}
<script type="application/ld+json">{json.dumps(lds if len(lds)>1 else bl,ensure_ascii=False)}</script>
</head><body class="tp seo">
<header class="g-head"><div class="g-head-in"><a class="g-brand" href="/" aria-label="eBikePartsPicker home"><span class="logo-mark"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" fill="currentColor"/></svg></span><span>eBikePartsPicker</span></a><nav class="g-nav" aria-label="Primary"><a href="/bikes/" data-nav="bikes">Bikes</a><a href="/parts/" data-nav="parts">Parts</a><a href="/#%7B%22b%22%3A%22ultrabee%22%7D" data-nav="builder">Builder</a><a href="/compare/" data-nav="compare">Compare</a><a href="/guides/" data-nav="guides">Guides</a></nav><div class="g-tools"><button type="button" class="g-search" data-ux-search aria-label="Search parts, bikes and categories"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="ux-sbtn-t">Search</span><kbd>/</kbd></button><button type="button" class="g-garage" data-ux-bike><span class="ux-bike-t">My Garage</span></button><button type="button" class="g-menu" data-ux-menu aria-label="Open menu" aria-expanded="false"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button></div></div></header>
<main class="tp-main seo-main"><nav class="crumbs">{cr}</nav>{body}
<p class="seo-fine">Prices and stock were checked on the retailer\u2019s page on the date shown and can change. Confirm fitment, price and stock before you buy. Some links are affiliate links{AFF}.</p></main>
<footer class="sitefoot tp-foot"><div class="ft-in"><div class="ft-brand-col"><strong>eBikePartsPicker</strong><p>Built by Josh in St. George, UT. 52 e-motos and 2,617 fit-checked aftermarket parts with real retailer prices. Some links are <a href="/affiliate-disclosure">affiliate links</a>.</p><a href="mailto:ebikepartspicker@gmail.com?subject=eBikePartsPicker">ebikepartspicker@gmail.com</a></div><div><div class="ft-col-t">Browse</div><nav class="ft-links" aria-label="Browse"><a href="/bikes/">Bikes</a><a href="/parts/">Parts by category</a><a href="/#%7B%22b%22%3A%22ultrabee%22%7D">Parts Builder</a><a href="/compare/">Compare bikes</a><a href="/guides/">Build guides</a><a href="/power/">Power upgrades</a><a href="/upcoming/">Upcoming e-motos</a></nav></div><div><div class="ft-col-t">Info &amp; Trust</div><nav class="ft-links" aria-label="Info"><a href="/fitment-methodology">Fitment methodology</a><a href="/about">About</a><a href="/report-a-part">Report a part</a><a href="/submit-build">Submit a build</a><a href="/affiliate-disclosure">Affiliate disclosure</a><a href="/privacy">Privacy</a><a href="/terms">Terms of use</a><a href="/contact">Contact</a></nav></div></div></footer>
<script src="/ux.js?v={V}" defer></script>
<script src="/track.js?v=1" defer></script>
<script src="/view.js?v=1" defer></script>
{NOPROMPT}
{SWREG}
</body></html>
"""
  d=os.path.join(ROOT,path.strip('/')); os.makedirs(d,exist_ok=True); open(os.path.join(d,'index.html'),'w').write(out)
  return BASE+uq(path)
# Owner ride reports (data/bikes.json "owner_reports"): shown verbatim as owner data points, never as specs.
_BJ=json.load(open(os.path.join(ROOT,'data','bikes.json')))
OWNER_REPORTS={b['id']:b.get('owner_reports') or [] for b in (_BJ['bikes'] if isinstance(_BJ,dict) else _BJ)}
def owner_reports_html(bid):
  rs=OWNER_REPORTS.get(bid) or []
  if not rs: return ''
  li=''.join(f'<li>{e(r["text"])}</li>' for r in rs)
  return f'<section class="seo-owner"><h2>Owner range reports</h2><ul>{li}</ul><p class="sp-chk">Owner-reported, not a manufacturer spec or a lab test.</p></section>\n'
# Manufacturer specs (data/etm-specs.json): copied from the maker's product page, shown with its source link.
_ES=json.load(open(os.path.join(ROOT,'data','etm-specs.json')))
def mfr_specs_html(bid,name):
  s=_ES.get(bid)
  if not s: return ''
  dl=''.join(f'<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>' for k,v in s['specs'])
  return f'<section class="seo-owner"><h2>{e(name)} manufacturer specs</h2><dl class="seo-specs">{dl}</dl><p class="sp-chk">From the <a href="{e(s["source"])}" rel="noopener" target="_blank">Electro &amp; Company product page</a>, checked {e(s["checked"])}. Specs can change without notice; confirm with the seller before you buy.</p></section>\n'
urls=[]
NOINDEX=set()
DUPS=set()  # near-duplicate part pages: canonical -> primary, kept out of the sitemap
THIN=10  # fewer confirmed+mod parts than this: noindex, omit from /bikes/ and the sitemap
def bike_price(b):
  if b['price'] is None: return 'Price not yet verified'
  t={'msrp':' MSRP','voro':' at Voro Motors'}.get(b['src'],'')
  return money(b['price'])+t
def partrow(p,bid):
  pr=p['price']; img=img96(p["img"], f'{p["name"]} for the {BK[bid]["name"]}') if p['img'] else '<span class="sp-noimg"></span>'
  st='<span class="sp-mod">Requires modification</span>' if p['status']!='confirmed' else ('<span class="sp-uni">Universal fit</span>' if 'universal' in p.get('note','').lower() else '')
  price=f'<span class="sp-price">{money(pr["p"])}</span>{G.drop_html(pr,TODAY)}<span class="sp-chk">{e(pr.get("v") or "")}{(", checked "+e(pr["chk"])) if pr.get("chk") else ""}</span>' if pr and pr.get('p') is not None else '<span class="sp-chk">Price not listed</span>'
  return f'<li class="sp-row">{img}<div class="sp-info"><strong><a class="sp-pl" href="{e(ppath(p["cat"],p["pid"]))}">{e(p["name"])}</a></strong>{st}<div>{price}</div></div><div class="sp-act">{buy(pr)}<a class="sp-open" href="{e(builder(bid,{p["cat"]:p["pid"]}))}">Add to build</a></div></li>'
guides_by_bike={}
for g in D['guides']: guides_by_bike.setdefault(g['bike'],[]).append(g)
power_bikes={pw['bike'] for pw in D['power']}
seo_bikes=[b for b in D['bikes'] if len(b['parts'])>=3 or os.path.exists(os.path.join(ROOT,'bikes',b['id'],'index.html'))]
# bike pages
BIKE_GUIDES=[
 {'bike':'bonnell-805rx','slug':'bonnell-805rx-upgrades',
  'title':'Best Upgrades for the Bonnell 805 RX: Fit-Checked | eBikePartsPicker',
  'desc':'Best upgrades for the Bonnell 805 RX: EBMX controller, Sirris springs, supermoto wheels, chain conversion, levers and guards. Confirmed fits, checked prices.',
  'specs':[('Peak power','42 kW (56 hp)'),('Rear wheel torque','805 Nm'),('Weight','218 lb'),('Suspension','Sirris F43 fork and R46 shock, 245 mm travel'),('Wheels','21 in front / 18 in rear'),('Drivetrain','Belt primary drive standard; optional 520 chain kit')],
  'spec_src':'https://ridebonnell.com/products/805',
  'sections':[
   ('Power and controller',[
     ('controller','ebmx-x-9000-v3','Aftermarket controller kit. The listing describes the full kit as the controller plus a plug-and-play harness and mount kit, heatsink, SW102T display, thumb throttle and Bluetooth module, and says a bike-specific kit is required.')]),
   ('Suspension',[
     ('fork','fork-sirris-f43-fork-spring-single','Replacement spring for the stock Sirris F43 fork, sold individually. Charged Cycle Works lists it in its Bonnell 805 Upgrades collection.'),
     ('shock','shock-sirris-r46-rear-shock-spring','Replacement spring for the stock Sirris R46 rear shock. Charged Cycle Works lists spring rates from 75 to 115 N/mm and gives 105 N/mm as the stock spring.')]),
   ('Wheels and tires',[
     ('wheels','wheels-bonnell-805-rx-17-17-supermoto-wheel-set','Bonnell 17"/17" supermoto wheel set listed for the Bonnell 805.'),
     ('tires','tire-nuetech-nitro-mousse-foam-tube-for-surron-segway-talaria','Foam tube insert listed in Charged Cycle Works\' Bonnell 805 Upgrades collection, in 21 in and 18 in sizes.'),
     ('tires','tire-warp9-titanium-pro-rim-lock','Titanium rim lock listed for the Bonnell 805 RX.')]),
   ('Drivetrain',[
     ('drivetrain','drivetrain-bonnell-805-rx-520-primary-chain-conversion-kit','Bonnell\'s own kit to swap the standard belt primary drive to a 520 chain. Charged Cycle Works notes that chain drive conversion kits increase friction, noise and heat.'),
     ('drivetrain','drivetrain-renthal-sprocket-bonnell-805-902','Blue anodized 7075-T6 rear sprocket for 520 chain, sizes 48-52T. Charged Cycle Works lists 52T as stock on the 805 RX.'),
     ('drivetrain','drivetrain-renthal-twinring-sprocket-bonnell-805-902','Renthal TwinRing rear sprocket listed for the Bonnell 805/902.'),
     ('drivetrain','drivetrain-dirt-tricks-zirconium-rear-sprocket-stark-varg','Dirt Tricks rear sprocket listed as compatible with the Bonnell 805 and 902, 520 chain.')]),
   ('Brakes',[
     ('brakes','brakes-warp9-folding-lever','Folding brake lever sold per side; the left lever includes a parking brake.'),
     ('brakes','brakes-asv-f4-type2-lever-set','Blue anodized F4 Type 2 front and rear lever set. Charged Cycle Works lists Bonnell 805 fitment and says it mounts to the stock master cylinders.')]),
   ('Cockpit and protection',[
     ('handlebar','handlebar-bonnell-805-rx-high-bend-handlebar','Bonnell bend handlebar offered in high and low bends.'),
     ('cockpit','cockpit-warp9-e-moto-handguards','Warp9 handguards listed in Charged Cycle Works\' Bonnell 805 Upgrades collection.'),
     ('cockpit','cockpit-acerbis-x-ultimate-handguards','Acerbis handguards listed in Charged Cycle Works\' Bonnell 805 Upgrades collection.'),
     ('cockpit','cockpit-acerbis-x-factory-handguards','Acerbis handguards listed in Charged Cycle Works\' Bonnell 805 Upgrades collection.'),
     ('guards','guards-bonnell-805-rx-welded-bashguard','Bonnell welded bashguard listed for the Bonnell 805.'),
     ('guards','guards-bonnell-805-rx-bash-guard','Bonnell 805 bash guard.')]),
   ('Looks and hardware',[
     ('plastics','plastics-outlaw','Graphics wrap listed for Stark or Bonnell. Seven other wrap designs for Stark or Bonnell are on the bike page.'),
     ('titanium','titanium-bonnell-805-rx-titanium-bolt-kit','Bonnell titanium bolt kit listed for the Bonnell 805.'),
     ('electrical','electrical-bonnell-805-rx-large-display','Bonnell large display listed for the Bonnell 805.')]),
  ]},
 # v4.17.67: Sur-Ron Ultra Bee (catalog bike 'ultrabee' = 24.5kW). Only confirmed direct fits for that exact bike.
 {'bike':'ultrabee','slug':'ultrabee-upgrades','short':'Sur-Ron Ultra Bee',
  'title':'Best Upgrades for the Sur-Ron Ultra Bee | eBikePartsPicker',
  'desc':'Best upgrades for the Sur-Ron Ultra Bee: EBMX controller, motors, 80V battery, forks, shocks, 18/21 and 17/17 wheels, brakes and pegs. Confirmed fits.',
  'specs':[('Peak power','24.5 kW'),('Weight','195 lb'),('Wheels','19 in front / 18 in rear')],
  'spec_src':'https://96powerparts.com/en/products/sur-ron-ultra-bee-stock-l3e-24-5kw-2026-wheelie-control-traction-control-239.html',
  'spec_src_name':'retailer listing',
  'setup':('Check fitment for your model year','Our catalog lists the Ultra Bee as two bikes, the 24.5kW and the 21kW, and fitment is confirmed separately for each. This guide covers the 24.5kW. If you ride the 21kW, check the <a href="/bikes/ultrabee-21kw/">Sur-Ron Ultra Bee 21kW parts page</a> before ordering.'),
  'sections':[
   ('Power, controller and battery',[
     ('controller','ebmx-x-9000-v3','Aftermarket controller kit. The listing describes the full kit as the controller plus a plug-and-play harness and mount kit, heatsink, SW102T display, thumb throttle and Bluetooth module, and says a bike-specific kit is required and V2 wiring harnesses do not fit V3.'),
     ('controller','chargedcycleworks-ebmx-x-9000-v3-controller-race-harness-for-ultra-bee','EBMX X-9000-V3 race harness listed for the Ultra Bee.'),
     ('motor','ventus-ryuga-81kw','Ventus Ryuga motor. The catalog notes say it is direct plug-and-play for the Ultra Bee and requires the VTB AETOS V9600 controller for 81+ kW.'),
     ('motor','torp-tm40-pro','TORP TM40 Pro motor. The catalog notes list 50 kW peak and say a full bike upgrade (chain, sprocket, belt, brakes, high-discharge battery) is required.'),
     ('motor','sotion-fw01','Sotion FW01 motor. The catalog notes list 26 kW peak.'),
     ('batteries','chargedcycleworks-ultra-bee-80v-76ah-battery-lid-charger-bundle-ewatt','eWatt 80V 76Ah battery bundle for the Ultra Bee, listed with lid and charger.')]),
   ('Suspension',[
     ('fork','sirris-f43-ultra-bee','Sirris F43 fork for the Ultra Bee. The catalog notes list 246 mm travel and plug-and-play fit with the headset bearing pre-installed.'),
     ('fork','rfloxa-ultra43','RFLOXA Ultra43 fork. The catalog notes list 251 mm travel and 43 mm tubes, with spring weight chosen for rider weight at checkout.'),
     ('fork','pure-traxion','PURE Racing TRAXION fork. The catalog notes list 260 mm travel and dual closed cartridges, and say stanchion guards are not included (reuse the stock Ultra Bee guards).'),
     ('fork','ext-ferro','EXT Ferro E-MX fork; the Ultra Bee tune is picked at checkout.'),
     ('shock','sirris-r46-ultrabee','Sirris R46 rear shock for the Ultra Bee. The listing says it bolts directly onto a stock Ultra Bee and highly recommends the Sirris rear triangle for guaranteed fitment.'),
     ('shock','rfloxa-raf55rv-ultrabee','RFloXa RAF55RV rear shock for the Ultra Bee, offered in 450, 550 and 650 lb spring variants.'),
     ('shock','chargedcycleworks-ext-rea-mx-rear-shock-for-surron-ultra-bee','EXT Rea MX rear shock listed for the Ultra Bee.'),
     ('linkage','chargedcycleworks-sirris-triangle-for-r46-shock-on-surron-ultra-bee-1','Sirris rear triangle listed for the R46 shock on the Ultra Bee.')]),
   ('Wheels and tires',[
     ('wheels','ion-18-21-ultrabee','ION 18/21" wheelset for the Ultra Bee. The listing says it fits the Ultra Bee 2023-2026 and reuses the stock rotors and sprocket.'),
     ('wheels','charged-21-front-wheel-ultrabee','Single 21" front wheel upgrade for the Ultra Bee, sold by brand with optional tire.'),
     ('wheels','chargedcycleworks-ion-17-17-supermoto-street-wheelset-for-surron-ultra-bee','ION 17/17" supermoto/street wheelset listed for the Ultra Bee.'),
     ('wheels','chargedcycleworks-warp9-titanium-front-axle-surron-ultra-bee','Warp9 titanium front axle listed for the Ultra Bee.'),
     ('tires','tire-irc-ve33-ccw','IRC VE33 rear tire (100/100-18) for hard terrain.'),
     ('tires','chargedcycleworks-shinko-777-cruiser-hd-front-100-90-19','Shinko 777 front tire, 100/90-19, listed for the Ultra Bee.')]),
   ('Drivetrain',[
     ('drivetrain','chargedcycleworks-dirtybike-420-gold-series-primary-belt-to-chain-conversion-kit-sealed-x-ring-surron-lbx','DirtyBike 420 primary belt-to-chain conversion kit, listed by Charged Cycle Works for the Ultra Bee.'),
     ('drivetrain','chargedcycleworks-heavy-hitter-520-ultra-bee-sprocket','Heavy Hitter 520 rear sprocket listed for the Ultra Bee.'),
     ('drivetrain','chargedcycleworks-kke-rear-53t-aluminum-sprocket-for-surron-ultra-bee-electric-bike-collective','KKE 53T aluminum rear sprocket listed for the Ultra Bee.')]),
   ('Brakes',[
     ('brakes','chargedcycleworks-300mm-rotor-and-caliper-bracket-for-surron-ultra-bee','Warp9 300 mm rotor and caliper bracket listed for the Ultra Bee.'),
     ('brakes','warp9-260mm-bracket-ultrabee','Warp9 260 mm front brake bracket. The listing says it is for OEM Ultra Bee forks only and replaces the OEM 240 mm bracket.'),
     ('brakes','chargedcycleworks-ultra-bee-competition-folder-lever-set','ZAP Competition folding lever set, listed by Charged Cycle Works for the Ultra Bee.'),
     ('brakes','chargedcycleworks-warp9-ultra-bee-brake-lever','Warp9 brake lever listed for the Ultra Bee.')]),
   ('Cockpit, pegs and protection',[
     ('handlebar','chargedcycleworks-kke-ultra-bee-steering-stabilizer','Steering stabilizer listed for the Ultra Bee.'),
     ('pegs','chargedcycleworks-surron-ultra-bee-foot-pegs','Warp9 Elite foot pegs listed for the Ultra Bee.'),
     ('pegs','chargedcycleworks-kyvex-billet-wide-foot-pegs-ultra-bee-compatible','KyVex billet wide foot pegs listed for the Ultra Bee.'),
     ('guards','chargedcycleworks-uhmw-skid-plate-by-sxs-for-surron-segway','SXS UHMW skid plate, listed by Charged Cycle Works for the Ultra Bee.'),
     ('swingarm','chargedcycleworks-kyvex-billet-swingarm-compatible-w-surron-ultra-bee','KyVex billet swingarm listed for the Ultra Bee.')]),
   ('Looks and hardware',[
     ('plastics','plastics-ultrabee-graphics','Pre-designed Ultra Bee graphics kit for the plastics. The listing says it covers the rear fender, side fenders and battery-lid plastics.'),
     ('titanium','ti-full-kit-ultrabee','Titanium Surron full-body bolt kit for the Ultra Bee, 113 pieces or 133 with the fork kit.'),
     ('seats','chargedcycleworks-thrill-seekers-seat-cover-for-surron-ultra-bee','Thrill Seekers seat cover listed for the Ultra Bee.')]),
  ]},
]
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
  spec=[('Price',bike_price(b))]+([('Peak power',f'{b["kw"]} kW')] if b.get('kw') else [])+([('Weight',f'{b["weight"]} lb')] if b.get('weight') else [])
  specs=''.join(f'<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>' for k,v in spec)
  bikebuy=bike_buy_html(bid, b['name'])
  faqh,faqld=G.bike_faq(b,D,ROOT,BUY_URLS,bike_price,{c['id']:c['name'] for c in D['cats']},lambda d: os.path.isdir(os.path.join(ROOT,'compare',d)),BASE)
  gl=''.join(f'<li><a href="/guides/{bid}-{g["tier"]}/">{e(b["name"])} {e(TIER.get(g["tier"],g["tier"]))} build</a></li>' for g in guides_by_bike.get(bid,[]))
  extra=(f'<h2>Build guides</h2><ul class="seo-links">{gl}</ul>' if gl else '')+(f'<p><a href="/power/#{bid}">Power upgrades for the {e(b["name"])}</a></p>' if bid in power_bikes else '')+''.join(f'<p><a href="/guides/{_bg["slug"]}/">Best upgrades for the {e(b["name"])}: guide</a></p>' for _bg in BIKE_GUIDES if _bg['bike']==bid)
  toc=' '.join(f'<a href="#{c["id"]}">{e(c["name"])}</a>' for c,_ in cats)
  secs=''.join(f'<section id="{c["id"]}" class="bk-sec" style="--n:{len(ps)}"><h2>{e(c["name"])} for the {e(b["name"])}</h2><ul class="sp-list" data-ux-fitlist>{"".join(partrow(p,bid) for p in ps)}</ul></section>' for c,ps in cats)
  body=f"""<h1>{e(b['name'])} upgrades &amp; parts</h1>
<p class="seo-lede">{lede}</p>
<figure class="seo-hero" data-ux-pagebike="{e(bid)}" data-name="{e(b['name'])}"><img src="/img/bikes/{pimg}-800.webp?v={IMGV}" srcset="/img/bikes/{pimg}-800.webp?v={IMGV} 800w, /img/bikes/{pimg}.webp?v={IMGV} 1600w" sizes="(max-width: 900px) 100vw, 720px" fetchpriority="high" decoding="async" alt="{e(b['name'])} electric dirt bike" width="1600" height="1000"></figure>
<dl class="seo-specs">{specs}</dl>
{owner_reports_html(bid)}{mfr_specs_html(bid,b['name'])}{bikebuy}
<div class="bk-sticky"><span class="bk-sticky-name">{e(b['name'])}</span><div class="bk-sticky-acts">{(f'<a class="bk-sticky-sec" href="#{cats[0][0]["id"]}">See parts ({nconf})</a>' if cats else '')}<a class="bk-sticky-btn" href="{e(builder(bid))}">Build this bike &rarr;</a></div></div>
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
li=''.join(f'<li><a href="/bikes/{b["id"]}/">{e(b["name"])} upgrades &amp; parts</a> <span class="sp-chk">{sum(p["status"]=="confirmed" for p in b["parts"])} confirmed parts</span></li>' for b in seo_bikes if len(b['parts'])>=THIN)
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
  _gi.append((b['id'],f'<h2 id="{e(b["id"])}">{e(b["name"])}</h2><ul class="seo-links">{{UG:{b["id"]}}}'+items+'</ul>'))
# Bike upgrade guides ("best upgrades for [bike]", BIKE_GUIDES below) are listed on /guides/ too; filled in after they are generated.
_GI_PENDING=bool(_gi)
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
  li=''.join(f'<li class="sp-row" id="{e(p["pid"])}"{fitattrs(p["pid"])}>'+(img96(p["img"], p["name"]) if p['img'] else '<span class="sp-noimg"></span>')+f'<div class="sp-info"><strong><a class="sp-pl" href="{e(ppath(cid,p["pid"]))}">{e(p["name"])}</a></strong><div class="sp-chk">Confirmed for: '+', '.join(f'<a href="/bikes/{bb["id"]}/">{e(bb["name"])}</a>' if bb in seo_bikes else e(bb['name']) for bb in bs[:8])+(' and more' if len(bs)>8 else '')+'</div>'+(f'<div><span class="sp-price">{money(p["price"]["p"])}</span><span class="sp-chk">{e(p["price"].get("v") or "")}{", checked "+e(p["price"]["chk"]) if p["price"].get("chk") else ""}</span></div>' if p['price'] and p['price'].get('p') is not None else '')+f'</div><div class="sp-act">{buy(p["price"])}</div></li>' for p,bs in items)
  urls.append(page(f'/parts/{cid}/',f"E-Moto {c['name']} Upgrades: Which Bikes They Fit | eBikePartsPicker",
    f"{len(items)+len(others)} aftermarket {c['name'].lower()} options for Sur-Ron, Talaria, E Ride Pro and more, with the bikes each seller confirms, and retailer prices, stock last checked {STOCK_CHECKED}.",
    f'<h1>{e(c["name"])} upgrades</h1><p class="seo-lede">{e(c["blurb"])}</p>'+(f'<ul class="sp-list" data-ux-fitlist>{li}</ul>' if li else '')+(f'<h2 id="more">More {e(c["name"].lower())} listings</h2><p class="sp-chk">Fit not confirmed for a specific bike yet. Open a part to see store prices and the fit status for each bike.</p><ul class="seo-links seo-az">'+''.join(f'<li><a href="/parts/{cid}/{e(o["pid"])}/">{e(o["name"])}</a></li>' for o in others)+'</ul>' if others else ''),[('Home','/'),('Parts','/parts/'),(c['name'],f'/parts/{cid}/')]))
cats_done=[u for u in urls if '/parts/' in u]
_SNAP_CAT={c['id']:c for c in SNAP['cats']}
def _cat_card(u):
  cid=u.rstrip("/").split("/")[-1]; c=CAT[cid]; sc=_SNAP_CAT.get(cid,{})
  opts=sc.get("opts") or []
  cnt=len(opts)
  th=next((o.get("img") for o in opts if o.get("img")), "")
  if th:
    bname=os.path.splitext(os.path.basename(th))[0]
    tp=f'img/parts/thumbs/{bname}.webp'
    src='/'+tp if os.path.exists(os.path.join(ROOT,tp)) else '/'+th
    im=f'<div class="parts-card-img"><img src="{e(src)}" alt="{e(c["name"])}" width="60" height="60" loading="lazy" decoding="async"></div>'
  else:
    im='<div class="parts-card-img"></div>'
  return f'<a class="parts-card" href="{u.replace(BASE,"")}">{im}<div><strong>{e(c["name"])}</strong><small>{cnt} part{"s" if cnt!=1 else ""}</small></div></a>'
cards=''.join(_cat_card(u) for u in cats_done)
urls.append(page('/parts/','E-Moto Parts by Category | eBikePartsPicker','Aftermarket e-moto parts by category, with the bikes each part is confirmed to fit.',f'<h1>Parts by category</h1><p class="seo-lede">Browse 2,617 fit-checked aftermarket parts across all {len(cats_done)} categories.</p><div class="parts-grid">{cards}</div>',[('Home','/'),('Parts','/parts/')]))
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
  agg={"@type":"AggregateOffer","priceCurrency":"USD","lowPrice":num(lo),"highPrice":num(hi),"offerCount":len(prs),"url":BASE+uq(path)}
  av=SCHEMA_AVAIL.get(effective_stock(o))
  if av: agg["availability"]=av
  pr={"@context":"https://schema.org","@type":"Product","name":o['name'],"description":fit_desc(desc),"sku":o['pid'],"url":BASE+uq(path),"offers":agg}
  if o.get('img'): pr["image"]=BASE+'/'+o['img']
  # no brand: the catalog badge field mixes brands, model names and category words, so it is not a reliable brand
  return [pr]
PARTURL={}
for c in SNAP['cats']:
  for o in c['opts']:
    path=f'/parts/{c["id"]}/{o["pid"]}/'; PARTURL[o['pid']]=ppath(c['id'],o['pid'])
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
    img=(f'<a class="pp-zoom" href="/{e(o["img"])}" data-ux-zoom><img src="/{e(o["img"])}" alt="{e(o["name"])} ({e(c["name"])})" width="560" height="560" fetchpriority="high"><span class="pp-zh" aria-hidden="true">Tap to zoom</span></a>') if o['img'] else '<div class="pp-noimg">No photo on file</div>'
    firstfit=[k for k,v in fit.items() if v=='confirmed']
    cta=f'<a class="pp-cta" href="{builder(firstfit[0],{c["id"]:o["pid"]})}">Add to a build \u2192</a>' if firstfit else ''
    body=(f'<article class="pp" data-ux-part="{e(o["pid"])}" data-name="{e(o["name"])}" data-img="{e(o["img"])}" data-url="{path}"><div class="pp-top"><figure class="pp-fig">{img}</figure><div class="pp-head"><span class="sp-cat">{e(c["name"])}</span><h1>{e(o["name"])}</h1><div data-ux-partfit=\'{pf}\' hidden></div><dl class="pp-specs">{dl}</dl>{G.part_buy_cta(o,host)}{cta}</div></div>'
      f'<h2>Store prices</h2>{pt}<h2>Which bikes it fits</h2>{ftab}</article>')
    nfit=len(firstfit)
    desc=f"{o['name']}: {('confirmed to fit '+str(nfit)+' bike'+('s' if nfit!=1 else '')) if nfit else 'fitment not verified'}"+(f", from {money(lo['p'])} at {lo['v']} (checked {lo.get('chk') or SNAP.get('checked','')})" if lo else '')+'. Specs and store prices from seller listings.'
    urls.append(page(path,f"{o['name']} \u2014 Fitment, Specs & Prices | eBikePartsPicker",desc,body,[('Home','/'),('Parts','/parts/')]+([(c['name'],f'/parts/{c["id"]}/')] if BASE+f'/parts/{c["id"]}/' in urls else [])+[(o['name'],path)],(BASE+'/'+o['img']) if o['img'] else None,ld_extra=product_ld(o,DUPPATH.get(path,path),desc),canonical=DUPPATH.get(path)))
    if path in DUPPATH: DUPS.add(BASE+uq(path))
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
# Bike upgrade guides ("best upgrades for [bike]"), v4.17.64: Bonnell 805 RX first.
# Generated here so the page, its prices/stock and its sitemap entry survive every regen.
# Only parts that are confirmed direct fits for the exact bike (snapshot fit == 'confirmed',
# which requires a confirmed_direct_fit FITMENT entry), in stock, with a real photo and a part page.
SNAPOPT={(c['id'],o['pid']):o for c in SNAP['cats'] for o in c['opts']}
CATNAME={c['id']:c['name'] for c in SNAP['cats']}
for bg in BIKE_GUIDES:
  bid=bg['bike']; b=BK[bid]; path=f'/guides/{bg["slug"]}/'
  nconf=sum(1 for c in SNAP['cats'] for o in c['opts'] if o['fit'].get(bid)=='confirmed')
  shown=[]
  def grow(cat,pid,why):
    o=SNAPOPT.get((cat,pid))
    if not o or o['fit'].get(bid)!='confirmed' or o.get('stock')!='in_stock' or not o.get('img') or not os.path.exists(os.path.join(ROOT,o['img'])) or not os.path.exists(os.path.join(ROOT,'parts',cat,pid,'index.html')):
      print('bike guide: skipped',pid,'(not confirmed / not in stock / no photo / no part page)'); return ''
    prs=[x for x in o['prices'] if x.get('p') is not None]
    if not prs: print('bike guide: skipped',pid,'(no price)'); return ''
    pr=min(prs,key=lambda x:x['p']); shown.append((cat,pid,o['name']))
    return (f'<li class="sp-row">{img96(o["img"], o["name"]+" for the "+b["name"])}<div class="sp-info"><span class="sp-cat">{e(CATNAME.get(cat,cat))}</span>'
      f'<strong><a class="sp-pl" href="{e(ppath(cat,pid))}">{e(o["name"])}</a></strong><div><span class="sp-price">{money(pr["p"])}</span>{G.drop_html(pr,TODAY)}<span class="sp-chk">{e(pr.get("v") or host(pr["url"]))}'
      f'{(", checked "+e(pr["chk"])) if pr.get("chk") else ""}</span></div><div class="sp-chk">{e(why)} Fit: {e((o.get("why") or {}).get(bid,""))}.</div></div>'
      f'<div class="sp-act">{buy(pr)}<a class="sp-open" href="{e(builder(bid,{cat:pid}))}">Add to build</a></div></li>')
  secs=''
  for h,items in bg['sections']:
    rows=''.join(grow(c,p,w) for c,p,w in items)
    if rows: secs+=f'<h2>{e(h)}</h2><ul class="sp-list">{rows}</ul>'
  specs=''.join(f'<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>' for k,v in bg['specs'])
  body=(f'<h1>Best upgrades for the {e(b["name"])}</h1>'
    f'<p class="seo-lede">Looking for the best upgrades for your {e(bg.get("short",b["name"]))}? Every part below is a confirmed direct fit for the {e(b["name"])}: the seller or manufacturer listing names this exact bike. Each one is in stock with a real product photo, and every price was checked on the retailer\u2019s page (stock last checked {e(STOCK_CHECKED)}). Our catalog has {nconf} confirmed-fit {e(b["name"])} parts in total, including OEM replacement parts; this guide picks out the upgrades.</p>'
    f'<figure class="seo-hero"><img src="/img/bikes/{bid}-800.webp?v={IMGV}" srcset="/img/bikes/{bid}-800.webp?v={IMGV} 800w, /img/bikes/{bid}.webp?v={IMGV} 1600w" sizes="(max-width: 900px) 100vw, 720px" fetchpriority="high" decoding="async" alt="{e(b["name"])} electric dirt bike" width="800" height="500"></figure>'
    f'<p class="seo-cta"><a class="cta" href="{e(builder(bid))}">Open the {e(b["name"])} in the builder</a> <a href="/bikes/{bid}/">All {nconf} confirmed {e(b["name"])} parts</a></p>'
    f'<h2>{e(b["name"])} stock specs</h2><dl class="seo-specs">{specs}</dl>'
    f'<p class="sp-chk">Specs from <a href="{e(bg["spec_src"])}" rel="noopener" target="_blank">{e(bg.get("spec_src_name","Bonnell"))}</a>; price {e(bike_price(b))}.</p>'
    + (f'<h2>{bg["setup"][0]}</h2><p>{bg["setup"][1]}</p>' if 'setup' in bg else f'<h2>Start with setup before buying parts</h2><p>The stock Sirris suspension is fully adjustable for compression, rebound and preload, and Sirris publishes a setup chart by rider weight in its Bonnell owner\u2019s guide. Setting sag and clickers for your weight costs nothing. If the fork or shock still feels too soft or too stiff for your weight, the Sirris spring swaps below are the next step.</p>')
    + secs +
    f'<h2>Build your {e(b["name"])}</h2><p>Use the <a href="{e(builder(bid))}">{e(b["name"])} builder</a> to add parts and see your build total, or browse <a href="/bikes/{bid}/">every confirmed {e(b["name"])} part</a>, including replacement parts. <a href="/fitment-methodology">How we confirm fitment</a>.</p>')
  art={"@context":"https://schema.org","@type":"Article","headline":f"Best upgrades for the {b['name']}","mainEntityOfPage":BASE+path,"image":BASE+f"/img/og/{bid}.jpg","dateModified":TODAY}
  il={"@context":"https://schema.org","@type":"ItemList","name":f"Best upgrades for the {b['name']}","numberOfItems":len(shown),"itemListElement":[{"@type":"ListItem","position":i+1,"name":n,"url":BASE+uq(ppath(c,p))} for i,(c,p,n) in enumerate(shown)]}
  urls.append(page(path,bg['title'],bg['desc'],body,[('Home','/'),('Bikes','/bikes/'),(b['name'],f'/bikes/{bid}/'),('Best upgrades',path)],BASE+f'/img/og/{bid}.jpg',[art,il]))
  print('bike guide',path,len(shown),'parts shown of',nconf,'confirmed')

if _GI_PENDING:
  _ugs={}
  for bg in BIKE_GUIDES:
    _ugs.setdefault(bg['bike'],[]).append(f'<li><a href="/guides/{e(bg["slug"])}/">Best upgrades for the {e(BK[bg["bike"]]["name"])}</a></li>')
  _listed={bid for bid,_ in _gi}
  _secs=[h.replace('{UG:'+bid+'}',''.join(_ugs.get(bid,[]))) for bid,h in _gi]
  for bg in BIKE_GUIDES:
    if bg['bike'] not in _listed:
      _listed.add(bg['bike']); _secs.append(f'<h2 id="{e(bg["bike"])}">{e(BK[bg["bike"]]["name"])}</h2><ul class="seo-links">'+''.join(_ugs[bg['bike']])+'</ul>')
  _ng=len(D['guides'])+len(BIKE_GUIDES)
  urls.append(page('/guides/','E-Moto Build Guides | eBikePartsPicker',
    f'{_ng} fit-checked e-moto build and upgrade guides, grouped by bike, with confirmed parts and checked prices. Stock last checked {STOCK_CHECKED}.',
    f'<h1>Build guides</h1><p class="seo-lede">{_ng} guides grouped by bike. Every part is a confirmed fit for that bike (the seller listing names it) and every price was checked on the retailer’s page.</p>'+''.join(_secs),
    [('Home','/'),('Build guides','/guides/')]))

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
# Static hand-written pages had no canonical tag, so Google picked one itself (and /about vs /about.html vs /about/
# are all reachable). Stamp a self-canonical that equals the sitemap URL exactly (extensionless, as Cloudflare Pages serves it).
for _s_ in static:
  _fp=os.path.join(ROOT,_s_.strip('/') or 'index.html')
  if _s_=='/' or not os.path.exists(_fp): continue
  _t=open(_fp).read()
  if 'rel="canonical"' not in _t:
    _t=_t.replace('<link rel="icon"','<link rel="canonical" href="'+BASE+_s_[:-5]+'">\n<link rel="icon"',1)
    open(_fp,'w').write(_t); print('canonical stamped on',_s_)
# compare/ and upgrades/ are written by scripts/build_upgrades_vs.py, which must run AFTER this script (this script
# rewrites sitemap.xml from scratch). Listing the pages already on disk here means the sitemap keeps them even if the
# order is ever wrong; build_upgrades_vs.py only appends URLs that are missing, so there are no duplicates.
def _ondisk(sec):
  out=[]
  for _f in sorted(_glob.glob(os.path.join(ROOT,sec,'**','index.html'),recursive=True)):
    if 'name="robots"' in open(_f).read(): continue
    out.append(BASE+uq('/'+os.path.relpath(os.path.dirname(_f),ROOT)+'/'))
  return out
allu=[BASE+(s[:-5] if s.endswith('.html') else s) for s in static if os.path.exists(os.path.join(ROOT,s.strip('/') or 'index.html'))]+[u for u in urls if u not in NOINDEX and u not in DUPS]+[u for u in _ondisk('compare')+_ondisk('upgrades') if u not in urls]
open(os.path.join(ROOT,'sitemap.xml'),'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+''.join(f'  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod></url>\n' for u in allu)+'</urlset>\n')
open(os.path.join(ROOT,'robots.txt'),'w').write(f'User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap.xml\n')
print(len(allu),'urls',len(NOINDEX),'thin bike pages noindex',len(DUPS),'duplicate part pages canonicalised to a primary')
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
