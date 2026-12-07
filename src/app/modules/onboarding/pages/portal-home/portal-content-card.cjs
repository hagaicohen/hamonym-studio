'use strict';

const contentIcons = ['megaphone','volume','bell','newspaper','message','info'];
const contentIconTones = ['dark','green','#5239ba','#246f65','#315679','#8a4461','#82420f','#374151'];
const validIcon = value => value == null || contentIcons.includes(value);
const validIconTone = value => value == null || contentIconTones.includes(value);

const cleanText = value => String(value ?? '').normalize('NFKC')
  .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'').replace(/\s+/g,' ').trim();
const boundary = new Set(['br','p','div','blockquote','li','ul','ol','h1','h2','h3','h4','h5','h6','hr']);
const hidden = new Set(['script','style','template','noscript','svg','iframe','object']);

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['https:','http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function parseCopy(value, parseFragment) {
  const links = [];
  function read(node) {
    if (node.nodeName === '#text') return node.value;
    if (hidden.has(node.tagName)) return '';
    const text = (node.childNodes ?? []).map(read).join('');
    if (node.tagName === 'a') {
      const url = safeUrl(node.attrs.find(attr => attr.name === 'href')?.value);
      if (url) links.push({url,label:cleanText(text.replace(/\0/g,' '))});
    }
    return boundary.has(node.tagName) ? '\0' + text + '\0' : text;
  }
  const pieces = read(parseFragment(String(value ?? ''))).split('\0').map(cleanText).filter(Boolean);
  return {text:pieces.join(' '),pieces,links};
}
function projectContentCard(doc, parseFragment) {
  const parse = value => parseCopy(value, parseFragment);
  const title = parse(doc.title).text;
  const summary = parse(doc.summary);
  const fragments = [];
  const links = new Map();
  const visibleLinks = new Set();
  const repeated = new Set([title,doc.publishedAt?.slice(0,10),doc.intendedDate].filter(Boolean));
  for (const date of [doc.publishedAt,doc.intendedDate]) {
    if (!date || Number.isNaN(Date.parse(date))) continue;
    const formatted = new Intl.DateTimeFormat('he-IL',{timeZone:'UTC'}).format(new Date(date));
    repeated.add(formatted);
  }
  const substantive = text => /[\p{L}\p{N}\p{S}]/u.test(text) && !repeated.has(text);
  const add = value => {
    const parsed = parse(value);
    for (const link of parsed.links) links.set(link.url,link);
    fragments.push(...parsed.pieces.filter(substantive));
  };
  const addLink = (value,label) => {
    const url = safeUrl(value);
    if (url) links.set(url,{url,label:parse(label).text});
  };
  const newImage = image => typeof image === 'string' && !!image && image !== doc.cover;
  let hasMedia = false;
  function walk(nodes) {
    for (const node of nodes) {
      if (node.type === 'text' && node.linkUrl) addLink(node.linkUrl,node.value);
      else if (node.type === 'text') add(node.value);
      if (node.type === 'image' && newImage(node.value) ||
          node.type === 'gallery' && (node.images ?? []).some(newImage) ||
          node.type === 'video' && safeUrl(node.value)) hasMedia = true;
      if (node.type === 'container') walk(node.children ?? []);
      if (node.type === 'sections') for (const section of node.sections ?? []) walk(section.blocks ?? []);
    }
  }
  if (doc.storyNodes) walk(doc.storyNodes);
  else for (const block of doc.blocks ?? []) {
    if (['text','heading','split'].includes(block.type)) add(block.text);
    if (block.type === 'link') addLink(block.url,block.text);
    if (['image','gallery','split'].includes(block.type) && (block.images ?? []).some(newImage) ||
        block.type === 'video' && safeUrl(block.url)) hasMedia = true;
  }
  const body = [...new Set(fragments)].join(' ');
  const excerpt = summary.pieces.filter(substantive).join(' ');
  const cardText = doc.type === 'announcement' && body.startsWith(excerpt) && !hasMedia ? body : excerpt || body;
  for (const link of summary.links) visibleLinks.add(link.url);
  const allLinks = new Map([...summary.links.map(link=>[link.url,link]),...links]);
  const extraLinks = [...allLinks.values()].filter(link=>!visibleLinks.has(link.url));
  const displayedWords = ' ' + cardText.replace(/[^\p{L}\p{N}]+/gu,' ').trim() + ' ';
  const hasText = fragments.some(fragment => {
    if (cardText === fragment) return false;
    const words = fragment.replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    return !words || !displayedWords.includes(' ' + words + ' ');
  });
  const textualOrMedia = hasMedia || hasText || !!doc.campaign;
  const cardLinks = [...allLinks.values()].filter(link => visibleLinks.has(link.url) ||
    (!textualOrMedia && extraLinks.length === 1));
  const visibleText = cardLinks.some(link=>link.label===cardText) ? '' : cardText;
  return {cardTitle:title,cardText:visibleText,cardLinks,summaryRepeats:!!excerpt && excerpt===body,hasMore:textualOrMedia || cardLinks.length < allLinks.size};
}

const jerusalemDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'});
function isPortalContentExpired(expiresOn, now = Date.now()) {
  if (!expiresOn) return false;
  const date = Object.fromEntries(jerusalemDate.formatToParts(now).map(({type,value})=>[type,value]));
  return expiresOn < date.year+'-'+date.month+'-'+date.day;
}

module.exports = {contentIcons, validIcon, validIconTone, projectContentCard, isPortalContentExpired};
