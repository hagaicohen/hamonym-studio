'use strict';
// Policy and isolated SQL invariants. No external requests, tokens or charges.
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {recordProfileTiming,profileTiming,confirmedMinutes,pendingDiagnostic,canReturn,unencumbered,incomplete,lookup}=require('../src/modules/payment/checkout-retry');
const row={id:'a',low_profile_id:'p',payment_terminal_ref:'t',expected_operation:'ChargeOnly',status:'pending',
  created_at:'2026-10-01T00:00:00Z',age_seconds:1445*60};
const config=JSON.stringify({t:{minutes:15,since:'2026-09-30',through:'2026-10-02'}});
const {revokeParams,responseCode,revokeOpenProfile}=require('../src/modules/payment/cardcom/revoke-low-profile');
const stamp = profileTiming('t','he',new Date(row.created_at),config);
assert.deepEqual(stamp,{requestedAt:'2026-10-01T00:00:00.000Z',language:'he',timeoutMinutes:15});
assert.equal(profileTiming('t','en',new Date(row.created_at),config).timeoutMinutes,null);
assert.throws(()=>{stamp.timeoutMinutes=10;});
assert.throws(()=>profileTiming('t','he',new Date('invalid'),config));
const {terminalRef} = require('../src/modules/payment/payment-methods');
const liveRef = terminalRef('182236','live');
const since = require('../src/modules/payment/cardcom/confirmed-lp-timeouts.json')[liveRef].he.since;
const before = new Date(Date.parse(since)-1);
const start = new Date(since);
const priorConfig = JSON.stringify({[liveRef]:{minutes:20,since:'2026-12-01',through:'2026-12-31'}});
assert.equal(confirmedMinutes(liveRef,'he',before,''),null);
assert.equal(confirmedMinutes(liveRef,'he',before,priorConfig),20);
assert.equal(confirmedMinutes(liveRef,'he',start,priorConfig),10);
assert.equal(profileTiming(liveRef,'he',start,'').timeoutMinutes,10);
assert.equal(confirmedMinutes(liveRef,'en',start,''),null);
assert.equal(confirmedMinutes(terminalRef('182236','test'),'he',start,''),null);
assert.equal(confirmedMinutes(terminalRef('182237','live'),'he',start,''),null);
const timed = {...row,payment_terminal_ref:liveRef,created_at:start,lp_timeout_minutes:10,age_seconds:600};
assert.equal(canReturn(timed,{...timed,age_seconds:599}),true);
assert.equal(canReturn(timed,timed),false);
assert.equal(canReturn({...timed,lp_timeout_minutes:null},timed),true);
assert.equal(canReturn({...timed,lp_timeout_minutes:20},timed),true);
assert.equal(timed.status,'pending');
console.log('PASS 182236 live Hebrew: cutover, old attempts, prior snapshots and terminal isolation');
const guid='12345678-1234-1234-1234-123456789abc';
const params=revokeParams({terminalNumber:100,apiName:'name+&',apiPassword:'ignored',lowProfileId:guid});
assert.deepEqual(Object.fromEntries(new URLSearchParams(params.toString())),{terminalnumber:'100',username:'name+&',LPDCode:guid});
assert.throws(()=>revokeParams({terminalNumber:100,apiName:'u',lowProfileId:'abc'}));
assert.equal(responseCode('ResponseCode=0&Description=ok'),0);
for(const raw of ['ResponseCode=0&responsecode=0','ResponseCode=','<html>error</html>',null]) assert.equal(responseCode(raw),null);
assert.equal(confirmedMinutes('t','he',row.created_at,config),15);
assert.equal(confirmedMinutes('t','en',row.created_at,config),null);
assert.equal(confirmedMinutes('t','en',row.created_at,JSON.stringify({t:{en:JSON.parse(config).t}})),15);
assert.equal(confirmedMinutes('other','he',row.created_at,config),null);
assert.equal(confirmedMinutes('t','he','2026-10-03',config),null);
for(const invalid of ['', '{',config.replace('15','4'),config.replace('15','1441')])
  assert.equal(confirmedMinutes('t','he',row.created_at,invalid),null);
