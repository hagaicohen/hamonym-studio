// Pure policy and response parsing tests. No provider, payment request or database.
const assert = require('node:assert/strict');
const { chooseRoute, checkoutUrl, returnPath, ruleFor, released, lowProfileOptions, redirectUrl, verifyAttempt, terminalRef, eligible, methodOf } = require('../src/modules/payment/payment-methods');
const returned = {id:'d',slug:'JERUSALEM',amount:'15.00',currency:'ILS',ambassador_slug:'a&b'};
for (const status of ['pending','paid']) {
  assert.equal(returnPath({...returned,status}),'/campaigns/JERUSALEM/success?ref=d&amount=15.00&a=a%26b');
}
assert.equal(returnPath({...returned,status:'failed'}),'/campaigns/JERUSALEM/success?ref=d&amount=15.00&a=a%26b');
assert.equal(returnPath({...returned,currency:'USD',ambassador_slug:null}),'/campaigns/JERUSALEM/success?ref=d&amount=15.00&currency=USD');
const parse = require('../src/modules/payment/cardcom/parse-lp-result');
const parsed = parse('{"TranzactionId":9223372036854775807,"Note":"12345678901234567890","Amount":10.5}');
assert.equal(parsed.TranzactionId, '9223372036854775807');
assert.equal(parsed.Note, '12345678901234567890');
assert.equal(parsed.Amount, 10.5);
const donation = {expected_operation:'ChargeOnly', payment_terminal_ref:terminalRef(123,'test')};
const check = (overrides, webhook={}, env='test') => verifyAttempt(donation,
  {...parsed, Operation:'ChargeOnly', TerminalNumber:123, ...overrides}, {terminalNumber:123}, webhook, env).reasons;
assert.deepEqual(check({}), []);
for (const bad of [{TerminalNumber:456},{Operation:'ChargeAndCreateToken'}, {Operation:undefined},
  {TranzactionId:0},{TranzactionId:9223372036854776000},{TranzactionId:'9223372036854775808'},
  {TranzactionInfo:{TranzactionId:'31'}}]) assert.ok(check(bad).length);
assert.ok(check({}, {TranzactionId:31}).length);
assert.ok(check({}, {}, 'live').length);
assert.deepEqual(verifyAttempt({}, {}, {}, {}, 'test').reasons, []);
for (const [vector,method] of Object.entries({ApplePay:'apple_pay',GooglePay:'google_pay',
  Bit:'bit',CardcomBit:'bit',PayPal:'paypal',CreditCard:'card','3DS':'unknown',Unspecified:'unknown'})) {
  assert.equal(methodOf({TranzactionInfo:{ExternalPaymentVector:vector}}).method,method);
}
assert.equal(methodOf({ExternalPaymentVector:'PayPal'}).channel,'paypal');
assert.equal(methodOf({requestedMethod:'card'}).channel,null);
const grant = {method:'bit', currencies:['ILS','USD'], enabled_by_manager:true,
  verified_at:'2026-01-01', valid_until:'2026-12-31'};
const context = {currency:'ILS', minor:500000};
const now = Date.parse('2026-06-01');
assert.ok(eligible(grant,context,now));
for (const extra of [{recurring:true},{mixed:true},{minor:500001},{minor:0},{currency:'USD'}])
  assert.ok(!eligible(grant,{...context,...extra},now));
for (const extra of [{verified_at:null},{valid_until:'2026-04-01'},{enabled_by_manager:false},{max_minor:100}])
  assert.ok(!eligible({...grant,...extra},context,now));
assert.equal(ruleFor({...grant, currencies:['USD']}, now), null);
assert.equal(ruleFor({...grant, method:'other'}, now), null);
assert.deepEqual(ruleFor({...grant, terminal_ref:'private', entity_id:'hidden'}, now),
  {method:'bit', currencies:['ILS'], maxMinor:500000, expiresAt:grant.valid_until});
