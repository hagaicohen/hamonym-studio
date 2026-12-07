'use strict';

const { JSDOM } = require('jsdom');
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch]);
const plain = value => {
  if (typeof value !== 'string' || !value) return '';
  const fragment = JSDOM.fragment(value);
  fragment.querySelectorAll('script,style,template,iframe,object,svg').forEach(node => node.remove());
  return (fragment.textContent ?? '').replace(/\s+/g, ' ').trim();
};

function storyText(story) {
  const text = [];
  function visit(nodes) {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (node?.type === 'text') text.push(plain(node.value));
      if (node?.type === 'heading' || node?.type === 'split') text.push(plain(node.text));
      visit(node?.children);
      for (const section of Array.isArray(node?.sections) ? node.sections : []) {
        text.push(plain(section.title));
        visit(section.blocks);
      }
    }
  }
  if (Array.isArray(story)) visit(story);
  else if (Array.isArray(story?.sections) && story.sections.length) {
    for (const section of story.sections) { text.push(plain(section.title)); visit(section.blocks); }
  } else visit(story?.blocks);
  return text.filter(Boolean);
}

function absolute(origin, value) {
  if (!value) return '';
  try {
    const url = new URL(value, origin);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function renderPage(shell, origin, page) {
  const title = page.title === 'המונים' ? page.title : page.title + ' — המונים';
  const url = absolute(origin, page.path);
  const shareUrl = absolute(origin, page.sharePath) || url;
  const image = absolute(origin, page.image) || absolute(origin, '/logo.png');
  const description = page.description.slice(0, 160);
  const schema = {
    '@context': 'https://schema.org',
    '@type': page.kind === 'news' ? 'Article' : 'WebPage',
    name: page.title, description, url, image,
    ...(page.organizer && { publisher: { '@type': 'Organization', name: page.organizer } }),
    ...(page.donation && { potentialAction: { '@type': 'DonateAction', target: url } }),
  };
  const tags = [
    ['name', 'description', description], ['property', 'og:site_name', 'המונים'],
    ['property', 'og:type', page.kind === 'news' ? 'article' : 'website'],
    ['property', 'og:title', title], ['property', 'og:description', description],
    ['property', 'og:url', shareUrl], ['property', 'og:image', image],
    ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', title],
    ['name', 'twitter:description', description], ['name', 'twitter:image', image],
  ].map(([type, name, value]) => '<meta ' + type + '="' + name + '" content="' + escape(value) + '">').join('\n');
  const items = page.kind === 'home' ? [schema] : [schema, {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'המונים', item: origin + '/' },
      { '@type': 'ListItem', position: 2, name: page.title, item: url },
    ],
  }];
  const data = JSON.stringify(items).replace(/</g, '\\u003c');
  const head = '<title>' + escape(title) + '</title>\n' + tags
    + '\n<link rel="canonical" href="' + escape(url) + '">\n<script type="application/ld+json">' + data + '</script>';
  const paragraphs = [...new Set([page.description, ...page.body].filter(Boolean))].map(text => '<p>' + escape(text) + '</p>').join('');
  const links = (page.links ?? []).map(link => '<li><a href="' + escape(link.path) + '">' + escape(link.title) + '</a></li>').join('');
  const main = '<main dir="rtl"><h1>' + escape(page.title) + '</h1>' + paragraphs + (links ? '<ul>' + links + '</ul>' : '') + '</main>';
  const isCampaign = page.kind === 'campaign' || page.kind === 'archive';
  const layout = page.kind === 'archive' ? ' campaign-page-frame--archive' : '';
  const openingHeader = shell.match(/<template id="campaign-opening-template"[^>]*>[\s\S]*?(<header class="campaign-opening-header">[\s\S]*?<\/header>)/i)?.[1] ?? '';
  const fallback = isCampaign ? '<div class="campaign-page-frame campaign-opening' + layout + '" dir="rtl">' + openingHeader + main + '</div>' : main;
  return shell.replace(/<title>[\s\S]*?<\/title>/i, () => head).replace(/<app-root><\/app-root>/i, () => '<app-root>' + fallback + '</app-root>');
}

function sitemap(origin, pages) {
  const entries = pages.map(({ path, updated }) => '<url><loc>' + escape(absolute(origin, path)) + '</loc>'
    + (updated && Number.isFinite(new Date(updated).getTime()) ? '<lastmod>' + new Date(updated).toISOString().slice(0, 10) + '</lastmod>' : '')
    + '</url>').join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + entries + '\n</urlset>';
}

module.exports = { escape, plain, storyText, renderPage, sitemap };
