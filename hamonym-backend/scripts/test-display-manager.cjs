// Run in its own Node process with @electric-sql/pglite available on NODE_PATH.
// No external DB, payment calls, credentials, or real campaign data.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {PGlite} = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const pg = new PGlite();
const db = {query:(sql,args)=>pg.query(sql,args?.map(v=>v==null?null:typeof v==='object'?JSON.stringify(v):typeof v==='boolean'?v:String(v))), connect:async()=>({...db,release(){}})};
function isolate(name,exports) {
  const filename=require.resolve('../src/'+name);
  require.cache[filename]={filename,loaded:true,exports};
}
isolate('db/db',db);
isolate('modules/dashboard/dashboard.service',{invalidateDashboard(){}});
isolate('modules/ambassadors/ambassadors.service',{});
const service=require('../src/modules/campaigns/campaigns.service');
const entity=randomUUID(), other=randomUUID();
function selection(name,memberId,base=null,showEmail=false,showPhone=false) {
  return {layout:{simpleStudio:{management:{managerRevision:randomUUID(),managerSource:memberId?'member':'campaign-profile'},
    content:{campaignInfo:{manager:name,role:'description',photo:''}}}},
    display_manager:{base,memberId,email:'manager@example.org',phone:'+972 50 1234567',showEmail,showPhone}};
}
async function run(){
  const insert=service.createCampaign.toString().match(/INSERT INTO campaigns \(([\s\S]*?)\)\s*VALUES/)[1];
  const types={layout:'jsonb',blocks:'jsonb',entity_id:'uuid',target_amount:'numeric',show_entity_name:'boolean',show_logo:'boolean',show_hero_title:'boolean',show_hero_subtitle:'boolean',enable_suggested_amounts:'boolean',allow_custom_amount:'boolean',allow_monthly_donation:'boolean',rewards_enabled:'boolean'};
  const fields=insert.split(',').map(x=>x.trim()).map(x=>x+' '+(types[x]||'text')).join(',');
  await pg.exec(`
    CREATE TABLE users(id bigint primary key,full_name text,is_active boolean default true,deleted_at timestamp);
    CREATE TABLE user_entities(user_id bigint,entity_id uuid);
    CREATE TABLE entities(id uuid primary key,display_name text,logo_url text,ga_measurement_id text,
      status text,deleted_at timestamp,is_hidden boolean default false);
    CREATE TABLE campaigns(id uuid primary key default gen_random_uuid(),${fields},is_locked boolean default false,
      is_hidden boolean default false,deleted_at timestamp,published_at timestamp,updated_at timestamp);
    CREATE TABLE registration_options(campaign_id uuid,id uuid,key text,title text,description text,price numeric,sort_order int);
    CREATE TABLE campaign_ambassadors(campaign_id uuid,status text,deleted_at timestamp);
    INSERT INTO users(id,full_name) VALUES(1,'Owner'),(2,'Alex'),(3,'Other'),(4,'Alex');
    INSERT INTO entities(id,status) VALUES('${entity}','active'),('${other}','active');
    INSERT INTO user_entities VALUES(1,'${entity}'),(2,'${entity}'),(3,'${other}'),(4,'${entity}');
    INSERT INTO campaigns(entity_id,status,slug,layout) VALUES('${entity}','published','legacy','{}');
  `);
  await pg.exec(fs.readFileSync(path.join(__dirname,'../migrations/095_campaign_display_manager.sql'),'utf8'));
  assert.deepEqual((await service.getCampaignBySlugPublic('legacy')).layout,{});
  const create=(slug,fields)=>service.createCampaign({userId:1,data:{entity_id:entity,slug,manager_name:'Owner',...fields}});
  await assert.rejects(create('foreign',selection('Other','3')),e=>{if(e.status!==403)throw e;return true});
  assert.equal((await pg.query("SELECT * FROM campaigns WHERE slug='foreign'")).rows.length,0);
  const initial=selection('Alex','2');
  const campaign=await create('sample',initial);
  const campaignId=campaign.id;
  const read=(userId=1)=>service.getCampaignById({userId,campaignId,includeDisplayManager:true});
  const save=(data,userId=1)=>service.updateCampaign({userId,campaignId,data});
  const pub=()=>service.getCampaignBySlugPublic('sample');
  const revision=x=>x.layout.simpleStudio.management.managerRevision;
  assert.equal(campaign.status,'draft');
  assert.equal(await pub(),null);
  assert.equal((await read()).display_manager.memberId,'2');
  assert.equal(await read(3),null);
  assert.equal((await service.getCampaignById({campaignId,userId:1})).display_manager,undefined);
  await pg.query("UPDATE campaigns SET status='published' WHERE id=$1",[campaignId]);
  assert.doesNotMatch(JSON.stringify(await pub()),/manager@example|1234567|memberId|display_manager/);
  const external=selection('Visitor',null,revision(initial),true,false);
  await assert.rejects(save(external,3),/Unauthorized/);
  await assert.rejects(save(selection('Other','3',revision(initial))),e=>{if(e.status!==403)throw e;return true});
  assert.equal(revision(await read()),revision(initial));
  await save(external);
  assert.equal((await read()).display_manager.memberId,null);
  assert.equal((await pub()).manager_name,'Visitor');
  assert.deepEqual((await pub()).manager_contact,{email:'manager@example.org'});
  assert.doesNotMatch(JSON.stringify(await pub()),/1234567/);
  assert.doesNotMatch(JSON.stringify((await read()).layout),/manager@example|1234567/);
  await assert.rejects(save({layout:initial.layout}),{status:409});
  const next=selection('Alex','4',revision(external),false,true);
  next.display_manager.email='';
  next.display_manager.phone='0509999999';
  await save(next);
  assert.deepEqual((await pub()).manager_contact,{phone:'0509999999'});
  assert.equal((await read()).display_manager.memberId,'4');
  assert.equal((await read()).display_manager.email,'');
  assert.equal((await read()).manager_name,'Owner');
  assert.equal((await pub()).manager_name,'Alex');
  const forged=selection('Wrong name','4',revision(next));
  await assert.rejects(save(forged),{status:403});
  const invalid=selection('Visitor',null,revision(next));
  invalid.display_manager.showEmail='true';
  await assert.rejects(save(invalid),{status:400});
  const bad=selection('Visitor',null,revision(next));
  bad.layout.simpleStudio.content.campaignInfo.email='private@example.org';
  await assert.rejects(save(bad),{status:400});
  assert.equal(revision(await read()),revision(next));
  await save(selection('Alex','4',revision(next)));
  assert.equal((await pub()).manager_contact,undefined);
  assert.equal((await pg.query('SELECT * FROM campaign_display_manager')).rows.length,1);
  console.log('PASS migration, legacy, create/update rollback, permissions, stable IDs, replacement, public redaction, stale saves');
}
run().catch(error=>{console.error(error.message,error.stack?.split('\n').slice(1,6));process.exitCode=1;}).finally(()=>pg.close());
