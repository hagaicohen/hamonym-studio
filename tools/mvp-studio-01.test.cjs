'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const { outputFiles } = require('esbuild').buildSync({
  stdin: { resolveDir: path.join(root, 'src/app/modules/campaigns'), loader:'ts',
    contents: `export * from './mvp-studio/gadi-template';
      export * from './mvp-studio/gadi-slug';
      export * from './mvp-studio/gadi-story';
      export * from './campaign-editor-route';
      export * from './pages/campaign-creation-entry/creation-flow';
      export {canonicalDraft, normalizeContentI18n} from './utils/content-i18n';
      export {resolveTheme} from './builder/styles/campaign-styles';
      export {jerusalemEnd, donationEnded, mobileDonationAvailable} from './shared/mobile-donation';
      export {pageLayout} from './simple-studio/vendor-v462/public-page/parts/page-layout';
      export {fundraisingProgress} from './shared/components/fundraising-animation';` },
  write:false, bundle:true, platform:'node', format:'cjs', external:['@angular/core'],
});
const bundle = {exports:{}};
const ng = {InjectionToken:class {}, Injectable:()=>c=>c};
vm.runInThisContext('(function(module,require){'+outputFiles[0].text+'})')(bundle, name=>name==='@angular/core'?ng:require(name));
const { design,newGadiDraft,gadiDesign,canEditGadi,withDesign,gadiProjection,monthlyTerm,pageLayout,fundraisingProgress } = bundle.exports;

function fresh(){
  return newGadiDraft({layout:{foreign:'preserve'},status:'draft',offeringsEnabled:true,offerings:[],
    updates:[],suggestedAmounts:[],enableSuggestedAmounts:true,allowCustomAmount:true});
}

