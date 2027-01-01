"""Static '[bike] upgrades' and '[bike] vs [bike]' pages from real data only.
Input: data/seo-fit-snapshot.json (dumped from the live app's checkFit) + data/bikes.json.
Run: python3 scripts/build_upgrades_vs.py"""
import json,os,html,urllib.parse,re
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D=json.load(open(f'{R}/data/seo-fit-snapshot.json'))
BJ={b['id']:b for b in (lambda j:j if isinstance(j,list) else j['bikes'])(json.load(open(f'{R}/data/bikes.json')))}
BK={b['id']:b for b in D['bikes']}
BASE='https://ebikepartspicker.net'; IMGV='4.5.0'
def fit_title(t,mx=70):
  """Keep titles <=70 chars: drop middle ' | ' segments, then shorten long phrases, then trim the name at a word."""
  if len(t)<=mx: return t
  for a,b in [(' — Fitment, Specs & Prices',' — Fit & Prices'),(' | Fit-Checked, Prices Checked',''),(' Upgrades & Parts',' Parts'),(': Parts List & Total',' Build'),(': Which Bikes They Fit',''),(' Upgrades',''),(' — Fit & Prices','')]:
    if len(t)<=mx: break
    t=t.replace(a,b)
  if len(t)<=mx: return t
  suf=' | eBikePartsPicker'
  main=t[:-len(suf)] if t.endswith(suf) else t
  room=mx-len(suf)
  if len(main)>room: main=main[:room-1].rsplit(' ',1)[0].rstrip(' ,-|/:(—')+'…'
  return main+suf
def fit_desc(d,mn=50,mx=160):
  d=re.sub(r'\s+',' ',d or '').strip()
  if len(d)>mx: d=d[:mx-1].rsplit(' ',1)[0].rstrip(' ,;:.(—-')+'…'
  if len(d)<mn: d=(d+' Fit-checked e-moto parts, prices and builds on eBikePartsPicker.').strip()
  return d
e=lambda s: html.escape(str(s if s is not None else ''),quote=True)
money=lambda p: '${:,.0f}'.format(p) if p is not None else 'Not verified'
UP=['lightbee','ss20','mx4','ultrabee','ss30','mx5','sr','ventus-plus','komodo']
VS=[('lightbee','mx4'),('ultrabee','mx5'),('lightbee','ss20'),('sr','ultrabee'),('ultrabee','ss30'),('mx5','ss30'),('lightbee','sr'),('ss20','mx4'),('ultrabee','komodo'),('ventus-plus','ultrabee'),('storm-bee','ultrabee'),('mx4','ss30')]
# v4.17.68: extra compare pairs, picked automatically from real catalog data only.
# A bike qualifies only if it has a real price, peak kW, weight and wheel sizes, a real photo, an indexable bike page
# and at least 10 fit-checked catalog parts. Pairs must be the same wheel tier (mini front <=17in vs dirt bike),
# the same or an adjacent size class, and close in peak kW (<=1.6x) and price (<=1.5x). Each qualifying bike is paired
# with its 3 closest qualifying bikes (kW, price, weight distance); existing pairs and reverse duplicates are skipped.
import math,itertools
_ORDER={b['id']:i for i,b in enumerate(D['bikes'])}
def _nparts(bid): return sum(1 for c in D['cats'] for o in c['opts'] if o['fit'].get(bid) in('confirmed','requires_mod') and o['prices'])
def _wheels(bid): return BJ.get(bid,{}).get('stock_specs',{})
def _qualifies(bid):
  b=BK[bid]; s=_wheels(bid); bp=f'{R}/bikes/{bid}/index.html'
  if not all([b.get('price'),b.get('kw'),b.get('weight'),s.get('front_wheel_in'),s.get('rear_wheel_in')]): return False
  if not os.path.exists(f'{R}/img/bikes/{bid}-800.webp') or not os.path.exists(bp): return False
  if 'noindex' in open(bp).read(): return False
  return _nparts(bid)>=10
def extra_pairs():
  E=[b['id'] for b in D['bikes'] if _qualifies(b['id'])]
  tier=lambda b:'mini' if _wheels(b)['front_wheel_in']<=17 else 'dirt'
  SZ={'light':0,'mid':1,'full':2}; ex={frozenset(x) for x in VS}
  dist=lambda a,c: sum(math.log(BK[a][k]/BK[c][k])**2 for k in ('kw','price','weight'))
  cand={}
  for a,c in itertools.combinations(E,2):
    A,C=BK[a],BK[c]
    if tier(a)!=tier(c) or abs(SZ.get(A.get('size'),9)-SZ.get(C.get('size'),-9))>1: continue
    if max(A['kw'],C['kw'])/min(A['kw'],C['kw'])>1.6 or max(A['price'],C['price'])/min(A['price'],C['price'])>1.5: continue
    cand[(a,c)]=dist(a,c)
  sel=set()
  for b in E: sel.update(sorted([p for p in cand if b in p],key=lambda p:(cand[p],p))[:3])
  out=[]
  for a,c in sel:
    if frozenset((a,c)) in ex: continue
    x,y=sorted((a,c),key=lambda b:_ORDER[b]); out.append((x,y))
  return sorted(out,key=lambda p:(_ORDER[p[0]],_ORDER[p[1]]))
