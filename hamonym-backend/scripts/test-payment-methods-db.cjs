'use strict';
// Only runs against a fresh, in-memory PostgreSQL engine, never reads DB_* or a payment provider.
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {apply}=require('./payment-method-record');
const {terminalRef,resolveMethods}=require('../src/modules/payment/payment-methods');
(async()=>{
 const db=new PGlite();
 try {
 const client={query:async(sql,params)=>{const r=await db.query(sql,params);return {...r,rowCount:r.affectedRows};}};
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE TABLE entities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),cardcom_terminal_number text,cardcom_is_production boolean DEFAULT true,
 cardcom_connection_status text DEFAULT 'success',status text DEFAULT 'active',is_hidden boolean DEFAULT false,deleted_at timestamptz);
 CREATE TABLE donations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entity_id uuid REFERENCES entities(id),status text,amount numeric(10,2),
 currency text,provider_reference text);
 INSERT INTO entities(cardcom_terminal_number) VALUES('100'),('200');
 INSERT INTO donations(entity_id,status,provider_reference) SELECT id,'paid','past' FROM entities LIMIT 1;`);
 await db.exec(fs.readFileSync(__dirname+'/../migrations/096_payment_methods.sql','utf8'));
 const historical=(await db.query('SELECT * FROM donations')).rows[0];
 assert.equal(historical.provider_reference,'past');
 assert.equal(historical.verified_payment_method,null);
 assert.equal(historical.allowed_payment_methods,null);
 const [a,b]=(await db.query('SELECT id FROM entities ORDER BY cardcom_terminal_number')).rows;
 const profile={action:'enable',entityId:a.id,terminalNumber:'100',method:'paypal',currencies:['ILS'],validUntil:'2080-01-01',evidenceRef:'verified-record',terminalVerified:true,managerApproved:true,recurringCardOnlyConfirmed:true};
 await assert.rejects(apply(client,profile));
 Object.assign(profile,{paypalRecipientVerified:true,paypalReconciliationVerified:true,paypalRefundVerified:true});
 await assert.rejects(apply(client,{...profile,entityId:b.id}));
 await assert.rejects(apply(client,{...profile,method:'bit',currencies:['USD']}));
 await apply(client,profile);
 const row=(await db.query('SELECT * FROM entity_payment_methods')).rows[0];
 assert.equal(row.terminal_ref,terminalRef('100','live'));
 assert.equal(row.enabled_by_manager,true);
 const state={mode:'live',active:true,card:true,terminal:'100'};
 const ctx={currency:'ILS',minor:1000,attemptRef:row.terminal_ref};
 async function available(entity,context=ctx,config=state) {
   return (await resolveMethods(client,entity,context,config)).filter(x=>x.status==='available').map(x=>x.method);
 }
 assert.deepEqual(await available(a.id),['card','paypal']);
 assert.deepEqual(await available(b.id),['card']);
 for(const extra of [{mixed:true},{recurring:true},{currency:'USD'},{attemptRef:terminalRef('200','live')}])
   assert.deepEqual(await available(a.id,{...ctx,...extra}),['card']);
 for(const extra of [{mode:'test'},{terminal:null},{terminal:'200'}])
   assert.deepEqual(await available(a.id,ctx,{...state,...extra}),['card']);
 await apply(client,{...profile,action:'disable'});
 assert.equal((await db.query('SELECT enabled_by_manager FROM entity_payment_methods')).rows[0].enabled_by_manager,false);
 assert.deepEqual(await available(a.id),['card']);
 const activation={...profile,method:'bit',action:'activateBit',bitActivationConfirmed:true};
 await assert.rejects(apply(client,{...activation,method:'paypal'}));
 await assert.rejects(apply(client,{...activation,bitActivationConfirmed:false}));
 await assert.rejects(apply(client,{...activation,entityId:b.id}));
 await apply(client,activation);
 const bit=(await resolveMethods(client,a.id,ctx,state)).find(x=>x.method==='bit');
 assert.equal(bit.verified,false);
 assert.equal(bit.status,'available');
 assert.equal(bit.rule.maxMinor,500000);
 assert.equal((await db.query("SELECT verified_at FROM entity_payment_methods WHERE method='bit'")).rows[0].verified_at,null);
 assert.deepEqual(await available(a.id,{...ctx,minor:500000}),['card','bit']);
 for(const extra of [{minor:500001},{mixed:true},{recurring:true},{currency:'USD'},{attemptRef:terminalRef('200','live')}])
   assert.deepEqual(await available(a.id,{...ctx,...extra}),['card']);
 await apply(client,{...activation,action:'disable'});
 assert.deepEqual(await available(a.id),['card']);
 const activeWallet={...profile,action:'activate',activationConfirmed:true,entityId:b.id,terminalNumber:'200'};
 const otherState={...state,terminal:'200'};
 const otherContext={...ctx,attemptRef:terminalRef('200','live')};
 await assert.rejects(apply(client,{...activeWallet,paypalRecipientVerified:false}));
 await assert.rejects(apply(client,{...activeWallet,method:'apple_pay',activationConfirmed:false}));
 for (const method of ['bit','apple_pay','google_pay','paypal']) {
   await apply(client,{...activeWallet,method});
   const item=(await resolveMethods(client,b.id,otherContext,otherState)).find(x=>x.method===method);
   assert.equal(item.verified,false);
   assert.equal(item.rule.activated,true);
   assert.equal(item.status,'available');
   assert.deepEqual(item.rule.currencies,['ILS']);
 }
 assert.deepEqual(await available(b.id,otherContext,otherState),['card','apple_pay','google_pay','bit','paypal']);
 assert.deepEqual(await available(a.id),['card']);
 for (const change of [{mixed:true},{recurring:true},{currency:'USD'}])
   assert.deepEqual(await available(b.id,{...otherContext,...change},otherState),['card']);
 assert.deepEqual(await available(b.id,{...otherContext,minor:500001},otherState),['card','apple_pay','google_pay','paypal']);
 for (const method of ['paypal','apple_pay','google_pay','bit']) await apply(client,{...profile,method});
 assert.deepEqual(await available(a.id),['card','apple_pay','google_pay','bit','paypal']);
 assert.deepEqual(await available(a.id,{...ctx,recurring:true}),['card']);
 await db.exec("CREATE TABLE recurring_instructions(id int primary key,status text,total_installments int,updated_at timestamptz,cardcom_recurring_id text); INSERT INTO recurring_instructions(id,status) VALUES(1,'pending_payment');");
 const claim=fs.readFileSync(__dirname+'/../src/modules/donations/recurring.service.js','utf8')
   .match(/UPDATE recurring_instructions SET status='pending_creation'[^`]+RETURNING id/)[0];
 assert.equal((await client.query(claim,[10,1])).rowCount,1);
 assert.equal((await client.query(claim,[10,1])).rowCount,0);
 // Run the actual paid-transition statement and prove replay cannot reach totals/receipt twice.
 await db.exec(`ALTER TABLE donations ADD COLUMN completed_at timestamptz, ADD COLUMN updated_at timestamptz,
   ADD COLUMN provider_amount numeric, ADD COLUMN provider_coin_id int, ADD COLUMN fx_status text,
   ADD COLUMN fx_rate numeric, ADD COLUMN fx_rate_source text, ADD COLUMN fx_rate_date date,
   ADD COLUMN amount_ils numeric, ADD COLUMN campaign_id uuid;`);
 const transition=fs.readFileSync(__dirname+'/../src/modules/donations/donations.service.js','utf8')
   .match(/UPDATE donations\s+SET status='paid', provider_reference=[^\x60]+RETURNING amount, amount_ils, currency, fx_status, campaign_id, entity_id/)[0];
 // Exercise production SQL for both checkout ownership cases and the read-only return path.
 await db.exec(`CREATE TABLE campaigns(id uuid PRIMARY KEY,slug text);
   CREATE TABLE campaign_ambassadors(id uuid PRIMARY KEY,campaign_id uuid,slug text,status text,deleted_at timestamptz);
   CREATE TABLE legal_terms_acceptances(version text,donation_id uuid);
   ALTER TABLE donations ADD COLUMN ambassador_id uuid, ADD COLUMN is_anonymous boolean,
     ADD COLUMN donor_name text, ADD COLUMN donor_email text, ADD COLUMN donor_phone text,
     ADD COLUMN donor_id_number text, ADD COLUMN donor_address text, ADD COLUMN postal_code text,
     ADD COLUMN rewards jsonb, ADD COLUMN utm_params jsonb, ADD COLUMN ip_address text, ADD COLUMN user_agent text,
     ADD COLUMN recurring_instruction_id uuid, ADD COLUMN note text, ADD COLUMN donor_user_id int, ADD COLUMN checkout_user_id int;`);
 await db.query("INSERT INTO campaigns VALUES ($1,'campaign')",[a.id]);
 await db.query("INSERT INTO campaign_ambassadors VALUES ($1,$2,'person','active',null)",[b.id,a.id]);
 const source=fs.readFileSync(__dirname+'/../src/modules/donations/donations.service.js','utf8');
 const pendingInsert=source.slice(source.indexOf('// 2. Save pending donation')).match(/INSERT INTO donations \([^$]+VALUES \([^)]*\)\s+RETURNING id/)[0];
 const termsInsert=source.match(/INSERT INTO legal_terms_acceptances \(version, donation_id\)\s+SELECT \$23, id FROM new_donation RETURNING donation_id AS id/)[0];
 const returnQuery=source.match(/SELECT d.id, d.status, d.amount, d.currency, c.slug, a.slug AS ambassador_slug[^\x60]+/)[0];
 for (const guest of [false,true]) {
   const query=guest ? 'WITH new_donation AS ('+pendingInsert+') '+termsInsert : pendingInsert;
   const values=[a.id,a.id,10,'name',null,null,null,null,null,true,'[{"id":"reward"}]',
     null,null,null,null,b.id,null,'ILS',guest?null:7,row.terminal_ref,'ChargeOnly',['card','bit']];
   if (guest) values.push('accepted');
   const created=(await db.query(query,values)).rows[0];
   const saved=(await db.query('SELECT * FROM donations WHERE id=$1',[created.id])).rows[0];
   assert.equal(saved.status,'pending');
   assert.equal(saved.is_anonymous,true);
   assert.equal(saved.checkout_user_id,guest?null:7);
   assert.equal(saved.donor_user_id,saved.checkout_user_id);
   assert.deepEqual(saved.allowed_payment_methods,['card','bit']);
   assert.equal(saved.rewards[0].id,'reward');
   assert.equal((await db.query(returnQuery,[created.id])).rows[0].ambassador_slug,'person');
   await db.query("UPDATE campaign_ambassadors SET status='inactive' WHERE id=$1",[b.id]);
   assert.equal((await db.query(returnQuery,[created.id])).rows[0].ambassador_slug,null);
   await db.query("UPDATE campaign_ambassadors SET status='active' WHERE id=$1",[b.id]);
 }
 assert.equal((await db.query('SELECT count(*) AS n FROM legal_terms_acceptances')).rows[0].n,1);
 const pending=(await db.query("INSERT INTO donations(status,entity_id,payment_terminal_ref) VALUES('pending',$1,$2) RETURNING id",[a.id,row.terminal_ref])).rows[0];
 const args=['999',pending.id,10,1,'resolved',1,'ILS','2026-12-01',true,'bit','cardcom'];
 assert.equal((await client.query(transition,args)).rowCount,1);
 assert.equal((await client.query(transition,args)).rowCount,0);
 const insert=`INSERT INTO donations(entity_id,amount,currency,status,payment_terminal_ref,provider_reference,verified_payment_method,settlement_channel,expected_operation,allowed_payment_methods)
 VALUES($1,10,'ILS','paid',$2,'123','paypal','paypal','ChargeOnly',ARRAY['card','paypal']) RETURNING id`;
 const id=(await db.query(insert,[a.id,row.terminal_ref])).rows[0].id;
 await assert.rejects(db.query(insert,[a.id,row.terminal_ref]),e=>e.code==='23505');
 await db.query(insert,[b.id,terminalRef('200','live')]);
 const capture={donationId:id,entityId:a.id,action:'capture',providerReference:'123',externalReference:'P1',channel:'paypal',
  currency:'ILS',grossMinor:1000,feeMinor:20,netMinor:980,evidenceRef:'document',statementVerified:true};
 for (const bad of [{channel:'cardcom'},{currency:'USD'},{feeMinor:1},{entityId:b.id},{providerReference:'other'},{statementVerified:false},{action:'refund'}])
  await assert.rejects(apply(client,{...capture,...bad}));
 await apply(client,capture);
 await assert.rejects(apply(client,capture));
 const refund={...capture,action:'refund',externalReference:'R1',grossMinor:600,feeMinor:0,netMinor:600};
 await apply(client,refund);
 await assert.rejects(apply(client,{...refund,externalReference:'R2'}));
 await apply(client,{...refund,externalReference:'R3',grossMinor:400,netMinor:400});
 assert.equal((await db.query('SELECT count(*) AS n FROM donation_settlement_evidence')).rows[0].n,3);
 assert.equal((await db.query('SELECT status FROM donations WHERE id=$1',[id])).rows[0].status,'paid');
 await db.exec('SET ROLE anon');
 await assert.rejects(db.query('SELECT * FROM donation_settlement_evidence'),e=>e.code==='42501');
 await assert.rejects(db.query('SELECT * FROM entity_payment_methods'),e=>e.code==='42501');
 console.log('096: historical data, private grants, terminal separation, transaction uniqueness, PayPal evidence and refund limits PASS');
 } finally {await db.close();}
})().catch(err=>{console.error(err.message,err.code,err.stack?.slice(0,400));process.exitCode=1;});