test('Invalid, locked or unversioned published records cannot enter MVP',()=>{
  const draft=fresh();
  assert.ok(canEditGadi(draft));
  assert.throws(()=>newGadiDraft({...draft,id:'existing'}));
  for(const patch of [{isLocked:true},{status:'published'},{publishedAt:'earlier'},{ownerType:'partner'}]){
    assert.equal(canEditGadi({...draft,...patch}),false);
  }
  for(const doc of [undefined,{}, {template:'panorama'}, {...draft.layout.simpleStudio,management:{campaignKind:'race'}},
    {...draft.layout.simpleStudio,mvp:{id:'unknown'}}]){
    assert.equal(gadiDesign({...draft,layout:{simpleStudio:doc}}),null);
  }
  assert.equal(gadiDesign({...draft,layout:{...draft.layout,pageFormat:'minimal'}}),null);
  const archive = structuredClone(draft);
  archive.layout.simpleStudio.content.stats.archiveMetrics = true;
  assert.equal(gadiDesign(archive),null);
});
test('The existing editor guard redirects only owned MVP drafts and keeps publication deep links',async()=>{
  const ts=require('typescript');
  const {of,firstValueFrom,throwError}=require('rxjs');
  const code=fs.readFileSync(path.join(root,'src/app/core/guards/campaign-editor.guard.ts'),'utf8');
  const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const draft={...fresh(),id:'campaign'};
  let reply=of(draft);
  const services={
    context:{active:()=>null,roles:()=>[]},router:{parseUrl:url=>url,createUrlTree:parts=>parts.join('/')},api:{getById:()=>reply}
  };
  const imports={
    '@angular/core':{inject:token=>services[token]},'@angular/router':{Router:'router'},rxjs:require('rxjs'),
    '../services/current-context.service':{CurrentContextService:'context'},
    '../../modules/campaigns/services/campaign-api.service':{CampaignApiService:'api'},
    '../../modules/campaigns/pages/campaign-creation-entry/creation-flow':bundle.exports,
    '../../modules/campaigns/mvp-studio/gadi-identity':{canEditGadi},
    '../../modules/campaigns/campaign-editor-route':bundle.exports
  };
  const guard={};
  vm.runInThisContext('(function(exports,require,localStorage){'+js+'\n})')(guard,name=>imports[name],{getItem:()=>true});
  const check=(keys=[],path='campaigns/:id/edit',values={})=>firstValueFrom(guard.campaignEditorGuard({
    paramMap:{get:()=>draft.id},routeConfig:{path},
    queryParamMap:{keys,get:key=>values[key] ?? null,has:key=>keys.includes(key)}
  },{}));
  assert.equal(await check(),'/mvp-studio/campaign');
  assert.equal(await check(['returnStep'],'campaigns/:id/edit',{returnStep:'3'}),true);
  assert.equal(await check(['returnStep'],'campaigns/:id/edit',{returnStep:'10'}),'/mvp-studio/campaign');
  assert.equal(await check(['publish']),'/mvp-studio/campaign');
  assert.equal(await check(['publish'],'campaigns/:id/simple-studio'),true);
  assert.equal(await check([],'campaigns/:id/simple-studio'),true);
  assert.equal(await check([],'mvp-studio/:id'),true);
  const create=(kind)=>guard.campaignEditorGuard({
    paramMap:{get:()=>null}, routeConfig:{path:'campaigns/create'},
    queryParamMap:{getAll:key=>key==='kind' && kind ? [kind]:[]}
  },{});
  assert.deepEqual(bundle.exports.campaignCreatePath(),['/campaigns/create']);
  assert.deepEqual(bundle.exports.campaignEditPath('campaign'),['/campaigns','campaign','edit']);
  assert.equal(create(),'/campaigns');
  services.context.roles=()=>[{role:'entity-manager'}];
  assert.equal(create(),bundle.exports.RESUME_CREATION);
  services.context.active=()=>({role:'entity-manager',context:{id:'org'}});
  assert.equal(create(),true);
  assert.equal(create('race'),'/campaigns/create/simple-studio');
  assert.equal(create('minimal'),'/campaigns/create/simple-studio');
  const live={...draft,status:'published',publishedAt:'2026-01-01',updatedAt:'2026-01-02'};
  reply=of(live);
  assert.equal(await check(['ref']),'/mvp-studio/campaign');
  assert.equal(await check(['returnStep'],'campaigns/:id/edit',{returnStep:'10'}),true);
  for(const patch of [{isLocked:true},{layout:{...draft.layout,pageFormat:'minimal'}},{layout:{simpleStudio:{
    ...draft.layout.simpleStudio,management:{campaignKind:'race'}}}}]){
    reply=of({...live,...patch});
    assert.equal(await check(),true);
  }
  reply=of({...live,id:'other'});
  assert.equal(await check(),'/campaigns');
  reply=of({...draft,layout:{}});
  assert.equal(await check([],'mvp-studio/:id'),'/campaigns/campaign/edit');
  assert.equal(await check(),true);
  reply=throwError(()=>new Error('Unauthorized'));
  assert.equal(await check(),'/campaigns');
});
test('R2 independent device settings preserve pre-device campaigns on first edit',()=>{
  const {deviceChange,heroSettings}=bundle.exports;
  const draft=fresh(), cfg=gadiDesign(draft);
  assert.equal(heroSettings(cfg,false).logoPosition,'right');
  assert.equal(heroSettings(cfg,true).logoPosition,'center');
  const prev=design({heroText:'left',logoPosition:'center',heroHeight:'high',frameSize:142,focus:45,logoSize:62});
  const old=heroSettings(prev,true);
  const moved=withDesign(draft,{...cfg,...deviceChange(cfg,false,{heroAlign:'left'})});
  assert.equal(heroSettings(gadiDesign(moved),false).heroText,'right');
  const resized=withDesign(draft,{...cfg,...deviceChange(cfg,false,{frameSize:200})});
  assert.equal(gadiDesign(JSON.parse(JSON.stringify(resized))).mobileHero.frameSize,undefined);
  const patch={heroAlign:'left',heroText:'center',logoPosition:'right',frameSize:175,logoSize:55,focus:87,heroHeight:'low'};
  for(const mobile of [true,false]){
    const next=gadiDesign(JSON.parse(JSON.stringify(withDesign(draft,{...prev,...deviceChange(prev,mobile,patch)}))));
    assert.deepEqual(heroSettings(next,mobile),patch);
    assert.deepEqual(heroSettings(next,!mobile),old);
  }
});
test('R1 keeps existing defaults and saves independent HERO choices and declaration',()=>{
  const draft=fresh(), doc=draft.layout.simpleStudio;
  delete doc.mvp.heroHeight; delete doc.mvp.section46;
  const previous=gadiDesign(draft);
  assert.equal(previous.section46,false);
  assert.equal(previous.heroHeight,undefined);
  for (const section46 of [true,false]) for (const heroHeight of ['low','regular','high']) {
    const params={...previous,section46,heroHeight,heroText:'left',heroAlign:'right',logoPosition:'center',frameSize:190};
    assert.deepEqual(gadiDesign(withDesign(draft,params)),params);
  }
  assert.equal(design({section46:'false'}).section46,false);
  assert.equal(design({frameSize:500}).frameSize,220);
});
test('Validated and independent design options, no source mutation',()=>{
  const draft=fresh(), cfg=gadiDesign(draft);
  assert.equal(cfg.desktop,'justify');assert.equal(cfg.mobile,'center');
  const changed=withDesign(draft,{...cfg,desktop:'left',accent:'url(bad)',body:'injected',animate:false});
  assert.equal(changed.layout.foreign,'preserve');
  assert.deepEqual(gadiDesign(changed),{...cfg,desktop:'left',animate:false});
  assert.deepEqual(gadiDesign(draft),cfg);
  assert.equal(cfg.section46,true);
  assert.equal(cfg.heroHeight,'regular');
  assert.equal(design({faq:[null,{}]}).faq.length,0);
});
test('Logo V2 preserves earlier logos and caps every size to the rounded frame',()=>{
  const draft=fresh();
  const cfg=gadiDesign(draft);
  assert.deepEqual([cfg.logoStyle,cfg.logoRadius,cfg.logoSize],['round',50,68]);
  for(const [radius,limit] of [[0,92],[25,85],[50,70]]){
    const changed=withDesign(draft,{...cfg,logoStyle:'clear',logoRadius:radius,logoSize:99,logoOpacity:20,logoPosition:'left'});
    const saved=gadiDesign(JSON.parse(JSON.stringify(changed)));
    assert.deepEqual([saved.logoStyle,saved.logoSize,saved.logoOpacity,saved.logoPosition],['clear',limit,20,'left']);
  }
  assert.equal(design({logoRadius:100,logoSize:-1}).logoSize,43);
  const doc=draft.layout.simpleStudio;
  for(const key of ['logoStyle','logoSize','logoRadius'])delete doc.mvp[key];
  doc.content.hero.orgLogo='original.png';
  const previous=gadiDesign(draft);
  assert.equal(previous.logoStyle,'old');
  assert.equal(previous.logoSize,undefined);
  const reloaded=JSON.parse(JSON.stringify(withDesign(draft,{...previous,logoOpacity:50})));
  assert.equal(gadiDesign(reloaded).logoSize,undefined);
  assert.equal(reloaded.layout.simpleStudio.content.hero.orgLogo,'original.png');
});

test('App navigation releases the loader for MVP creation and leaves other campaign loaders alone',()=>{
  const ts=require('typescript'),{Subject,EMPTY}=require('rxjs');
  const source=fs.readFileSync(path.join(root,'src/app/app.component.ts'),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true
  }}).outputText;
  class RoutesRecognized {}
  class NavigationEnd {}
  const imports={'@angular/router':{RoutesRecognized,NavigationEnd},
    '@angular/core':{Component:()=>()=>{},ViewChild:()=>()=>{}}};
  const app={};
  vm.runInThisContext('(function(exports,require){'+js+'\n})')(app,name=>imports[name]??{});
  const events=new Subject();
  let visible=false;
  const instance=Object.assign(Object.create(app.AppComponent.prototype),{
    router:{events,url:'/dashboard'},portalSettings:{publicSettings:()=>EMPTY},
    loader:{show:()=>visible=true,hide:()=>visible=false},syncHeader(){},portalRoute:()=>false,
    campaignNavigationFailed:{set(){}},loadingCampaignRoute:{set(){}}
  });
  instance.ngOnInit();
  for(const [url,expected] of [['/campaigns/create',false],['/campaigns/create?kind=donation',false],
      ['/campaigns/create/simple-studio',true],['/campaigns',true]]){
    events.next(Object.assign(new RoutesRecognized(),{url,state:{root:{data:{}}}}));
    assert.equal(visible,true);
    events.next(Object.assign(new NavigationEnd(),{url,urlAfterRedirects:url}));
    assert.equal(visible,expected,url);
  }
  instance.ngOnDestroy();
});