for (const name of ['bit','apple_pay','google_pay']) {
  assert.equal(released(name,'live'), true);
  assert.equal(released(name,'test'), false);
  assert.equal(released(name,'disabled'), false);
}
assert.equal(released('paypal','live'), false);
assert.equal(ruleFor({...grant,method:'paypal'}, now), null);
assert.equal(released('unexpected','live'),false);
assert.equal(lowProfileOptions(true).Operation,'ChargeAndCreateToken');
assert.equal(lowProfileOptions(false).Operation,'ChargeOnly');
assert.equal(lowProfileOptions(false).AdvancedDefinition.MaxNumOfPayments,1);
assert.equal(redirectUrl('https://secure.cardcom.solutions/checkout'),'https://secure.cardcom.solutions/checkout');
for (const invalid of ['http://secure.cardcom.solutions','https://secure.cardcom.solutions.example','https://user@secure.cardcom.co.il']) assert.throws(()=>redirectUrl(invalid));
for(const [vector,name] of Object.entries({PayPal:'paypal',GooglePay:'google_pay',ApplePay:'apple_pay',Bit:'bit',CardcomBit:'bit'})) {
  const result={...parsed,TerminalNumber:123,Operation:'ChargeOnly',ExternalPaymentVector:vector};
  const permit={...donation,allowed_payment_methods:['card',name]};
  const verify=(r)=>verifyAttempt(permit,r,{terminalNumber:123},{},'test');
  assert.ok(verify({...result,ExternalPaymentVector:'Unmapped'}).reasons.includes('unverified_payment_vector'));
  assert.deepEqual(verify(result).reasons,[]);
  if (vector === 'CardcomBit') {
    const direct = verifyAttempt({...donation,allowed_payment_methods:['bit']},result,{terminalNumber:123},{},'test');
    assert.deepEqual(direct.reasons,[]);
    assert.equal(direct.method,'bit');
  }
  assert.ok(check(result).includes('method_not_permitted_for_attempt'));
  assert.ok(verify({...result,TranzactionInfo:{IsRefund:true}}).reasons.includes('not_a_charge'));
  if(['bit','google_pay'].includes(name)) assert.ok(verify({...result,TranzactionInfo:{NumberOfPayments:2}}).reasons.includes('unsupported_installments'));
}
assert.ok(check({Operation:'SuspendedDeal'}).includes('operation_mismatch'));
assert.deepEqual(check({ExternalPaymentVector:'Unspecified'}),[]);

assert.ok(verifyAttempt({...donation, expected_operation:'ChargeAndCreateToken'},
  {...parsed, Operation:'ChargeAndCreateToken', TerminalNumber:123, ExternalPaymentVector:'bit'},
  {terminalNumber:123}, {}, 'test').reasons.includes('unsupported_recurring_method'));
const {evaluateGateV1}=require('../src/modules/payment/verification-gate');
const info={Amount:'10.50',CoinId:1,ResponseCode:0};
const gate=(fields)=>evaluateGateV1({
  donationId:'d',donation:{currency:'ILS',amount:10.50,low_profile_id:'lp'},
  result:{TranzactionInfo:info,LowProfileId:'lp',ReturnValue:'d',...fields}
});
assert.ok(gate({}).pass);
for(const invalid of [{LowProfileId:'another'},{ReturnValue:'another'},
  ...[{Amount:11},{ResponseCode:1},{CoinId:2}].map(v=>({TranzactionInfo:{...info,...v}}))])
  assert.equal(gate(invalid).pass,false);
// PAYMENT-METHODS-02: pure policy and response routing, no network or transactions.
const available = ['card','bit','paypal','apple_pay','google_pay'].map(method =>
  ({method, status:'available', rule:method === 'card' ? undefined : {method}}));