assert.equal(canReturn(row,row),false);
assert.equal(canReturn({...row,lp_timeout_minutes:10},{...row,age_seconds:600}),false);
assert.equal(canReturn({...row,lp_timeout_minutes:10},{...row,age_seconds:599}),true);
for(const extra of [{provider_reference:'tx'},{status:'paid'},{low_profile_id:null},{held:true},{settled:true},{completed_at:'date'},{recurring_instruction_id:'r'}])
  assert.ok(!unencumbered({...row,...extra}));
for(const pendingCode of [5117,5118,5119]){
  const reason={ResponseCode:pendingCode,PendingReason:{ResponseCode:3000001,Description:'private',TranzactionId:'123456789123456789'}};
  assert.deepEqual(pendingDiagnostic(reason),{pendingCode,hasReason:true,lastFailureCode:3000001,hasAttemptReference:true});
}
assert.equal(pendingDiagnostic({ResponseCode:0}),null);
const result={ResponseCode:5119,Operation:'ChargeOnly',LowProfileId:'p',ReturnValue:'a',TerminalNumber:100};
assert.ok(incomplete(row,result,100));
for (const extra of [{ResponseCode:0},{ResponseCode:1},{TerminalNumber:200},{LowProfileId:'other'},{Operation:'ChargeAndCreateToken'},
  {ReturnValue:'other'},{TranzactionId:10},{TranzactionInfo:{}},{PendingReason:'approval'},{TokenInfo:{}},{DocumentInfo:{}},
  {SuspendedInfo:{}},{ExternalPaymentVector:'bit'}]) assert.ok(!incomplete(row,{...result,...extra},100));
