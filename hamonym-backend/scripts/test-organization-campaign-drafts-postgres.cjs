// Isolated local PostgreSQL only. Shared .env and external providers are never loaded.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),{execFileSync}=require('child_process');
const backend=process.env.HAMONYM_ORG_LIFECYCLE_BACKEND || path.resolve(__dirname,'..');
const embedded=process.argv.includes('--embedded');
let admin, pool, config, database, created=false, count=0;
if(!embedded){
const pg=require('pg');
const env=JSON.parse(execFileSync('docker',['inspect','hamonym-test-db','--format','{{json .Config.Env}}'],{encoding:'utf8'}));
const values=Object.fromEntries(env.map(v=>{const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)];}));
const port=Number(execFileSync('docker',['port','hamonym-test-db','5432'],{encoding:'utf8'}).match(/:(\d+)/)[1]);
config={host:'127.0.0.1',port,user:values.POSTGRES_USER||'postgres',password:values.POSTGRES_PASSWORD};
database=`hamonym_org_drafts_${Date.now()}`;
admin=new pg.Pool({...config,database:'postgres'});
}
function load(file,deps){const module={exports:{}};vm.runInNewContext(fs.readFileSync(path.join(backend,file),'utf8'),{module,exports:module.exports,require:id=>{if(Object.hasOwn(deps,id))return deps[id];throw new Error('Blocked dependency '+id);},console,process:{env:{}},Date,Buffer,Set,Map,Object,JSON,Number,String,Array,Error});return module.exports;}
async function check(name,fn){await fn();count++;console.log('PASS '+name);}
(async()=>{
 if(embedded){
   const prepare = require('pg/lib/utils').prepareValue;
   const serializers = Object.fromEntries([16,20,21,23,25,114,1043,1082,1114,1184,1231,1700,3802].map(oid=>[oid,v=>prepare(v)]));
   const mem=new (require('@electric-sql/pglite').PGlite)({serializers});
   await mem.waitReady;
   pool={query:async(sql,args)=>{
     if(!args && sql.includes('CREATE TABLE'))return mem.exec(sql);
     const result=await mem.query(sql,args);
     return {...result,rowCount:result.affectedRows||result.rows.length};
   },end:()=>mem.close()};
 }else{
 const pg=require('pg');
 await admin.query(`CREATE DATABASE "${database}"`);created=true;pool=new pg.Pool({...config,database});
 }
 await pool.query(`CREATE TABLE entities(id text PRIMARY KEY,status text,display_name text,legal_name text,created_at timestamptz DEFAULT now(),deleted_at timestamptz,is_hidden boolean DEFAULT false,flagged_for_review boolean DEFAULT false,association_certificate_name text,tax_document_name text,entity_type text DEFAULT 'association',cardcom_connection_status text,logo_url text,ga_measurement_id text,cardcom_terminal_number text,cardcom_api_username text,cardcom_api_password_encrypted text);
 ALTER TABLE entities ADD updated_at timestamptz, ADD requires_completion boolean, ADD flagged_for_review_reason text, ADD flagged_for_review_at timestamptz;
 CREATE TABLE platform_audit_log(id serial,super_admin_user_id int,entity_id text,campaign_id text,action text,notes text,reason_tags text[],ip_address text);
 CREATE TABLE campaign_ambassadors(campaign_id text,status text,deleted_at timestamptz);
 CREATE TABLE entity_roles(entity_id text,role text);CREATE TABLE user_entities(user_id int,entity_id text);
 INSERT INTO entities(id,status,display_name) VALUES('pending','pending_review','Same name'),('abandoned','draft','Same name');
 INSERT INTO user_entities VALUES(9,'pending'),(9,'abandoned');`);
 const source=fs.readFileSync(path.join(backend,'src/modules/campaigns/campaigns.service.js'),'utf8');
 const columns=source.match(/INSERT INTO campaigns\s*\(([\s\S]*?)\)\s*VALUES/)[1].split(',').map(c=>c.trim());
 const bools=new Set(['show_entity_name','show_logo','show_hero_title','show_hero_subtitle','enable_suggested_amounts','allow_custom_amount','allow_monthly_donation']);
 const jsons=new Set(['layout','hero_text_style','hero_cta_config','rewards','sponsors','ambassadors','updates','blocks']);
 await pool.query(`CREATE TABLE campaigns(id text PRIMARY KEY DEFAULT md5(random()::text),${columns.map(c=>{assert.match(c,/^[a-z_]+$/);return c+' '+(['suggested_amounts','monthly_amounts'].includes(c)?'numeric[]':bools.has(c)?'boolean':jsons.has(c)?'jsonb':c==='target_amount'?'numeric':'text');}).join(',')},created_at timestamptz DEFAULT now(),current_amount numeric DEFAULT 0,supporters_count int DEFAULT 0,is_featured boolean DEFAULT false,is_locked boolean DEFAULT false,is_hidden boolean DEFAULT false,deleted_at timestamptz,published_at timestamptz,publish_requested_at timestamptz,updated_at timestamptz);
 CREATE TABLE registration_options(id text,campaign_id text,key text,title text,description text,price numeric,sort_order int);`);
 const db={query:(sql,args)=>pool.query(sql,args),connect:async()=>({...db,release(){}})};
 const provider={getDonationProvider(){throw new Error('External provider must not be reached');}};
 const commercial=require('../src/modules/entities/commercial-entity');
 const access=require('../src/modules/campaigns/fundraising-access');
 const campaigns=load('src/modules/campaigns/campaigns.service.js',{
  '../../db/db':db,'../../middleware/entity-permission.middleware':load('src/middleware/entity-permission.middleware.js',{'../db/db':db,'./safe-log':{}}),
  'node:crypto':require('node:crypto'),'node:util':require('node:util'),'../payment/donation-provider':provider,
  './studio-rich-text':require('../src/modules/campaigns/studio-rich-text'),
  '../ambassadors/public-ambassador-sql':require('../src/modules/ambassadors/public-ambassador-sql'),
  './content-i18n':load('src/modules/campaigns/content-i18n.js',{'../../db/db':db}),
  './entity-categories':{isValidCategoryId:()=>true},'../ambassadors/ambassadors.service':{},'../dashboard/dashboard.service':{invalidateDashboard:()=>{}},
 });
 const donations=load('src/modules/donations/donations.service.js',{
  '../../db/db':db,'../payment/donation-provider':provider,'../email/email.service':{},'./donation-access':{},
  '../../middleware/sandbox-access':{exposurePolicy:()=>({})},'../currency/currency.config':load('src/modules/currency/currency.config.js',{}),'../currency/exchange-rate.service':{},
  '../entities/commercial-entity':commercial,'../campaigns/fundraising-access':access
 });
 const registrations=load('src/modules/registrations/registrations.service.js',{
  '../../db/db':db,'../donations/donations.service':donations,'../campaigns/fundraising-access':access
 });
 const platform=load('src/modules/platform/platform.service.js',{
  '../../db/db':db,'../campaigns/campaigns.service':campaigns,'../entities/entity-response':require('../src/modules/entities/entity-response'),
  '../entities/organization-lifecycle':require('../src/modules/entities/organization-lifecycle'),'../entities/commercial-entity':commercial,
  crypto:require('crypto'),jsonwebtoken:{},bcrypt:{},'../entities/entities.service':{},'../ambassadors/ambassadors.service':{},
  '../donations/donations.service':donations,'../email/email.service':{},'../email/admin-notification.service':{},
  '../billing-engine/provisioning.service':{},'../billing-engine/billing-setup-notification.service':{resolveEntityAdmins:async()=>[]}
 });
 const attention=load('src/modules/platform/dashboard-read.service.js',{'../../db/db':{query:async(sql,args)=>{
  if(sql.includes('AS reason'))return pool.query(sql,args);
  if(sql.includes('AS active_entities'))return{rows:[{active_entities:0,active_campaigns:0}]};
  if(sql.includes(') events'))return{rows:[]};
  throw new Error('Unexpected dashboard query');
 }},'./collection-ops/collection-ops.service':{}});
 await check('one submitted organization plus an abandoned draft produces one review task',async()=>{
  const result=await attention.getOverview({permissions:['organizations']});assert.equal(result.attention.length,1);assert.equal(result.attention[0].id,'organization:pending');assert.equal(result.kpis.attentionCount,1);
 });
 await check('soft-deleted pending organizations do not reappear in review tasks',async()=>{
  await pool.query("INSERT INTO entities(id,status,deleted_at) VALUES('deleted-pending','pending_review',now())");
  assert.equal((await attention.getOverview({permissions:['organizations']})).attention.length,1);
 });
 let campaign;
 await check('draft (incomplete registration): campaign creation is refused and nothing is written',async()=>{
  await pool.query("UPDATE entities SET status='draft' WHERE id='pending'");
  await assert.rejects(campaigns.createCampaign({userId:9,data:{entity_id:'pending',title:'Draft',slug:'test-incomplete',target_amount:100,layout:{pageFormat:'minimal'}}}),e=>e.code==='ORGANIZATION_REGISTRATION_INCOMPLETE');
  await assert.rejects(campaigns.createCampaign({userId:9,data:{entity_id:'abandoned',title:'Draft',slug:'test-abandoned'}}),/Organization registration is incomplete/);
  assert.equal((await pool.query('SELECT count(*)::int n FROM campaigns')).rows[0].n,0);
 });
 await check('a non-member still gets Unauthorized before the registration check',async()=>{
  await assert.rejects(campaigns.createCampaign({userId:99,data:{entity_id:'abandoned',slug:'test-other'}}),/Unauthorized/);
 });
 for(const status of ['pending_review','changes_requested','rejected','suspended','active']){
  await check(status+': creation policy and forced draft',async()=>{
   await pool.query('UPDATE entities SET status=$1 WHERE id=$2',[status,'pending']);
   if(!['pending_review','active'].includes(status)){
    await assert.rejects(campaigns.createCampaign({userId:9,data:{entity_id:'pending',slug:'test-denied'}}),/not approved/);
    return;
   }
   campaign=await campaigns.createCampaign({userId:9,data:{entity_id:'pending',status:'published',title:'Draft',slug:'test-'+status.replace('_','-'),target_amount:100,layout:{pageFormat:'minimal'}}});assert.equal(campaign.status,'draft');
  });
  await check(status+': owner can edit without publishing or changing organization status',async()=>{
   const result=await campaigns.updateCampaign({userId:9,campaignId:campaign.id,data:{title:'Updated draft'}});assert.equal(result.status,'draft');assert.equal((await pool.query("SELECT status FROM entities WHERE id='pending'")).rows[0].status,status);
  });
  if(status!=='active'){
   await check(status+': direct API publication and checkout are blocked',async()=>{
    await assert.rejects(campaigns.updateCampaign({userId:9,campaignId:campaign.id,data:{status:'published'}}),/not approved/);
    await assert.rejects(platform.setCampaignStatus(campaign.id,8,'published'),/not approved/);
    await assert.rejects(access.requireManualCollection(db,'pending',campaign.id),{code:'CAMPAIGN_NOT_COLLECTING'});
    const manual={campaignId:campaign.id,source:'cash',amount:1,participantName:'test'};
    await assert.rejects(donations.createManualDonation('pending',manual,9),{code:'CAMPAIGN_NOT_COLLECTING'});
    await assert.rejects(registrations.createManualRegistration('pending',manual,9),{code:'CAMPAIGN_NOT_COLLECTING'});
    await assert.rejects(registrations.importBulk('pending',campaign.id,[],'cash',9),{code:'CAMPAIGN_NOT_COLLECTING'});
    await assert.rejects(donations.createDonation({campaignId:campaign.id,amount:1}),/Entity not approved/);
    assert.equal((await pool.query('SELECT status FROM campaigns WHERE id=$1',[campaign.id])).rows[0].status,'draft');
   });
   await check(status+': public direct slug is hidden even for a previously published campaign',async()=>{
    await pool.query("UPDATE campaigns SET status='published' WHERE id=$1",[campaign.id]);
    assert.equal(await campaigns.getCampaignBySlugPublic(campaign.slug),null);
    const discovered=await campaigns.discoverCampaigns({});assert.equal(discovered.total,0);assert.equal(discovered.campaigns.length,0);
    await pool.query("UPDATE campaigns SET status='draft' WHERE id=$1",[campaign.id]);
   });
  }
 }
 await check('active organization uses existing manual publication path',async()=>{
  const result=await campaigns.updateCampaign({userId:9,campaignId:campaign.id,data:{status:'published'}});assert.equal(result.status,'published');assert.ok(result.published_at);assert.equal((await campaigns.discoverCampaigns({search:'Updated'})).total,1);
 });
 await check('cannot transfer a live campaign to an unapproved entity',async()=>{
  await assert.rejects(platform.transferCampaignOwnership(campaign.id,8,'abandoned'),/not approved/);
  await access.requireManualCollection(db,'pending',campaign.id);
 });
 await check('approval preserves historical intent and private preview without publishing',async()=>{
  await pool.query("INSERT INTO entities (id,status) VALUES ('live','active')");
  await platform.transferCampaignOwnership(campaign.id,8,'live');
  await pool.query("UPDATE entities SET status='pending_review', entity_type='company' WHERE id='pending'");
  const draft=await campaigns.createCampaign({userId:9,data:{entity_id:'pending',title:'Ready',slug:'approval-ready',target_amount:100,layout:{pageFormat:'minimal'}}});
  assert.equal((await campaigns.getCampaignBySlug({userId:9,slug:draft.slug})).id,draft.id);
  assert.equal(await campaigns.getCampaignBySlug({userId:10,slug:draft.slug}),null);
  await assert.rejects(campaigns.requestPublish({userId:9,campaignId:draft.id}),/Explicit publication/);
  await pool.query("UPDATE campaigns SET publish_requested_at=now() WHERE id=$1",[draft.id]);
  await platform.approve('pending',8);
  const row=(await pool.query('SELECT * FROM campaigns WHERE id=$1',[draft.id])).rows[0];
  assert.equal(row.status,'draft');assert.ok(row.publish_requested_at);assert.equal(row.published_at,null);
  assert.equal(await campaigns.getCampaignBySlugPublic(draft.slug),null);
  await assert.rejects(access.requireManualCollection(db,'pending',draft.id),{code:'CAMPAIGN_NOT_COLLECTING'});
  await assert.rejects(campaigns.updateCampaign({userId:9,campaignId:draft.id,data:{status:'published',title:'mixed'}}),/Explicit publication/);
  await assert.rejects(campaigns.updateCampaign({userId:10,campaignId:draft.id,data:{status:'published'}}),/Unauthorized/);
  await pool.query('UPDATE campaigns SET is_locked=true WHERE id=$1',[draft.id]);
  await assert.rejects(platform.setCampaignStatus(draft.id,8,'published'),/locked/);
  await pool.query('UPDATE campaigns SET is_locked=false WHERE id=$1',[draft.id]);
  await pool.query('UPDATE campaigns SET target_amount=0 WHERE id=$1',[draft.id]);
  await assert.rejects(platform.setCampaignStatus(draft.id,8,'published'),/goal/);
  await assert.rejects(campaigns.updateCampaign({userId:9,campaignId:draft.id,data:{status:'published'}}),/goal/);
  await campaigns.updateCampaign({userId:9,campaignId:draft.id,data:{target_amount:200,start_date:'2027-01-01',end_date:'2027-01-31'}});
  await platform.setCampaignStatus(draft.id,8,'published');
  await access.requireManualCollection(db,'pending',draft.id);
 });
 await check('unrelated organization ownership cannot be used to create or edit',async()=>{
  await assert.rejects(campaigns.createCampaign({userId:10,data:{entity_id:'pending'}}),/Unauthorized/);
  await assert.rejects(campaigns.updateCampaign({userId:10,campaignId:campaign.id,data:{title:'Intrusion'}}),/Unauthorized/);
 });
 console.log(`${count} isolated PostgreSQL organization/campaign checks PASS`);
})().catch(e=>{console.error(e.stack,e.detail);process.exitCode=1;}).finally(async()=>{if(pool)await pool.end();if(created)await admin.query(`DROP DATABASE "${database}"`);if(admin)await admin.end();});