test('Opening the editor creates only a local Gadi draft for the selected eligible organization',async()=>{
  const ts=require('typescript'),rxjs=require('rxjs');
  const source=fs.readFileSync(path.join(root,'src/app/modules/campaigns/mvp-studio/mvp-studio.component.ts'),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true
  }}).outputText;
  let org='org',status='active',id=null,writes=0;
  const services={
    ActivatedRoute:{snapshot:{paramMap:{get:()=>id},queryParamMap:{has:()=>false}}},
    CampaignPublicationService:{url:d=>'https://example.test/'+d.slug},
    CurrentContextService:{active:()=>({role:'entity-manager',context:{id:org}})},
    EntitiesService:{getEntityById:key=>rxjs.of({id:key,status})},
    AuthService:{currentUser:()=>({full_name:'Creator',picture:'/account.webp'})},
    CampaignStudioStateService:{draft:{status:'draft',layout:{},suggestedAmounts:[]}},
    CampaignApiService:{create:()=>{writes++;return rxjs.EMPTY;},
      getForStudio:()=>rxjs.of({campaign:{...fresh(),id:'saved'}})}
  };
  const decorator=()=>()=>{};
  const imports={
    '@angular/core':{inject:t=>services[t],Component:decorator,ViewChild:decorator,HostListener:decorator,signal:v=>()=>v},
    rxjs,'./gadi-template':bundle.exports,'./gadi-slug':bundle.exports,'../pages/campaign-creation-entry/creation-flow':bundle.exports
  };
  const studio={};
  vm.runInThisContext('(function(exports,require,document){'+js+'\n})')(studio,
    name=>imports[name]??new Proxy({},{get:(_,key)=>key}),{baseURI:'https://example.test/'});
  const editor=new studio.MvpStudioComponent();
  await editor.ngOnInit();
  assert.equal(editor.draft?.entityId,org);
  assert.ok(canEditGadi(editor.draft));
  assert.equal(editor.managerProfile.photo,'/account.webp');
  assert.equal(editor.managerProfile.manager,'Creator');
  editor.setGoal(1250000);
  assert.equal(editor.draft.targetAmount,1250000);
  editor.changeAmount('suggestedAmounts',0,125);
  editor.changeAmount('suggestedAmounts',1,125);
  assert.ok(editor.amountError('suggestedAmounts'));
  editor.changeAmount('suggestedAmounts',1,null);
  assert.ok(editor.amountError('suggestedAmounts'));
  editor.changeAmount('suggestedAmounts',1);
  assert.deepEqual(editor.draft.suggestedAmounts,[125]);
  const owner=editor.draft.managerName;
  editor.editManager({manager:'Public name',photo:'/portrait.webp'});
  assert.deepEqual(editor.managerProfile,{manager:'Public name',photo:'/portrait.webp',role:'מנהל הקמפיין'});
  assert.equal(editor.draft.managerName,owner);
  editor.editManager({photo:''});
  assert.equal(editor.managerProfile.photo,'');
  editor.draft.layout.simpleStudio.management.managerRevision='protected';
  editor.editManager({manager:'Public credit',photo:'/second.webp'});
  const doc=JSON.parse(JSON.stringify(editor.draft.layout.simpleStudio));
  assert.deepEqual(bundle.exports.storyManager(doc.content.campaignInfo),{manager:'Public credit',photo:'/second.webp',role:'מנהל הקמפיין'});
  assert.equal(doc.content.campaignInfo.manager,'Public name');
  assert.equal(doc.content.campaignInfo.photo,'');
  assert.equal(doc.management.managerRevision,'protected');
  editor.draft.entityLogo='org.png';
  editor.selectLogo('campaign.png');
  assert.equal(editor.draft.entityLogo,'org.png');
  assert.equal(editor.draft.campaignLogoUrl,'campaign.png');
  assert.equal(editor.config.logoPosition,'right');
  assert.equal(editor.config.logoOpacity,100);
  editor.theme({logoPosition:'left',logoOpacity:20});
  const saved=JSON.parse(JSON.stringify(editor.draft));
  assert.equal(gadiDesign(saved).logoOpacity,20);
  assert.equal(gadiDesign(saved).logoPosition,'left');
  assert.equal(saved.layout.simpleStudio.content.hero.orgLogo,'campaign.png');
  editor.selectLogo(editor.draft.entityLogo,true);
  assert.equal(editor.draft.campaignLogoUrl,null);
  assert.equal(editor.content.hero.orgLogo,'org.png');
  editor.selectLogo('');
  assert.equal(editor.content.hero.showOrgLogo,false);
  editor.edit({title:'שבת שלום',contentI18n:{en:{values:{title:'Shabbat Together'}}}});
  assert.equal(editor.suggestions[1][1],'shabbat-together');
  editor.edit({contentI18n:{en:{values:{title:'שבת שלום'}}}});
  assert.match(editor.suggestions[1][0],/תעתיק/);
  editor.setEnd('2026-12-01');
  editor.setEnd('');
  assert.equal(editor.draft.campaignLifecycle,'ongoing');
  editor.draft.title='New';
  editor.draft.targetAmount=100;
  org='other';
  await editor.save();
  assert.equal(writes,0);
  status='blocked';
  const blocked=new studio.MvpStudioComponent();
  await blocked.ngOnInit();
  assert.equal(blocked.draft,undefined);
  id='saved';
  const existing=new studio.MvpStudioComponent();
  await existing.ngOnInit();
  assert.equal(existing.draft.id,id);
  existing.load({...existing.draft,title:'test',targetAmount:30,slug:'draft-2026-event'});
  assert.ok(existing.addressSaved);
  existing.setSlug('my-address');
  assert.equal(existing.addressSaved,false);
  await existing.copyUrl();
  assert.equal(existing.copied,false);
  services.CampaignApiService.checkSlugAvailable=()=>rxjs.of(true);
  services.CampaignApiService.saveMvpDraft=()=>rxjs.throwError(()=>({status:409,error:{error:'כתובת הקמפיין כבר קיימת'}}));
  await existing.save();
  assert.equal(existing.slugState,'taken');
  assert.match(existing.message,/כתובת הקמפיין כבר בשימוש/);
  assert.equal(existing.addressSaved,false);
  existing.load(existing.draft);
  assert.ok(existing.addressSaved);
  assert.equal(writes,0);
});

