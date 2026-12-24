// The wizard selects a Jerusalem calendar day. Preserve explicit instants and
// never extend a historical campaign on an unrelated full-document save.
const localTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function campaignEnd(value, previous) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (previous && localTime.format(new Date(previous)).slice(0, 10) === value) return previous;
  const wall = Date.parse(value + 'T23:59:00Z');
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 10) !== value) throw new Error('Invalid campaign end date');
  const offset = Date.parse(localTime.format(wall).replace(' ', 'T') + 'Z') - wall;
  return new Date(wall - offset).toISOString();
}

function assertDonationAllowed(campaign, anonymous, now = Date.now()) {
  const deadline = campaign.campaign_lifecycle === 'ongoing' ? null : campaign.end_date;
  if (campaign.status === 'ended' || (deadline && !(new Date(campaignEnd(deadline)).getTime() > now))) {
    throw Object.assign(new Error('הקמפיין הסתיים ולא ניתן לבצע תרומות נוספות'), { code: 'CAMPAIGN_ENDED' });
  }
  if (anonymous && campaign.allow_anonymous === false) {
    throw Object.assign(new Error('הקמפיין אינו מאפשר תרומות אנונימיות. לא נשלחה תרומה.'), { code: 'ANONYMOUS_DISABLED' });
  }
}

module.exports = { campaignEnd, assertDonationAllowed };
