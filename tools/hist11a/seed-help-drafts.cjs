'use strict';

const fs = require('node:fs');
const path = require('node:path');
const guides = require('../../src/app/modules/onboarding/pages/portal-home/portal-help-guides.json');
const { createPortalContent } = require('./portal-content.cjs');
const { createPortalSettings } = require('./portal-settings.cjs');

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = text => escape(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

function draft(guide) {
  const source = fs.readFileSync(path.join(__dirname, '../../docs/HELP', guide.file), 'utf8').replace(/^\uFEFF/, '');
  const [heading, ...lines] = source.trim().split(/\r?\n/);
  const paragraphs = [];
  let list = [];
  const closeList = () => {
    if (list.length) paragraphs.push('<ol>' + list.map(line => '<li>' + inline(line) + '</li>').join('') + '</ol>');
    list = [];
  };
  for (const line of lines) {
    if (/^\d+\. /.test(line)) { list.push(line.replace(/^\d+\. /, '')); continue; }
    closeList();
    if (line.startsWith('## ')) paragraphs.push('<h2>' + inline(line.slice(3)) + '</h2>');
    else if (line.trim()) paragraphs.push('<p>' + inline(line) + '</p>');
  }
  closeList();
  return {
    slug: guide.slug, type: 'article', title: heading.replace(/^# /, ''), summary: guide.summary,
    cover: '', coverAlt: '', showOnHome: false, showInStrip: false, pinned: false, sortOrder: 0,
    intendedDate: '', campaign: null,
    blocks: [{id:'guide-copy', type:'text', text:paragraphs.join(''), url:'', alt:'', images:[]}],
  };
}

function seed(directory) {
  const home = createPortalSettings(directory);
  const contentDir = path.join(directory, 'content');
  const content = createPortalContent(contentDir, createPortalSettings(contentDir), () => home.releaseState().content);
  const existing = new Set(content.readAdmin().map(row => row.draft.slug));
  let count = 0;
  for (const guide of guides) {
    if (existing.has(guide.slug)) continue;
    const result = content.write({ action:'save', revision:0, document:draft(guide) }, false, null);
    if (result.status !== 200) throw new Error(guide.slug + ': ' + result.error);
    count++;
  }
  return count;
}

if (require.main === module) process.stdout.write('Help guide drafts created: ' + seed(path.join(__dirname,'local')) + '\n');
module.exports = { seed };