// Even a stale grants response cannot re-enable a retired route.
assert.throws(() => chooseRoute('paypal',available,false,false), {code:'PAYMENT_METHOD_UNAVAILABLE'});
for (const choice of [undefined,'card','apple_pay','google_pay']) {
  const route = chooseRoute(choice,available,false,false);
  assert.deepEqual(route.allowed,['card','bit','apple_pay','google_pay']);
  const outcome = verifyAttempt({...donation,allowed_payment_methods:route.allowed},
    {...parsed,Operation:'ChargeOnly',TerminalNumber:123,ExternalPaymentVector:'PayPal'},{terminalNumber:123},{},'test');
  assert.ok(outcome.reasons.includes('method_not_permitted_for_attempt'));
}
const links = {
  Url:'https://secure.cardcom.solutions/checkout',
  UrlToBit:'https://secure.cardcom.solutions/api/LPC5/Bit?example=1',
};
for (const [method, key] of Object.entries({bit:'UrlToBit',card:'Url',apple_pay:'Url',google_pay:'Url'})) {
  const route = chooseRoute(method,available,false,false);
  assert.equal(checkoutUrl(route,links),links[key]);
  assert.equal(route.redirect,method!=='card');
  if(method==='card') continue;
  for (const [recurring,mixed] of [[true,false],[false,true],[true,true]]) {
    assert.throws(()=>chooseRoute(method,available,recurring,mixed),{code:'PAYMENT_METHOD_UNAVAILABLE'});
  }
  assert.throws(()=>chooseRoute(method,[available[0]],false,false),{code:'PAYMENT_METHOD_UNAVAILABLE'});
  assert.throws(()=>chooseRoute(method,[{method,status:'pending'}],false,false));
  if (key==='Url') {
    for (const Url of [undefined,'','https://example.invalid']) {
      assert.throws(()=>checkoutUrl(route,{...links,Url}),{code:'PAYMENT_LINK_UNAVAILABLE'});
    }
    continue;
  }
  assert.deepEqual(route.allowed,[method]);
  for(const bad of [undefined,null,'',links.Url,links.Url+'#wallet','http://secure.cardcom.solutions/','https://invalid.example/']){
    assert.throws(()=>checkoutUrl(route,{...links,[key]:bad}),{code:'PAYMENT_LINK_UNAVAILABLE'});
  }
  for(const vector of ['CreditCard',undefined,method==='bit'?'PayPal':'Bit',method]){
    const outcome=verifyAttempt({...donation,allowed_payment_methods:route.allowed},
      {...parsed,Operation:'ChargeOnly',TerminalNumber:123,ExternalPaymentVector:vector},{terminalNumber:123},{},'test');
    assert.equal(outcome.reasons.includes('method_not_permitted_for_attempt'),vector!==method);
  }
}
for(const value of [null,{},['bit'],'','foo','BIT']) assert.throws(()=>chooseRoute(value,available,false,false));
assert.equal(chooseRoute(undefined,available,false,false).redirect,true);
assert.equal(chooseRoute(undefined,available,false,true).redirect,false);
assert.deepEqual(chooseRoute('card',available,true,true).allowed,['card']);
const monthly={...donation,expected_operation:'ChargeAndCreateToken',allowed_payment_methods:['card']};
const validateMonthly=(extra)=>verifyAttempt(monthly,
  {...parsed,Operation:monthly.expected_operation,TerminalNumber:123,...extra},{terminalNumber:123},{},'test');
assert.ok(validateMonthly({}).reasons.includes('recurring_token_missing'));
assert.ok(validateMonthly({TokenInfo:{Token:'present'},ExternalPaymentVector:'Unmapped'}).reasons.includes('unverified_payment_vector'));
assert.deepEqual(validateMonthly({TokenInfo:{Token:'present'},ExternalPaymentVector:'CreditCard'}).reasons,[]);
for(const vector of ['ApplePay','GooglePay','Bit','PayPal'])
  assert.ok(validateMonthly({TokenInfo:{Token:'present'},ExternalPaymentVector:vector}).reasons.includes('unsupported_recurring_method'));
for (const [vector, method] of Object.entries({'Apple Pay':'apple_pay','Google Pay':'google_pay',PayPal:'paypal',CardcomBit:'bit','Credit Card':'card'})) {
  const result={...parsed, TerminalNumber:123, Operation:'ChargeOnly', ExternalPaymentVector:vector};
  const allow={...donation,allowed_payment_methods:[method]};
  const verify=r=>verifyAttempt(allow,r,{terminalNumber:123},{},'test');
  assert.equal(verify(result).method,method);
  assert.deepEqual(verify(result).reasons,[]);
  assert.ok(verify({...result,TranzactionInfo:{ExternalPaymentVector:method==='card'?'Bit':'CreditCard'}}).reasons.includes('conflicting_payment_vectors'));
}
for(const vector of ['NoneOrUnknown','3DS',null,['Bit']]) assert.equal(methodOf({ExternalPaymentVector:vector}).method,'unknown');
assert.match(returnPath({...returned,status:'pending'},'cancelled'),/return=cancelled/);
assert.doesNotMatch(returnPath({...returned,status:'paid'},'cancelled'),/cancelled/);
console.log('Payment method policies and exact transaction IDs PASS');
