// No database or provider access. Dates are instants unless the wizard sent a day.
const assert = require('node:assert/strict');
const { campaignEnd, assertDonationAllowed } = require('../src/modules/campaigns/donation-policy');

assert.equal(campaignEnd('2026-12-24'), '2026-12-24T21:59:00.000Z');
assert.equal(campaignEnd('2026-06-24'), '2026-06-24T20:59:00.000Z');
assert.equal(campaignEnd('2026-03-27'), '2026-03-27T20:59:00.000Z');
assert.equal(campaignEnd('2026-10-25'), '2026-10-25T21:59:00.000Z');
assert.throws(() => campaignEnd('2026-02-30'));
const saved = '2026-12-24T00:00:00.000Z';
assert.equal(campaignEnd('2026-12-24', saved), saved);
assert.equal(campaignEnd(saved), saved);

const campaign = { status: 'published', campaign_lifecycle: 'one-time', end_date: saved };
const end = Date.parse(saved);
for (const anonymous of [true, false]) {
  assertDonationAllowed(campaign, anonymous, end - 1);
  for (const now of [end, end + 1]) {
    assert.throws(() => assertDonationAllowed(campaign, anonymous, now), { code: 'CAMPAIGN_ENDED' });
  }
  assertDonationAllowed({ ...campaign, campaign_lifecycle: 'ongoing' }, anonymous, end);
  assertDonationAllowed({ ...campaign, end_date: null }, anonymous, end);
}
assert.throws(() => assertDonationAllowed({status:'ended', campaign_lifecycle:'ongoing'}, false), {code:'CAMPAIGN_ENDED'});
assert.throws(() => assertDonationAllowed({allow_anonymous:false}, true), {code:'ANONYMOUS_DISABLED'});
assertDonationAllowed({allow_anonymous:false}, false);
assertDonationAllowed({allow_anonymous:true}, true);
console.log('PASS campaign deadlines and anonymity policy');
