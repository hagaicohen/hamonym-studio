
from pathlib import Path
import importlib.util,csv,json,re,sys,html,hashlib,os
from urllib.parse import urlsplit
from bs4 import BeautifulSoup

T=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('private_package',T/'build-private-acceptance.py')
private=importlib.util.module_from_spec(spec);spec.loader.exec_module(private)
f=private.formats
L,R=private.LOCAL,private.RELEASE
approval='owner-r13-1-media'
posters=private.read(L/'r13-1-binding-evidence.json')
assert len([p for p in posters if p.get('confirmedCampaignVideo')])==19
def atomic(path,value):
 tmp=path.with_suffix('.writing.tmp')
 f.write(tmp,value)
 tmp.replace(path)
def display_text(value):
 if not isinstance(value,str): return value
 for _ in range(3):
  decoded=html.unescape(value)
  decoded=re.sub(r'\u2039(/?(?:br|hr|h[1-6]|p|div|strong|em|b|i|span)\s*/?)\u203a',r'<\1>',decoded,flags=re.I)
  soup=BeautifulSoup(decoded,'html.parser')
  for node in soup.find_all(['script','style','iframe','svg','object','template']):
   node.decompose()
  text=soup.get_text(' ',strip=True)
  if text==value: break
  value=text
 return ' '.join(value.split())
def clean_titles(document):
 for section in ('hero','title'):
  props=document['content'].get(section,{})
  for key in ('title','subtitle','orgName'):
   if isinstance(props.get(key),str): props[key]=display_text(props[key])
def page(id):
 return private.read(R/id/'approved-preview.json')
def save(id,doc):
 file=R/id/'approved-preview.json'
 atomic(file,doc)
 tmp=file.with_suffix('.hash.tmp')
 tmp.write_text(f.digest(file),encoding='ascii')
 tmp.replace(file.with_suffix('.sha256'))
def asset(id,doc,handle,owner_role,source):
 cv=doc['convertedPreview'];bindings=cv['bindings']; media=doc['presentation']['privateMedia']
 old=bindings.get(handle,{})
 role,ordinal=old.get('role',owner_role),old.get('ordinal')
 if ordinal is None:
  ordinal=1+max([int(x['ordinal']) for x in bindings.values() if x['role']==role]+[-1])
 bindings[handle]={'role':role,'ordinal':ordinal,'reviewStatus':'approved'}
 folder=R/id
 scratch=folder/(f.digest(source)+'.webp')
 if not scratch.exists(): f.render_image(source,scratch,owner_role=='poster')
 f.validate_media(scratch)
 cache=private.read(folder/'authorized-assets.json',{})
 cache[handle]={'file':scratch.name,'sha256':f.digest(scratch),'bytes':scratch.stat().st_size}
 atomic(folder/'authorized-assets.json',cache)
 entry={'role':role,'ordinal':ordinal,'url':f'/api/local/historical-campaigns/local-{id}-r7/media/{scratch.name}'}
 media[:]=[a for a in media if (a['role'],a['ordinal'])!=(role,ordinal)]+[entry]
 return handle

def apply():
 roots=[L/'recovery/assets',L/'reconverted/capture-stage/recovery/assets',L/'reconverted/recovery/assets']
 files={file.stem:file for root in roots for file in root.glob('*') if file.is_file()}
 covers={};closed=[]
 for row in posters:
  if not row.get('confirmedCampaignVideo'):continue
  id=row['campaign'];doc=page(id);cv=doc['convertedPreview'];hero=cv['document']['content']['hero']
  url=cv['approvedEmbeds'][hero['video']]
  assert urlsplit(url).path.rsplit('/',1)[-1]==row['providerId']
  source=files[row['sha256']]
  assert f.digest(source)==row['sha256']
  handle=asset(id,doc,row['handle'],'poster',source)
  hero['videoPoster']=handle
  if row['coverCandidate']:covers[id]=handle
  closed.append([id,'poster',handle])
  save(id,doc)
 for id,suffix in [('346','072d4e6e7592'),('4405','936bea284fac')]:
  doc=page(id);cv=doc['convertedPreview']
  matching=[h for h,b in cv['bindings'].items() if h.endswith(suffix) and b['reviewStatus']=='approved']
  assert len(matching)==1
  covers[id]=matching[0]
  if id=='346':
   source='https://www.youtube.com/embed/agp-EZSzB3Q'
   f.provider_url(source)
   hero=cv['document']['content']['hero']
   embeds = cv.setdefault('approvedEmbeds',{})
   if embeds.get(hero['video']) == source:
    del embeds[hero['video']]
   save(id,doc)
 candidates=[('2273','718-250.jpg','hamonymmedia:asset-3da513d6a06911d5514e85ba','hamonymmedia:asset-54dc68036d6fad63e01438dd'),
  ('2238','gdolim-content-2-1.jpg','hamonymmedia:asset-bc933de796cf242c44c73737','hamonymmedia:asset-4c9133e7183cb5836a64ff9b')]
 doc=page('2144')
 for attachment,filename,handle,old in candidates:
  src=Path('C:/Users/hagai/Downloads')/filename
  proof=next(r for r in posters if r.get('wordpressAttachment')==attachment)
  assert f.digest(src)==proof['sha256']
  asset('2144',doc,handle,'gallery',src)
  blocks=doc['convertedPreview']['document']['content']['story']['blocks'][0]['sections'][0]['blocks']
  matching=[b for b in blocks if b.get('type')=='image' and b.get('value') in (old,handle)]
  assert len(matching)==1
  matching[0]['value']=handle
  closed.append(['2144','story',handle])
 save('2144',doc)
 for id in private.read(R/'index.json')['campaigns']:
  doc=page(id)
  clean_titles(doc['convertedPreview']['document'])
  for key in ('title','excerpt'):
   doc[key]=display_text(doc.get(key))
  save(id,doc)
 atomic(R/'r13-1-owner-approval.json',{'reference':approval,'private':True,'public':True,'covers':covers,'closed':closed,
        'embedPending':{'campaign':'346','url':'https://www.youtube.com/embed/agp-EZSzB3Q','oembedStatus':404}})
 private.reconcile()

if __name__=='__main__':
 apply()
