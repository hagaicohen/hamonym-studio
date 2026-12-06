
from pathlib import Path
import importlib.util,json,re,shutil,sys,tempfile
from collections import Counter
from bs4 import BeautifulSoup

T=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('owner_media',T/'apply-r13-1-media-approval.py')
owner=importlib.util.module_from_spec(spec);spec.loader.exec_module(owner)
L,R,f=owner.L,owner.R,owner.f
CAT=owner.private.read(T.parents[1]/'src/app/shared/config/category-catalog.json')
OWNER_METADATA=owner.private.read(T/'r13-2-owner-metadata.json',{})
def category(value):
 return next((x['id'] for x in CAT if value in (x['id'],x.get('campaign',{}).get('label'))),None)
def project(output):
 draft=owner.private.read(L/'portal-home-draft.json')
 assets=owner.private.read(R/'package-manifest.json')['campaigns']
 approved=owner.private.read(R/'r13-1-owner-approval.json')
 assert approved['public'] and approved['reference']==owner.approval
 ids=[row for row in draft['historical'] if row['selected']]
 assert len(ids)==23 and {row['id'] for row in ids}==set(assets)
 output=output.resolve()
 output.parent.mkdir(parents=True,exist_ok=True)
 report=[]
 with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
  sources=Path(tmp)/'source'
  sources.mkdir()
  plan={'version':1,'scope':'public-archive-release','historicalVisible':True,
        'defaultAccent':draft['defaultAccent'],'categoryAccents':{x['id']:x['accent'] for x in draft['categories'] if x['accent']},'campaigns':[]}
  for choice in ids:
   id=choice['id']; snap=owner.page(id);cv=snap['convertedPreview']
   folder=sources/id;folder.mkdir()
   available=assets[id]['media'];embeds=cv.get('approvedEmbeds',{})
   known=set(available)|set(embeds)
   removed=Counter()
   def sanitize(value):
    if isinstance(value,list):return [sanitize(x) for x in value]
    if isinstance(value,dict):return {key:sanitize(v) for key,v in value.items() if key not in f.PRIVATE_FIELDS}
    if not isinstance(value,str):return value
    def ref(match):
     if match[0] in known:return match[0]
     removed[match[0]]+=1
     return ''
    if re.search(r'<\s*(?:img|picture|source|video|audio|iframe|embed|object|script|style|link)\b|url\s*\(',value,re.I):
     soup=BeautifulSoup(value,'html.parser')
     for node in soup.find_all(['img','picture','source','video','audio','iframe','embed','object','script','style','link']):
      node.decompose()
     for node in soup.find_all(style=True):
      if re.search(r'url\s*\(',node['style'],re.I):del node['style']
     value=str(soup)
    return f.HANDLE.sub(ref,value)
   document=sanitize({key:value for key,value in cv['document'].items() if key in f.DOCUMENT_FIELDS})
   owner.clean_titles(document)
   if id == '346' and not embeds.get(cv['document']['content']['hero'].get('video')):
    document['content']['hero'].update(mediaType='image',image=assets[id]['cover']['handle'],video='')
   rewards=[{key:sanitize(x[key]) for key in ('id','name','amount','description','image') if key in x} for x in cv.get('rewards',[])]
   partners=[{key:sanitize(x[key]) for key in ('name','handle') if key in x} for x in cv.get('partners',[]) if x.get('handle') in available]
   studio={'document':document,'rewards':rewards,'partners':partners,'bindings':{}}
   used=set(f.inspect_public({key:value for key,value in studio.items() if key!='bindings'}))
   required=used|set(available)
   bindings={}
   payload=[]
   occupied=set()
   for h in sorted(required):
    binding=cv.get('bindings',{}).get(h)
    if h in available:
     assert binding and (binding.get('reviewStatus')=='approved' or binding.get('reviewedForPrivatePreview') is True), (id,h)
     role,ordinal=binding['role'],binding['ordinal']
    else:
     assert h in embeds,(id,h)
     role,ordinal='video',20000+len(occupied)
    assert (role,ordinal) not in occupied,(id,role,ordinal)
    occupied.add((role,ordinal))
    bindings[h]={'role':role,'ordinal':ordinal,'reviewStatus':'approved'}
    entry={'role':role,'ordinal':ordinal,'approvedForPublication':True}
    if h in available:
     item=available[h]
     src=R/id/item['file']; dest=folder/item['file']
     assert f.digest(src)==item['sha256']
     if not dest.exists():shutil.copyfile(src,dest)
     entry.update(file=f'{id}/{dest.name}',sha256=item['sha256'])
    else: entry['embed']=f.provider_url(embeds[h])
    payload.append(entry)
   studio['bindings']=bindings
   facts=snap.get('historicalHeroFacts',{})
   def field(name):
    entry=facts.get(name,{})
    manual=entry.get('manualValue')
    source=entry.get('sourceValue')
    if manual is not None:return owner.display_text(manual)
    proposed=OWNER_METADATA.get(id,{})
    if name=='category' and proposed.get('approvedCategory'):return proposed['approvedCategory']
    if id in ('25','293') and name=='location':return proposed.get(name) or source
    return owner.display_text(source or proposed.get(name))
   metrics=snap.get('approvedMetrics')
   if metrics:
    metrics={key:metrics[key] for key in ('animate','values','progress','progressExact','fill') if key in metrics}
    metrics['values']=[{key:x[key] for key in ('key','unit','currency','value') if key in x} for x in metrics['values']]
   values={x['key']:x for x in (metrics or {}).get('values',[])}
   def metric(key):
    x=values.get(key)
    return {'value':x['value'],'currency':x.get('currency')} if x and isinstance(x.get('value'),str) else None
   title=owner.display_text(field('title') or snap.get('title') or document['content'].get('hero',{}).get('title'))
   assert title,id
   organizer=field('organizer') or owner.display_text(document['content'].get('campaignInfo',{}).get('organizer')) or None
   card={'id':id,'approvalReference':owner.approval,'title':title,'organizer':organizer,
         'description':owner.display_text(field('summary') or snap.get('excerpt')) or None,
         'category':category(field('category')),'accent':choice.get('accent'),
         'studioAccent':document.get('theme',{}).get('primary') if snap.get('portalColorEditable') is False else None,
         'raised':metric('raised'),'target':metric('target'),
         'comparable':(metrics or {}).get('progress') is not None,
         'supporters':(values.get('supporters') or {}).get('value')}
   attrs={k:v for k in ('manager','location') if (v:=field(k))}
   exported={'studio':studio,'metrics':metrics}
   if attrs:exported['attributes']=attrs
   page=folder/'projection.json'
   f.write(page,exported)
   entry={'approvedForPublication':True,'card':card,'media':payload,
       'page':{'approvedForPublication':True,'file':f'{id}/projection.json','sha256':f.digest(page)}}
   cover=assets[id]['cover']
   assert cover,id
   name=cover['file']; target=folder/name
   if not target.exists():shutil.copyfile(R/id/name,target)
   entry['cover']={'approvedForPublication':True,'file':f'{id}/{name}','sha256':f.digest(target)}
   plan['campaigns'].append(entry)
   report.append({'id':id,'files':len(available),'embeds':len(payload)-len(available),'omittedUnboundReferences':dict(removed)})
  approval=sources/'release-approval.json'
  f.write(approval,plan)
  result=f.build(approval,sources,output)
  f.write(output/'staging-integrity-report.json',{'campaigns':report,'publicDeployment':False})
  print(json.dumps({'campaigns':result,'files':sum(x.is_file() for x in output.rglob('*')),
                    'bytes':sum(x.stat().st_size for x in output.rglob('*') if x.is_file())}))

if __name__=='__main__':
 project(Path(sys.argv[1]))