(async()=>{
 await assert.rejects(revokeOpenProfile('a','c'),/revocation disabled/);
 const db=new PGlite();
 try {
 await db.exec(`CREATE TABLE donations(id text,campaign_id text,status text,low_profile_id text,payment_terminal_ref text,expected_operation text,donor_language text,
 created_at timestamptz,updated_at timestamptz,completed_at timestamptz,provider_reference text,recurring_instruction_id text,failure_reason text);
 CREATE TABLE receipts(donation_id text);
 CREATE TABLE donation_settlement_evidence(donation_id text);
 CREATE TABLE reconciliation_findings(subject_type text,subject_id text,resolved_at timestamptz,job_name text,finding_type text,details jsonb);
 CREATE TABLE recurring_instructions(id text,status text,cardcom_recurring_id text);
 INSERT INTO donations VALUES('a','c','pending','p','t','ChargeOnly',NULL,now()-interval '2 days');
 INSERT INTO donations VALUES('b','c','paid','p','t','ChargeOnly',NULL,now()-interval '2 days');`);
 const historical = (await db.query('SELECT * FROM donations ORDER BY id')).rows;
 const migration = require('node:fs').readFileSync(require('node:path').join(__dirname,
   '../migrations/097_donation_low_profile_timing.sql'),'utf8');
 await db.exec(migration);
 assert.deepEqual((await db.query('SELECT * FROM donations ORDER BY id')).rows,
   historical.map(old=>({...old,lp_requested_at:null,lp_page_language:null,lp_timeout_minutes:null})));
 // Old caller can still insert; historical rows cannot be stamped retroactively.
 await db.query("INSERT INTO donations(id,campaign_id,status,payment_terminal_ref,created_at) VALUES ('new','c','pending',$1,now()),('unknown','c','pending',$1,now())",[liveRef]);
 await assert.rejects(recordProfileTiming(db,'a','t','he'),/unavailable/);
 await recordProfileTiming(db,'new',liveRef,'he');
 await recordProfileTiming(db,'unknown',liveRef,'en');
 await assert.rejects(recordProfileTiming(db,'new',liveRef,'en'),/unavailable/);
 const {interval}=require('../src/modules/payment/checkout-followup');
 assert.ok(interval(30)<interval(700) && interval(700)<interval(4000));
 const stampRow = async id=>(await db.query(lookup,[id,'c'])).rows[0];
 const saved = await stampRow('new');
 assert.equal(saved.lp_page_language,'he');
 assert.equal(saved.lp_timeout_minutes,10);
 assert.ok(saved.lp_requested_at);
 assert.equal((await stampRow('unknown')).lp_timeout_minutes,null);
 await assert.rejects(db.query("UPDATE donations SET lp_timeout_minutes=4 WHERE id='new'"),e=>e.code==='23514');
 await assert.rejects(db.query("UPDATE donations SET lp_timeout_minutes=10 WHERE id='a'"),e=>e.code==='23514');
 await db.exec("UPDATE donations SET lp_requested_at=now()-interval '11 minutes',low_profile_id='lp',expected_operation='ChargeOnly' WHERE id='new'");
 const elapsed = await stampRow('new');
 assert.equal(canReturn(elapsed,elapsed),false);
 assert.equal(elapsed.status,'pending');
 console.log('PASS migration 097, legacy insert, preserved history, immutable write path, elapsed pending, unknown timeout');
 const args=['a','c','p','t'];
 await db.exec(`INSERT INTO reconciliation_findings VALUES ('donation','a',NULL,'payment_verification_gate','gate_v1_mismatch',
 '{"reasons":["unverified_payment_vector","method_not_permitted_for_attempt"]}')`);
 assert.equal((await stampRow('a')).no_other_hold,true);
 await db.exec("INSERT INTO reconciliation_findings VALUES ('donation','a',NULL)");
 assert.equal((await stampRow('a')).no_other_hold,false);
 await db.exec("DELETE FROM reconciliation_findings WHERE subject_id='a'");
 const read=async()=> (await db.query(lookup,args.slice(0,2))).rows[0];
 assert.equal(canReturn(await read(),await read()),false);
 assert.equal((await read()).status,'pending');
 for (const stmt of ["INSERT INTO receipts VALUES('a')","INSERT INTO reconciliation_findings VALUES('donation','a',NULL)",
 "INSERT INTO donation_settlement_evidence VALUES('a')","UPDATE donations SET provider_reference='tx'","UPDATE donations SET status='paid'"]){
   await db.exec('BEGIN;'+stmt);
   assert.equal(unencumbered(await read()),false);
   await db.exec('ROLLBACK');
 }
 assert.equal((await read()).status,'pending');
 // Separate scenario: a failure already confirmed by the settlement process.
 await db.exec("UPDATE donations SET status='failed' WHERE id='a'");
 const {reserve}=require('../src/modules/payment/checkout-reservation');
 const pool={connect:async()=>({query:db.query.bind(db),release(){}})};
 await db.exec(`ALTER TABLE donations ADD COLUMN entity_id uuid, ADD COLUMN client_submission_key uuid,
 ADD COLUMN donor_email text, ADD COLUMN amount numeric, ADD COLUMN checkout_user_id bigint;
 CREATE UNIQUE INDEX uq_donations_entity_client_submission_key ON donations(entity_id,client_submission_key)
 WHERE client_submission_key IS NOT NULL;`);
 const uuid=require('node:crypto').randomUUID;
 const entity=uuid(), key=uuid();
 const attempt=(id,k)=>reserve(pool,async c=>{
   await c.query("INSERT INTO recurring_instructions(id,status) VALUES ($1,'pending')",[id]);
   await c.query(`INSERT INTO donations(id,campaign_id,status,entity_id,client_submission_key,donor_email,amount,checkout_user_id)
    VALUES ($1,'c','pending',$2,$3,'donor@example.test',50,8)`,[id,entity,k]);
   return id;
 });
 assert.equal(await attempt('first',key),'first');
 assert.equal(await attempt('next',uuid()),'next');
 await assert.rejects(attempt('duplicate',key),e=>e.code==='CHECKOUT_REPLAY');
 await db.exec("UPDATE donations SET status='paid' WHERE id='first'");
 assert.equal(await attempt('after-paid',uuid()),'after-paid');
 await assert.rejects(attempt('duplicate',key),e=>e.code==='CHECKOUT_REPLAY');
 assert.equal((await db.query("SELECT id FROM recurring_instructions WHERE id='duplicate'")).rows.length,0);
 assert.deepEqual((await db.query("SELECT status FROM donations WHERE entity_id=$1 ORDER BY id",[entity])).rows.map(r=>r.status),['pending','paid','pending']);
 console.log('PASS independent submissions, pending + paid history, exact replay and recurring rollback');
 console.log('PASS disabled revocation, parameter encoding, pending diagnostics, expiry hold, receipt and settlement guards');
 } finally {await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
