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
    '../../modules/campaigns/mvp-studio/gadi-identity':{canEditGadi}
  };
  const guard={};
  vm.runInThisContext('(function(exports,require,localStorage){'+js+'\n})')(guard,name=>imports[name],{getItem:()=>true});
  const check=(keys=[],path='campaigns/:id/edit')=>firstValueFrom(guard.campaignEditorGuard({
    paramMap:{get:()=>draft.id},routeConfig:{path},queryParamMap:{keys}
  },{}));
  assert.equal(await check(),'/mvp-studio/campaign');
  assert.equal(await check(['returnStep']),true);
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
test('Validated and independent design options, no source mutation',()=>{
  const draft=fresh(), cfg=gadiDesign(draft);
  assert.equal(cfg.desktop,'justify');assert.equal(cfg.mobile,'center');
  const changed=withDesign(draft,{...cfg,desktop:'left',accent:'url(bad)',body:'injected',animate:false});
  assert.equal(changed.layout.foreign,'preserve');
  assert.deepEqual(gadiDesign(changed),{...cfg,desktop:'left',animate:false});
  assert.deepEqual(gadiDesign(draft),design());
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
    ActivatedRoute:{snapshot:{paramMap:{get:()=>id}}},
    CurrentContextService:{active:()=>({role:'entity-manager',context:{id:org}})},
    EntitiesService:{getEntityById:key=>rxjs.of({id:key,status})},
    AuthService:{currentUser:()=>({})},
    CampaignStudioStateService:{draft:{status:'draft',layout:{},suggestedAmounts:[]}},
    CampaignApiService:{create:()=>{writes++;return rxjs.EMPTY;},
      getForStudio:()=>rxjs.of({campaign:{...fresh(),id:'saved'}})}
  };
  const decorator=()=>()=>{};
  const imports={
    '@angular/core':{inject:t=>services[t],Component:decorator,ViewChild:decorator,HostListener:decorator,signal:v=>()=>v},
    rxjs,'./gadi-template':bundle.exports,'../pages/campaign-creation-entry/creation-flow':bundle.exports
  };
  const studio={};
  vm.runInThisContext('(function(exports,require){'+js+'\n})')(studio,
    name=>imports[name]??new Proxy({},{get:(_,key)=>key}));
  const editor=new studio.MvpStudioComponent();
  await editor.ngOnInit();
  assert.equal(editor.draft?.entityId,org);
  assert.ok(canEditGadi(editor.draft));
  const owner=editor.draft.managerName;
  editor.editManager({manager:'Public name',photo:'/portrait.webp'});
  assert.deepEqual(editor.managerProfile,{manager:'Public name',photo:'/portrait.webp'});
  assert.equal(editor.draft.managerName,owner);
  editor.editManager({photo:''});
  assert.equal(editor.managerProfile.photo,'');
  editor.draft.layout.simpleStudio.management.managerRevision='protected';
  editor.editManager({manager:'Public credit',photo:'/second.webp'});
  const doc=JSON.parse(JSON.stringify(editor.draft.layout.simpleStudio));
  assert.deepEqual(bundle.exports.storyManager(doc.content.campaignInfo),{manager:'Public credit',photo:'/second.webp'});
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

function transactionFixture(overrides={},authorized=true){
  const current={entity_id:'org',status:'draft',updated_at:'2026-01-01T00:00:00Z',layout:fresh().layout,...overrides};
  const writes=[];
  const transaction={release(){},async query(sql,params){
    if(sql.includes('FOR UPDATE'))return {rows:[current]};
    if(/UPDATE\s+campaigns/.test(sql)){
      writes.push(params);
      return {rows:[current]};
    }
    return {rows:[]};
  }};
  const stubs={
    '../../db/db':{query:async()=>({rows:[current]}),connect:async()=>transaction},
    '../../middleware/entity-permission.middleware':{isEntityMember:async()=>authorized},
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
