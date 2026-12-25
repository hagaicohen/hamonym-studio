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
 console.log('PASS expiry + provider matching, receipt/hold protection, concurrent settlement, idempotent release');
 } finally {await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
