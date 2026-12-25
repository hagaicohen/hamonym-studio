'use strict';
// Policy and isolated SQL invariants. No external requests, tokens or charges.
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {timeoutMinutes,expired,incomplete,lookup,release}=require('../src/modules/payment/checkout-retry');
const row={id:'a',low_profile_id:'p',payment_terminal_ref:'t',expected_operation:'ChargeOnly',status:'pending',
  created_at:'2026-10-01T00:00:00Z',age_seconds:1445*60};
const config=JSON.stringify({t:{minutes:15,since:'2026-09-30',through:'2026-10-02'}});
assert.equal(timeoutMinutes(row,config),15);
for (const extra of [{donor_language:'en'},{payment_terminal_ref:'other'},{created_at:'2026-10-03'}])
  assert.equal(timeoutMinutes({...row,...extra},config),1440);
assert.equal(timeoutMinutes(row,''),1440);
assert.ok(expired(row,1440));
for (const extra of [{age_seconds:1445*60-1},{provider_reference:'tx'},{status:'paid'},{low_profile_id:null},{held:true},{settled:true},{completed_at:'date'},{recurring_instruction_id:'r'}])
  assert.ok(!expired({...row,...extra},1440));
const result={ResponseCode:5119,Operation:'ChargeOnly',LowProfileId:'p',ReturnValue:'a',TerminalNumber:100};
assert.ok(incomplete(row,result,100));
for (const extra of [{ResponseCode:0},{ResponseCode:1},{TerminalNumber:200},{LowProfileId:'other'},{Operation:'ChargeAndCreateToken'},
  {ReturnValue:'other'},{TranzactionId:10},{TranzactionInfo:{}},{PendingReason:'approval'},{TokenInfo:{}},{DocumentInfo:{}},
  {SuspendedInfo:{}},{ExternalPaymentVector:'bit'}]) assert.ok(!incomplete(row,{...result,...extra},100));
(async()=>{
 const db=new PGlite();
 try {
 await db.exec(`CREATE TABLE donations(id text,campaign_id text,status text,low_profile_id text,payment_terminal_ref text,expected_operation text,donor_language text,
 created_at timestamptz,updated_at timestamptz,completed_at timestamptz,provider_reference text,recurring_instruction_id text,failure_reason text);
 CREATE TABLE receipts(donation_id text);
 CREATE TABLE donation_settlement_evidence(donation_id text);
 CREATE TABLE reconciliation_findings(subject_type text,subject_id text,resolved_at timestamptz);
 CREATE TABLE recurring_instructions(id text,status text,cardcom_recurring_id text);
 INSERT INTO donations VALUES('a','c','pending','p','t','ChargeOnly',NULL,now()-interval '2 days');
 INSERT INTO donations VALUES('b','c','paid','p','t','ChargeOnly',NULL,now()-interval '2 days');`);
 const args=['a','c','p','t'];
 const read=async()=> (await db.query(lookup,args.slice(0,2))).rows[0];
 assert.ok(expired(await read(),1440));
 assert.equal((await db.query(release,['b','c','p','t'])).rows.length,0);
 for (const stmt of ["INSERT INTO receipts VALUES('a')","INSERT INTO reconciliation_findings VALUES('donation','a',NULL)",
 "INSERT INTO donation_settlement_evidence VALUES('a')","UPDATE donations SET provider_reference='tx'","UPDATE donations SET status='paid'"]){
   await db.exec('BEGIN;'+stmt);
   assert.equal((await db.query(release,args)).rows.length,0);
   await db.exec('ROLLBACK');
 }
 assert.equal((await db.query(release,args)).rows[0].status,'failed');
 assert.equal((await db.query(release,args)).rows.length,0);
 const {reserve,collision}=require('../src/modules/payment/checkout-reservation');
 await db.exec(`ALTER TABLE donations ADD COLUMN checkout_user_id bigint, ADD COLUMN donor_email text,
 ADD COLUMN donor_phone text, ADD COLUMN amount numeric, ADD COLUMN currency text, ADD COLUMN ambassador_id text;
 UPDATE donations SET checkout_user_id=8, donor_email='A@B.test', donor_phone='012-345', amount=50,currency='ILS'
 WHERE id='a';`);
 const keys=['c','ChargeOnly',8,'a@b.test','012345',50,'ILS',null];
 const find = async (parts={}) => (await db.query(collision,Object.assign([...keys],parts))).rows.length;
 assert.equal(await find(),0);
 await db.exec("UPDATE donations SET status='pending' WHERE id='a'");
 assert.equal(await find({2:null}),1);
 assert.equal(await find({3:'changed'}),1);
 assert.equal(await find({2:null,3:'other'}),0);
 assert.equal(await find({0:'other'}),0);
 assert.equal(await find({1:'ChargeAndCreateToken'}),0);
 await db.exec("UPDATE donations SET status='paid',completed_at=now() WHERE id='a'");
 assert.equal(await find(),1);
 assert.equal(await find({7:'another-ambassador'}),0);
 const pool={connect:async()=>({query:db.query.bind(db),release(){}})};
 const input={checkoutUserId:8,campaignId:'c',donor:{email:'A@B.test',phone:'012345'},amount:50,currency:'ILS'};
 await assert.rejects(reserve(pool,input,()=>assert.fail()),e=>e.paidId==='a');
 await assert.rejects(reserve(pool,{...input,checkoutUserId:null},()=>assert.fail()),e=>e.code==='CHECKOUT_PENDING'&&!e.paidId);
 assert.equal(await reserve(pool,{...input,campaignId:'other'},async()=>77),77);
 await assert.rejects(reserve(pool,{...input,campaignId:'other'},async c=>{
   await c.query("UPDATE donations SET amount=75 WHERE id='a'");
   throw new Error('rollback');
 }),/rollback/);
 assert.equal(await find(),1);
 console.log('PASS account + guest cross-browser collision, paid race, privacy and campaign isolation');
 console.log('PASS expiry + provider matching, receipt/hold protection, concurrent settlement, idempotent release');
 } finally {await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