test('Projection uses authoritative IDs, stock, published updates and donation settings',()=>{
  const d=fresh();
  d.offerings=[{id:'reward',title:'A',minimumAmount:70,stock:0}];
  d.updates=[{id:'public',status:'published'},{id:'private',status:'draft'}];
  d.enableSuggestedAmounts=false;d.suggestedAmounts=[120];d.allowCustomAmount=false;
  const before=structuredClone(d);
  const doc=gadiProjection(d);
  assert.equal(doc.content.rewards.items[0].businessId,'reward');
  assert.equal(doc.content.rewards.items[0].quantity,0);
  assert.equal(doc.content.rewards.items[0].stockEnabled,true);
  assert.deepEqual(doc.management.modules.updates.items.map(r=>r.id),['public']);
  assert.deepEqual(doc.content.donate.boxAmounts,[]);
  assert.equal(doc.content.donate.boxAllowOther,false);
  assert.deepEqual(d,before);
  d.offeringsEnabled=false;assert.equal(gadiProjection(d).visible.rewards,false);
});
function layoutSnapshot(build){
  const snapshots=[];
  for(const [template,kind,archive] of [['classic','donation'],['slider','donation'],['donation','donation'],['panorama','donation'],['panorama','race'],['classic','simple'],['panorama','donation',true]]){
    for(const device of ['desktop','mobile'])for(const rewards of [false,true]){
      const campaign=gadiProjection(fresh());
      delete campaign.mvp;
      campaign.template=template;
      campaign.management.campaignKind=kind;
      if(archive) campaign.content.stats.archiveMetrics=true;
      const layout=build({device,campaign,allowed:key=>key==='rewards'?rewards:true,
        design:()=>({}),order:[],tab:()=> 'story',setTab:()=>{},mobileTab:()=> 'story',setMobileTab:()=>{},
        rewardTiles:rewards,publicMobile:device==='mobile',sponsors:true,sticky:true,readOnly:!!archive});
      snapshots.push(JSON.stringify(layout,(k,v)=>k==='parent'?undefined:v instanceof Map?[...v]:v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v));
    }
  }
  return snapshots;
}

test('28 non-MVP layout trees retain the 6e15cb86 structure, order, classes and styles',()=>{
  const snapshots=layoutSnapshot(pageLayout);
  assert.equal(snapshots.length,28);
  assert.equal(require('crypto').createHash('sha256').update(JSON.stringify(snapshots)).digest('hex'),
    '0152237bb6b977da8bb5f7f46343c243f9545a9c0625404b91db1ff1151930bf');
});

test('MVP requires both the opted-in host and the matching campaign',()=>{
  const campaign=gadiProjection(fresh());
  const input={device:'desktop',campaign,allowed:key=>campaign.visible[key]!==false,
    order:[],tab:()=> 'story',setTab:()=>{},mobileTab:()=> 'story',setMobileTab:()=>{},
    rewardTiles:false,publicMobile:false,sponsors:false,sticky:false};
  assert.ok(!pageLayout(input).top.some(n=>n.id.startsWith('gadi')));
  for(const kind of ['simple','race','donation']){
    campaign.management.campaignKind=kind;
    if(kind==='donation') delete campaign.mvp;
    assert.ok(!pageLayout({...input,gadi:true}).top.some(n=>n.id.startsWith('gadi')));
  }
});

test('Existing engine builds the expected content nodes without duplicating the opening',()=>{
  for(const device of ['desktop','mobile'])for(const rewards of [false,true]){
    const draft=fresh();
    if(rewards) draft.offerings.push({id:'reward',stock:null,minimumAmount:20});
    const campaign=gadiProjection(draft);
    const layout=pageLayout({device,campaign,gadi:true,allowed:key=>campaign.visible[key]!==false,
      order:[],tab:()=> 'story',setTab:()=>{},mobileTab:()=> 'story',setMobileTab:()=>{},
      rewardTiles:rewards,publicMobile:device==='mobile',sponsors:false,sticky:false});
    const ids=layout.top.flatMap(function walk(n){return [...(n.t==='part'?[n.id]:[]),...n.children.flatMap(walk)]});
    assert.deepEqual(layout.top.slice(0,3).map(n=>n.id),['header','gadiOpening','gadiGiving']);
    assert.equal(layout.top[0].data.gadi,'true');
    assert.equal(layout.top[0].data.shareMenu,'gadi-share-options');
    assert.equal(layout.top[0].parent.find('share').data.shareMenu,layout.top[0].data.shareMenu);
    assert.deepEqual(layout.top[2].children.map(n=>n.id),['gadiFrequency','donationBox']);
    const root=layout.top[0].parent;
    assert.equal(root.find('gadiFaq').parent.id,device==='desktop'?'narrative':'body');
    assert.equal(root.find('story').data.gadi,'true');
    assert.ok(!(layout.tabs??layout.mobileTabs).some(t=>t.id==='comments'));
    for(const key of ['header','story','donationBox','gadiOpening','gadiFrequency','gadiFaq'])assert.equal(ids.filter(id=>id===key).length,1);
    assert.equal(ids.includes('hero'),false);assert.equal(ids.includes('rewards'),rewards);
  }
});
test('Disabled header, sharing and donation sections have no placeholder controls',()=>{
  for (const device of ['mobile','desktop']) {
    for (const hidden of ['header','share','donationBox']) {
      const campaign=gadiProjection(fresh());
      const layout=pageLayout({device,campaign,gadi:true,allowed:key=>key!==hidden && campaign.visible[key]!==false,
        order:[],tab:()=> 'story',setTab:()=>{},mobileTab:()=> 'story',setMobileTab:()=>{},
        rewardTiles:false,publicMobile:device==='mobile',sponsors:false,sticky:false});
      const page=layout.top[0].parent;
      assert.equal(page.find(hidden),null);
      if(hidden==='donationBox'){
        assert.equal(page.find('gadiFrequency'),null);
        assert.ok(!layout.top.some(n=>n.id==='gadiGiving'));
      } else {
        assert.equal(page.find('header')?.data.shareMenu,undefined);
        assert.equal(page.find('share')?.data.shareMenu,undefined);
      }
    }
  }
});