VS_BASE=list(VS); VS=VS+extra_pairs()
GOAL={'motor':'Power','controllers':'Power','controller':'Power','batteries':'Power','battery':'Power',
 'forks':'Suspension','fork':'Suspension','shocks':'Suspension','shock':'Suspension','linkage':'Suspension',
 'brakes':'Brakes','tires':'Wheels & tires','wheels':'Wheels & tires'}
def host(u): return urllib.parse.urlparse(u).netloc.replace('www.','')
def fits(bid):
  out={}
  for c in D['cats']:
    for o in c['opts']:
      st=o['fit'].get(bid)
      if st in('confirmed','requires_mod') and o['prices']:
        p=min(o['prices'],key=lambda x:x.get('p') or 9e9)
        out.setdefault(GOAL.get(c['id'],'Other upgrades'),[]).append((c['name'],o,st,p))
  return out
def head(title,desc,path,img):
  title=fit_title(title); desc=fit_desc(desc)
  return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title><meta name="description" content="{e(desc)}">
<link rel="canonical" href="{BASE}{path}"><meta property="og:type" content="article"><meta property="og:site_name" content="eBikePartsPicker"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{BASE}{path}"><meta property="og:image" content="{BASE}/img/bikes/{img}-800.webp">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='5' fill='%231a1a1a'/%3E%3Cpath d='M13 2 4 14h6l-1 8 9-12h-6l1-8z' fill='%23c6f135'/%3E%3C/svg%3E">
<link rel="manifest" href="/manifest.json">
<meta name="theme-color" content="#1a1a1a">
<link rel="apple-touch-icon" href="/img/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="eBikePartsPicker">
<link rel="stylesheet" href="/styles.css?v=4.17.88">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600;700&family=Oswald:wght@600;700&display=swap">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600;700&family=Oswald:wght@600;700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<noscript><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600;700&family=Oswald:wght@600;700&display=swap" rel="stylesheet"></noscript>
</head><body class="tp">
<header class="tp-head"><a class="tp-brand" href="/">eBikePartsPicker</a><div class="ux-tools"><button type="button" class="ux-sbtn" data-ux-search aria-label="Search parts, bikes and categories"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="ux-sbtn-t">Search</span><kbd>/</kbd></button><button type="button" class="ux-bike" data-ux-bike><span class="ux-bike-t">My Garage</span></button></div><a class="tp-back" href="/">← Back to the builder</a></header>
<nav class="b-catbar" aria-label="Shop by category"><div class="b-catbar-in"><a href="/bikes/">Shop by Bike</a><a href="/parts/controller/">Controllers</a><a href="/parts/motor/">Motors</a><a href="/parts/batteries/">Batteries</a><a href="/parts/fork/">Forks</a><a href="/parts/shock/">Shocks</a><a href="/parts/wheels/">Wheels</a><a href="/parts/brakes/">Brakes</a><a href="/compare/">Compare</a><a href="/power/">Power</a></div></nav>
<main class="tp-main">'''
FOOT='''<p class="seo-fine">Prices were checked on the retailer’s page on the date shown and can change. Fit status comes from the seller or manufacturer listing; confirm fitment, price and stock before you buy. Some links on this site are affiliate links (<a href="/affiliate-disclosure">disclosure</a>).</p></main>
<footer class="sitefoot tp-foot"><nav class="tp-nav"><a href="/about">About</a><a href="/contact">Contact</a><a href="/privacy">Privacy</a><a href="/terms">Terms of use</a><a href="/affiliate-disclosure">Affiliate disclosure</a><a href="/fitment-methodology">Fitment methodology</a><a href="/report-a-part">Report a part</a></nav></footer>
<script src="/track.js?v=1" defer></script>
<script src="/view.js?v=1" defer></script>
<script src="/ux.js?v=4.17.88" defer></script>
<!-- PWA install banner off for now (Josh, Nov 17). Manifest + service worker stay so it can come back later. Suppress the browser native prompt; do not call prompt(). -->
<script>window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();});</script>
<script>if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){});});}</script>
<nav class="b-mobnav" aria-label="Mobile navigation"><button type="button" class="b-mni" data-ux-bike><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg><span>Garage</span></button><a class="b-mni" href="/parts/"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>Parts</span></a><a class="b-mni b-mni-home" href="/"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg><span>Home</span></a><a class="b-mni" href="/bikes/"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2"/></svg><span>Bikes</span></a><a class="b-mni" href="/#%7B%22b%22%3A%22ultrabee%22%7D"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg><span>Builder</span></a></nav>
</body></html>'''
def spec(bid):
  b=BK[bid]; s=BJ.get(bid,{}).get('stock_specs',{})
  src={'msrp':'MSRP','voro':'at Voro Motors'}.get(b['src'],'retailer price')
  return {'Price':f"{money(b['price'])} ({src})",'Peak power':f"{b['kw']} kW" if b.get('kw') else 'Not verified',
   'Weight':f"{b['weight']} lb" if b.get('weight') else 'Not verified',
   'Wheels (F/R)':f"{s['front_wheel_in']}\" / {s['rear_wheel_in']}\"" if s.get('front_wheel_in') else 'Not verified',
   'Size class':{'light':'Lightweight','mid':'Mid-size','full':'Full-size'}.get(b.get('size'),'Not verified')}
pages=[]
for bid in UP:
  b=BK[bid]; g=fits(bid); n=sum(len(v) for v in g.values()); path=f'/upgrades/{bid}/'
  t=f"{b['name']} Upgrades: {n} Fit-Checked Parts by Goal | eBikePartsPicker"
  d=f"{b['name']} upgrades grouped by goal — power, suspension, brakes, wheels and tires — with seller-confirmed fitment and prices checked on the retailer page."
  h=head(t,d,path,bid)+f'<h1>{e(b["name"])} upgrades</h1><img src="/img/bikes/{bid}-800.webp?v={IMGV}" alt="{e(b["name"])} electric dirt bike" width="800" height="500" style="width:100%;height:auto;border-radius:14px;background:#0d0f12">'
  h+=f'<p>{n} parts in our catalog have seller-confirmed fitment for the {e(b["name"])} (stock: {e(spec(bid)["Peak power"])}, {e(spec(bid)["Weight"])}). Grouped by what you want to improve. Parts marked “fits with mods” need the adapter or changes the seller lists.</p>'
  h+=f'<p><a class="cta" href="/#{{%22b%22:%22{bid}%22}}">Open the {e(b["name"])} in the builder</a> · <a href="/bikes/{bid}/">All {e(b["name"])} parts</a></p>'
  for goal in ['Power','Suspension','Brakes','Wheels & tires','Other upgrades']:
    if goal not in g: continue
    h+=f'<h2>{goal}</h2><ul>'
    for cn,o,st,p in sorted(g[goal],key=lambda x:(x[0],x[3].get('p') or 9e9)):
      h+=f'<li><strong>{e(o["name"])}</strong> <small>({e(cn)}{", fits with mods" if st=="requires_mod" else ""})</small> — {money(p.get("p"))} at <a href="{e(p["url"])}" rel="noopener" target="_blank">{e(p.get("v") or host(p["url"]))}</a>{", checked "+e(p["chk"]) if p.get("chk") else ""}</li>'
    h+='</ul>'
  os.makedirs(R+path,exist_ok=True); open(R+path+'index.html','w').write(h+FOOT); pages.append(path)
for a,c in VS:
  A,C=BK[a],BK[c]; sa,sc=spec(a),spec(c); fa,fc=sum(len(v) for v in fits(a).values()),sum(len(v) for v in fits(c).values())
  path=f'/compare/{a}-vs-{c}/'
  t=f"{A['name']} vs {C['name']}: Specs, Price & Upgrade Options | eBikePartsPicker"
  d=f"{A['name']} vs {C['name']} side by side: price, peak power, weight, wheel sizes and how many fit-checked upgrade parts each has."
  h=head(t,d,path,a)+f'<h1>{e(A["name"])} vs {e(C["name"])}</h1>'
  h+=f'<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><img src="/img/bikes/{a}-800.webp?v={IMGV}" alt="{e(A["name"])} electric dirt bike" width="800" height="500" style="width:100%;height:auto;border-radius:12px"><img src="/img/bikes/{c}-800.webp?v={IMGV}" alt="{e(C["name"])} electric dirt bike" width="800" height="500" style="width:100%;height:auto;border-radius:12px"></div>'
  h+=f'<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;margin:16px 0"><tr><th style="text-align:left"></th><th style="text-align:left">{e(A["name"])}</th><th style="text-align:left">{e(C["name"])}</th></tr>'
  for k in sa: h+=f'<tr style="border-top:1px solid #2a2f37"><td style="padding:8px 6px">{k}</td><td>{e(sa[k])}</td><td>{e(sc[k])}</td></tr>'
  h+=f'<tr style="border-top:1px solid #2a2f37"><td style="padding:8px 6px">Fit-checked upgrade parts in our catalog</td><td>{fa}</td><td>{fc}</td></tr></table></div>'
  def diff(k,x,y,u,lo=False):
    if x is None or y is None: return ''
    if x==y: return f'<li>Same {k}: {x}{u}.</li>'
    hi,lw=(A,C) if (x>y)!=lo else (C,A); v=abs(x-y)
    amt=('${:,.0f}'.format(v) if u==' USD' else f'{round(v,1):g}{u}'); return f'<li>The {e(hi["name"])} has {"lower" if lo else "higher"} {k} by {amt}.</li>'
  h+='<h2>Key differences</h2><ul>'+diff('peak power',A.get('kw'),C.get('kw'),' kW')+diff('weight',A.get('weight'),C.get('weight'),' lb',True)+diff('price',A.get('price'),C.get('price'),' USD',True)+'</ul>'
  h+=f'<p>Specs are from manufacturer or retailer listings; ride feel, range and reliability aren’t compared here because we don’t have verified data for them.</p>'
  h+=f'<p><a class="cta" href="/upgrades/{a}/">{e(A["name"])} upgrades</a> <a class="cta" href="/upgrades/{c}/">{e(C["name"])} upgrades</a></p>' if a in UP and c in UP else '<p>'+' · '.join(f'<a href="/{d}/{x}/">{e(BK[x]["name"])} {"upgrades" if d=="upgrades" else "parts"}</a>' for x in (a,c) for d in [('upgrades' if x in UP else 'bikes')] if os.path.exists(f'{R}/{d}/{x}/index.html'))+'</p>'
  os.makedirs(R+path,exist_ok=True); open(R+path+'index.html','w').write(h+FOOT); pages.append(path)
# compare index + links from upgrades pages
li=''.join(f'<li><a href="/compare/{a}-vs-{c}/">{e(BK[a]["name"])} vs {e(BK[c]["name"])}</a></li>' for a,c in VS)
h=head('Compare E-Moto Bikes: Specs, Price & Upgrade Options | eBikePartsPicker','Side-by-side comparisons of popular e-moto bikes: price, peak power, weight, wheel sizes and fit-checked upgrade counts.','/compare/','ultrabee')+f'<h1>Compare bikes</h1><ul>{li}</ul>'
os.makedirs(R+'/compare',exist_ok=True); open(R+'/compare/index.html','w').write(h+FOOT); pages.append('/compare/')
for bid in UP:
  cs=[(a,c) for a,c in VS if bid in (a,c)]
  if not cs: continue
  f=R+f'/upgrades/{bid}/index.html'; s=open(f).read()
  s=s.replace('<p class="seo-fine">','<h2>Compare</h2><ul>'+''.join(f'<li><a href="/compare/{a}-vs-{c}/">{e(BK[a]["name"])} vs {e(BK[c]["name"])}</a></li>' for a,c in cs)+'</ul><p class="seo-fine">',1)
  open(f,'w').write(s)
sm=open(R+'/sitemap.xml').read()
# Only append URLs the sitemap does not already list (build_seo.py lists compare/upgrades pages already on disk), so a
# re-run never duplicates. Run build_seo.py FIRST: it rewrites sitemap.xml from scratch.
import re as _re
_lm=_re.search(r'<lastmod>([^<]+)</lastmod>',sm); _lm=f'<lastmod>{_lm.group(1)}</lastmod>' if _lm else ''
add=''.join(f'  <url><loc>{BASE}{p}</loc>{_lm}</url>\n' for p in pages if f'<loc>{BASE}{p}</loc>' not in sm)
open(R+'/sitemap.xml','w').write(sm.replace('</urlset>',add+'</urlset>'))
print(len(pages),'pages')

# v4.17.68: internal links. Every bike page gets a "Compare" list of the compare pages that include that bike
# (build_seo.py rewrites bike pages, so this runs after it). Existing links are not duplicated.
for bid in BK:
  cs=[(a,c) for a,c in VS if bid in (a,c)]
  f=f'{R}/bikes/{bid}/index.html'
  if not cs or not os.path.exists(f): continue
  s=open(f).read()
  cs=[(a,c) for a,c in cs if f'href="/compare/{a}-vs-{c}/"' not in s]
  if not cs or '<p class="seo-fine">' not in s: continue
  s=s.replace('<p class="seo-fine">','<h2>Compare</h2><ul>'+''.join(f'<li><a href="/compare/{a}-vs-{c}/">{e(BK[a]["name"])} vs {e(BK[c]["name"])}</a></li>' for a,c in cs)+'</ul><p class="seo-fine">',1)
  open(f,'w').write(s)
print(len(VS)-len(VS_BASE),'new compare pairs:',', '.join(f'{a}-vs-{c}' for a,c in VS[len(VS_BASE):]))