test('Monthly duration is never inferred from sample data',()=>{
  const d={recurringBillingMode:'fixed_installments',recurringInstallmentsCount:7};
  assert.equal(monthlyTerm(d),7);
  assert.equal(monthlyTerm({...d,recurringBillingMode:'until_cancelled'}),undefined);
  assert.equal(monthlyTerm({...d,recurringInstallmentsCount:61}),undefined);
});
test('Empty media, long content and large collections survive draft projection without changing visibility',()=>{
  const d=fresh();
  const doc=d.layout.simpleStudio;
  const longText='טקסט ארוך English '.repeat(500);
  doc.content.hero.title=longText;
  doc.content.story.blocks=[{id:'paragraph',type:'text',value:longText}];
  doc.visible.ambassadors=false;
  doc.deviceVisibility.rewards='desktop';
  doc.management.modules.ambassadors.items=Array.from({length:100},(_,i)=>({id:String(i)}));
  d.offerings=Array.from({length:100},(_,i)=>({id:String(i),minimumAmount:i+1,stock:null}));
  const projected=gadiProjection(d);
  assert.equal(projected.content.hero.title,longText);
  assert.equal(projected.content.hero.orgLogo,'');
  assert.equal(projected.content.hero.image,'');
  assert.equal(projected.content.hero.video,'');
  assert.equal(projected.content.story.blocks[0].value,longText);
  assert.equal(projected.visible.ambassadors,false);
  assert.equal(projected.management.modules.ambassadors.items.length,100);
  assert.equal(projected.deviceVisibility.rewards,'desktop');
  assert.deepEqual(projected.content.rewards.items.map(item=>item.businessId),d.offerings.map(item=>item.id));
  assert.equal(canEditGadi({...d,status:'ended'}),false);
});
test('Monthly selection reuses the session cart, respects campaign settings and keeps attribution',async()=>{
  const ts=require('typescript');
  const angular=await import('@angular/core');
  const cartPath=path.join(root,'src/app/modules/campaigns/simple-studio/vendor-v462/cart');
  function read(file,deps){
    const js=ts.transpileModule(fs.readFileSync(path.join(cartPath,file),'utf8'),{compilerOptions:{
      module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true
    }}).outputText;
    const api={};
    vm.runInThisContext('(function(exports,require){'+js+'\n})')(api,name=>deps[name]);
    return api;
  }
  const { CartStoreService }=read('cart-store.service.ts',{
    '@angular/core':{...angular,inject:()=>({})},'../core/campaign-state.service':{},
    './cart.types':read('cart.types.ts',{})
  });
  const cart=new CartStoreService();
  cart.setPageAmbassador('a','A');
  const reward={uid:'r',kind:'reward',price:52,qty:1,businessId:'item'};
  cart.entries.set([reward]);
  const draft={allowMonthlyDonation:true,allowCustomAmount:true,monthlyAmounts:[13,27],
    recurringBillingMode:'fixed_installments',recurringInstallmentsCount:7};
  const select=bundle.exports.selectMonthly;
  select({...draft,allowMonthlyDonation:false},cart,13,false);
  select({...draft,allowCustomAmount:false},cart,47,true);
  select({...draft,recurringInstallmentsCount:61},cart,13,false);
  select(draft,cart,99,false);
  assert.deepEqual(cart.entries(),[reward]);
  select(draft,cart,13,false);
  const id=cart.selectedLine().uid;
  assert.equal(cart.selectedLine().ambassadorId,'a');
  assert.equal(cart.selectedLine().months,7);
  assert.equal(cart.selectedLine().price,13);
  select({...draft,recurringBillingMode:'until_cancelled'},cart,27,false);
  assert.equal(cart.selectedLine().uid,id);
  assert.equal(cart.selectedLine().months,undefined);
  assert.equal(cart.entries().length,2);
  select(draft,cart,NaN,true);
  assert.deepEqual(cart.entries(),[reward]);
});
test('Rich story updates preserve IDs, media order, extensions and untouched block types',()=>{
  const original=[
    {id:'intro',type:'text',value:'before',style:{mobile:{color:'#102030'}}},
    {id:'photo',type:'image',value:'photo'}, {id:'movie',type:'video',value:'video'},
    {id:'group',type:'sections',sections:[{id:'child'}]},
  ];
  const content='<h2>כותרת</h2><p><strong>טקסט</strong> English</p>';
  const changed=bundle.exports.storyBlocksAfterEdit(original,original[0],content);
  assert.deepEqual(changed,[{...original[0],value:content},...original.slice(1)]);
  assert.equal(original[0].value,'before');
  const withoutPhoto=bundle.exports.storyBlocksAfterEdit(changed,changed[1],null);
  assert.deepEqual(withoutPhoto.map(x=>x.id),['intro','movie','group']);
  assert.equal(withoutPhoto[2],original[3]);
  assert.deepEqual(bundle.exports.storyBlocksAfterEdit(changed,original[0],'stale'),changed);
});
test('Meter caps fill only',()=>{
  for(const [amount,goal,percent,fill] of [[0,0,0,0],[25,100,25,25],[100,100,100,100],[120,100,120,100]]){
    assert.deepEqual(fundraisingProgress(amount,goal),{percent,fill});
  }
});

function transactionFixture(overrides={},authorized=true,writeError){
  const current={entity_id:'org',status:'draft',updated_at:'2026-01-01T00:00:00Z',layout:fresh().layout,...overrides};
  const writes=[];
  const transaction={release(){},async query(sql,params){
    if(sql.includes('FOR UPDATE'))return {rows:[current]};
    if(/UPDATE\s+campaigns/.test(sql)){
      if(writeError)throw writeError;
      writes.push(params);
      return {rows:[current]};
    }
    return {rows:[]};
  }};
  const stubs={
    '../../db/db':{query:async()=>({rows:[current]}),connect:async()=>transaction},
    '../../middleware/entity-permission.middleware':{isEntityMember:async()=>authorized},
    './donation-policy':require('../hamonym-backend/src/modules/campaigns/donation-policy'),
    './display-manager':{save:async()=>{}},'./studio-rich-text':{sanitizeStoryLayout:v=>v},
    './content-i18n':{hasOptionUidColumn:async()=>false},'../dashboard/dashboard.service':{invalidateDashboard(){}}
  };
  const service={};
  const source=fs.readFileSync(path.join(root,'hamonym-backend/src/modules/campaigns/campaigns.service.js'),'utf8');
  vm.runInThisContext('(function(exports,require){'+source+'\n})')(service,name=>name.startsWith('node:')?require(name):stubs[name]??{});
  const save=(extra={})=>service.updateCampaign({userId:'owner',campaignId:'draft',data:{
    mvp_base:'2026-01-01T00:00:00Z',mvp_changes:{layout:{simpleStudio:fresh().layout.simpleStudio},...extra}
  }});
  return {save,writes,service};
}
function campaignClient(http){
  const ts=require('typescript');
  const rx=require('rxjs');
  const source=fs.readFileSync(path.join(root,'src/app/modules/campaigns/services/campaign-api.service.ts'),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
    target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
  const imports={
    '@angular/core':{...ng,inject:token=>token==='http'?http:{markSaved(){}}},
    '@angular/common/http':{HttpClient:'http'},'../../../../environments/environment':{environment:{apiUrl:''}},
    '../utils/content-i18n':bundle.exports, '../builder/styles/campaign-styles':bundle.exports,
    '../shared/mobile-donation':bundle.exports,rxjs:rx
  };
  const client={};
  vm.runInThisContext('(function(exports,require,localStorage){'+js+'\n})')(client,name=>imports[name]||{},{getItem:()=>''});
  return new client.CampaignApiService();
}

test('Create and reopen retain design, content and version through API serializers',async()=>{
  const {of,firstValueFrom}=require('rxjs');
  let row;
  const api=campaignClient({
    post(url,body){
      assert.equal(body.entity_id,'org');
      assert.equal(body.status,'draft');
      row=JSON.parse(JSON.stringify({...body,id:'fixture',updated_at:'2026-01-01T00:00:00Z'}));
      return of(row);
    },
    get(url){assert.ok(url.endsWith('/fixture'));return of(structuredClone(row));}
  });
  const draft=withDesign({...fresh(),title:'בדיקה'},design({mobile:'left',logoStyle:'clear',logoRadius:15,logoSize:81,faq:[{id:'q',question:'שאלה',answer:'תשובה'}]}));
  const saved=await firstValueFrom(api.create('org',draft));
  const {campaign}=await firstValueFrom(api.getForStudio(saved.id));
  assert.equal(campaign.updatedAt,row.updated_at);
  assert.equal(campaign.title,draft.title);
  assert.deepEqual(campaign.layout.simpleStudio,JSON.parse(JSON.stringify(draft.layout.simpleStudio)));
  assert.ok(canEditGadi(campaign));
  assert.deepEqual(gadiDesign(campaign),gadiDesign(draft));
});
test('Closed, hidden and draft campaigns keep the existing availability rules',()=>{
  const {donationEnded,mobileDonationAvailable}=bundle.exports;
  assert.ok(donationEnded({status:'ended'}));
  assert.ok(donationEnded({status:'published',endDateTime:'2020-01-01T00:00:00Z'}));
  assert.equal(mobileDonationAvailable(fresh()),false);
  assert.equal(mobileDonationAvailable({status:'published',isHidden:true}),false);
  assert.ok(mobileDonationAvailable({status:'published'}));
});
test('Client and server agree on a draft-only PATCH and preserve unknown metadata',async()=>{
  let request;
  const api=campaignClient({patch:(url,body)=>{request={url,body};return require('rxjs').EMPTY;}});
  const base={...fresh(),updatedAt:'2026-01-01T00:00:00Z',id:'draft',title:'before'};
  const draft={...base,title:'after',currentAmount:100,offerings:[{id:'a'}]};
  draft.layout.simpleStudio.mvp.futureOption=true;
  assert.throws(()=>api.saveMvpDraft({...draft,id:'other'},base));
  api.saveMvpDraft(draft,base);
  assert.equal(request.url,'/api/campaigns/draft');
  assert.deepEqual(Object.keys(request.body.mvp_changes).sort(),['layout','title']);
  const {service,writes}=transactionFixture();
  await service.updateCampaign({userId:'owner',campaignId:'draft',data:request.body});
  assert.equal(writes.length,1);
  assert.equal(JSON.parse(writes[0][0]).simpleStudio.mvp.futureOption,true);
  assert.equal(writes[0][1],'after');
});
test('Live MVP PATCH preserves status, checks ownership, version, lock and saved template',async()=>{
  let data;
  const client=campaignClient({patch:(_,body)=>{data=body;return require('rxjs').EMPTY;}});
  for (const status of ['published','paused','ended']) {
    const base={...fresh(),id:'live',status,publishedAt:'2025-12-31',updatedAt:'2026-01-01T00:00:00Z'};
    assert.ok(canEditGadi(base));
    client.saveMvpDraft({...base,title:'edited'},base);
    assert.equal(data.mvp_expected_status,status);
    assert.deepEqual(Object.keys(data.mvp_changes).sort(),['layout','title']);
    const row={status,published_at:base.publishedAt};
    const update=f=>f.service.updateCampaign({userId:'owner',campaignId:'live',data});
    const success=transactionFixture(row);
    await update(success);
    assert.equal(success.writes.length,1);
    for(const patch of [{is_locked:true},{updated_at:'2026-02-01'},{status:'draft'},{published_at:null},{layout:{}}]){
      const f=transactionFixture({...row,...patch});
      await assert.rejects(update(f));
      assert.equal(f.writes.length,0);
    }
    await assert.rejects(update(transactionFixture(row,false)),/Unauthorized/);
  }
});
test('Locked read rejects stale drafts, published campaigns, non-MVP records and non-owners',async()=>{
  for(const patch of [{updated_at:'2026-02-01'}, {status:'published'}, {layout:{}}, {is_locked:true}, {published_at:'earlier'}]){
    const f=transactionFixture(patch);
    await assert.rejects(f.save());assert.equal(f.writes.length,0);
  }
  const f=transactionFixture({},false);
  await assert.rejects(f.save(),/Unauthorized/);assert.equal(f.writes.length,0);
});
test('MVP patch cannot publish or change stock, and preserves unrelated layout keys',async()=>{
  const f=transactionFixture();
  await assert.rejects(f.save({status:'published'}),/Invalid MVP/);
  await assert.rejects(f.save({rewards:[]}),/Invalid MVP/);
  await f.save();
  assert.equal(f.writes.length,1);
  assert.equal(JSON.parse(f.writes[0][0]).foreign,'preserve');
});
test('A save conflict returns 409 and never retries',async()=>{
  const f=transactionFixture({updated_at:'2026-01-01T00:00:00.050Z'});
  await assert.rejects(f.save(),{status:409});
  assert.equal(f.writes.length,0);
});

test('MVP-STUDIO-03: address suggestions are valid Hebrew and English slugs, generated drafts are not chosen',()=>{
  const {hebrewSlug,englishSlug,generatedSlug,validCampaignSlug}=bundle.exports;
  assert.equal(hebrewSlug('  חג שמח, לכולם! '),'חג-שמח-לכולם');
  assert.equal(hebrewSlug('בְּרֵאשִׁית 2026'),'בראשית-2026');
  assert.equal(englishSlug('שבת שלום'),'shabbat-shalom');
  assert.equal(englishSlug('Café Ünity 2026'),'cafe-unity-2026');
  assert.equal(englishSlug('!!!'),'');
  for(const slug of [hebrewSlug('קמפיין לדוגמה'),englishSlug('קמפיין לדוגמה')]) assert.ok(validCampaignSlug(slug),slug);
  assert.ok(hebrewSlug('א'.repeat(90)).length<=70);
  assert.ok(generatedSlug('draft-1735000000000-ab12c'));
  for(const chosen of ['draft-plan','draft-2026','draft-1735000000000-123456','draft-1-abcde','draft-1735000000000-ab12C'])
    assert.equal(generatedSlug(chosen),false);
  assert.equal(generatedSlug(undefined),false);
});
test('MVP-STUDIO-03: new MVP drafts are ongoing, and saves send only changed foundation fields',()=>{
  assert.equal(fresh().campaignLifecycle,'ongoing');
  assert.equal(fresh().endDate,'');
  let body;
  const api=campaignClient({patch:(_,b)=>{body=b;return require('rxjs').EMPTY;}});
  const base={...fresh(),id:'draft',updatedAt:'2026-01-01T00:00:00Z',slug:'draft-1-abcde',category:'',startDate:'2026-01-01'};
  api.saveMvpDraft({...base},base);
  assert.deepEqual(Object.keys(body.mvp_changes),['layout']);
  api.saveMvpDraft({...base,slug:'חג-שמח',category:'health',startDate:'2026-02-01',endDate:'2026-03-01',campaignLifecycle:'one-time'},base);
  assert.deepEqual(body.mvp_changes.slug,'חג-שמח');
  assert.equal(body.mvp_changes.category,'health');
  assert.equal(body.mvp_changes.start_date,'2026-02-01');
  assert.equal(body.mvp_changes.campaign_lifecycle,'one-time');
  api.saveMvpDraft({...base,category:''},{...base,category:'health'});
  assert.equal(body.mvp_changes.category,null);
});
test('MVP-STUDIO-03: server accepts the chosen address and lifecycle, keeps published addresses and refuses stock',async()=>{
  const f=transactionFixture();
  await f.save({slug:'חג-שמח',start_date:'2026-02-01',campaign_lifecycle:'ongoing'});
  assert.equal(f.writes.length,1);
  assert.ok(f.writes[0].includes('חג-שמח'));
  assert.ok(f.writes[0].includes('ongoing'));
  await assert.rejects(transactionFixture().save({slug:'bad slug!'}),/Invalid campaign slug/);
  await assert.rejects(transactionFixture().save({rewards:[]}),/Invalid MVP/);
});
test('MVP-STUDIO-03: a generated draft address blocks only MVP publication',async()=>{
  const f=transactionFixture();
  const row={id:'c',entity_id:'org',is_locked:false,title:'קמפיין',slug:'draft-1735000000000-ab12c',cover_image_url:'https://x/y.jpg',
    hero_type:'image',target_amount:1000,campaign_lifecycle:'ongoing',layout:fresh().layout,entity_status:'active'};
  const client=r=>({query:async()=>({rows:[r]})});
  await assert.rejects(f.service.lockForPublication(client(row),'c',null),/address must be chosen/);
  await f.service.lockForPublication(client({...row,slug:'חג-שמח'}),'c',null);
  await f.service.lockForPublication(client({...row,layout:{}}),'c',null);
  await f.service.lockForPublication(client({...row,slug:'draft-2026-event'}),'c',null);
});

test('MVP-STUDIO-03-R1: derived exposure never overwrites the saved donor preference',()=>{
  const d=fresh(), c=d.layout.simpleStudio.content;
  Object.assign(c.stats,{showProgress:true,showRaised:false,showGoal:true});
  c.donors.showAmounts=true;
  const before=structuredClone(c);
  const view=gadiProjection(d).content;
  assert.equal(view.stats.showProgress,false);
  assert.equal(view.donors.showAmounts,false);
  assert.deepEqual(c,before);
  Object.assign(c.stats,{showRaised:true,showGoal:false});
  assert.equal(gadiProjection(d).content.stats.showProgress,false);
  assert.equal(gadiProjection(d).content.donors.showAmounts,true);
  c.donors.showAmounts=false;
  c.stats.showGoal=true;
  assert.equal(gadiProjection(d).content.donors.showAmounts,false);
  assert.equal(gadiProjection(d).content.stats.showProgress,true);
});
test('MVP-STUDIO-03-R1: only a slug index conflict is a slug 409', async()=>{
  const error={code:'23505',constraint:'campaigns_slug_unique_active'};
  await assert.rejects(transactionFixture({},true,error).save({slug:'new-address'}),
    e=>e.status===409 && e.message==='Campaign slug already exists');
  await assert.rejects(transactionFixture({},true,{...error,constraint:'other_key'}).save(),e=>e.code==='23505');
});
test('MVP-STUDIO-03-R1: partial dates, lifecycle changes, clearing and untouched legacy dates',async()=>{
  const row={start_date:'2026-01-10',end_date:'2026-01-20',campaign_lifecycle:'one-time'};
  await assert.rejects(transactionFixture(row).save({start_date:'2026-01-21'}),/date order/);
  await assert.rejects(transactionFixture(row).save({end_date:'2026-01-09'}),/date order/);
  await assert.rejects(transactionFixture(row).save({end_date:'2026-02-30'}),/Invalid campaign end date/);
  await transactionFixture(row).save({end_date:'2026-01-10'});
  const old={...row,start_date:'2026-01-22'};
  await transactionFixture(old).save({title:'Unrelated edit'});
  await assert.rejects(transactionFixture(old).save({campaign_lifecycle:'ongoing'}),/date order/);
  const cleared=transactionFixture(row);
  await cleared.save({end_date:null});
  assert.ok(cleared.writes[0].includes('ongoing'));
  assert.ok(cleared.writes[0].includes(null));
});

test('R2: same-base addresses decode exactly once and reject reserved or malformed paths',()=>{
  const {enteredSlug,availableSlugFormat}=bundle.exports,origin='https://example.test/';
  for(const value of ['בית-חם','home-123']){
    assert.equal(enteredSlug(origin+'campaigns/'+encodeURIComponent(value),origin),value);
    assert.equal(enteredSlug(value,origin),value);
  }
  for (const value of ['https://other.test/campaigns/foo','foo/bar','foo?test','foo#bar','abc%2Fdef','abc%252Fdef','%D7%9','create','discover']) {
    assert.equal(availableSlugFormat(enteredSlug(value,origin)),false,value);
  }
});
test('R2: explicit single cover edits preserve old slides and empty lists survive saving',async()=>{
  const draft=fresh(), hero=draft.layout.simpleStudio.content.hero;
  hero.slides=['historical.webp','second.webp'];
  assert.equal(bundle.exports.heroImage(draft),'historical.webp');
  hero.image='main.webp';
  assert.equal(bundle.exports.heroImage(draft),'main.webp');
  hero.imageRemoved=true;
  assert.equal(bundle.exports.heroImage(draft),'');
  assert.deepEqual(hero.slides,['historical.webp','second.webp']);
  const f=transactionFixture();
  await f.save({suggested_amounts:[],monthly_amounts:[18,36],allow_custom_amount:true});
  assert.ok(f.writes[0].some(v=>Array.isArray(v)&&v.length===0));
  for (const patch of [{suggested_amounts:[1,1]}, {monthly_amounts:[0]}, {suggested_amounts:[null]}, {target_amount:3.555}, {slug:'create'}]) {
    await assert.rejects(f.save(patch),/Invalid campaign/);
  }
});

test('MVP-STUDIO-04: guided hero options stay bounded and keep earlier alignment when unset',()=>{
  assert.equal(design().heroAlign,undefined);
  const cfg=design({focus:110,shade:2,heroAlign:'center'});
  assert.deepEqual([cfg.focus,cfg.shade,cfg.heroAlign],[100,10,'center']);
  assert.equal(gadiDesign(withDesign(fresh(),cfg)).heroAlign,'center');
});
test('MVP-STUDIO-04: explicit reward editing checks stock snapshot and rejects duplicates',async()=>{
  let payload;
  const api=campaignClient({patch:(url,body)=>{payload=body;return require('rxjs').EMPTY;}});
  const base={...fresh(),id:'draft',offerings:[],offeringsEnabled:true,updatedAt:'2026-01-01T00:00:00Z'};
  const gift={id:'gift',title:'Reward',description:'',minimumAmount:150,stock:8,imageUrl:null};
  const patch=rows=>api.saveMvpDraft({...base,offerings:rows},base,true);
  const apply=f=>f.service.updateCampaign({userId:'owner',campaignId:'draft',data:payload});
  patch([gift]);
  const ok=transactionFixture({rewards:[]});
  await apply(ok);
  assert.equal(ok.writes.length,1);
  await assert.rejects(apply(transactionFixture({rewards:[gift]})),{status:409});
  patch([gift,gift]);
  await assert.rejects(apply(transactionFixture()),/Invalid campaign amounts/);
  patch([{...gift,stock:-1}]);
  await assert.rejects(apply(transactionFixture()),/Invalid campaign amounts/);
});
