'use strict';

const fs = require('node:fs');
const path = require('node:path');

function planWithdrawal(previous, next) {
  const nextIds = new Set(next.campaigns.map(card=>card.id));
  const covers = new Set(next.campaigns.map(card=>card.cover?.file));
  const stories = new Set(next.campaigns.map(card=>card.storyPath));
  const removed = previous.campaigns.filter(card=>!nextIds.has(card.id));
  const removeFiles = new Set();
  const removeDirectories = new Set();
  const purgeUrls = new Set(['/']);
  for (const card of removed) {
    if (card.cover && !covers.has(card.cover.file)) {
      if (!/^[a-z0-9_-]+\.(?:webp|avif)$/.test(card.cover.file)) throw Error('Invalid cover path');
      removeFiles.add('/portal/archive-covers/' + card.cover.file);
      purgeUrls.add('/portal/archive-covers/' + card.cover.file);
    }
    if (card.storyPath && !stories.has(card.storyPath)) {
      const slug = /^\/archive\/([a-z0-9-]+)$/.exec(card.storyPath)?.[1];
      if (!slug) throw Error('Invalid archive path');
      removeDirectories.add('/portal/archive-pages/' + slug + '/');
      purgeUrls.add(card.storyPath);
    }
  }
  return {withdrawnIds:removed.map(card=>card.id),removeFiles:[...removeFiles],
    removeDirectories:[...removeDirectories],purgeUrls:removed.length ? [...purgeUrls] : [],
    purgePrefixes:[...removeDirectories],invalidatePreviousBundle:removed.length > 0};
}

function checkCandidateOrigin(plan,candidateRoot) {
  return [...plan.removeFiles,...plan.removeDirectories].filter(asset => fs.existsSync(
    path.join(candidateRoot,asset.slice(1)),
  ));
}

if (require.main === module) {
  const [previous,next,candidateRoot] = process.argv.slice(2);
  if (!previous || !next) {
    console.error('Usage: node portal-archive-withdrawal.cjs previous.json candidate.json [candidate-origin]');
    process.exitCode = 2;
  } else {
    const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
    const plan = planWithdrawal(read(previous),read(next));
    const remainingAtOrigin = candidateRoot ? checkCandidateOrigin(plan,candidateRoot) : undefined;
    console.log(JSON.stringify({...plan,remainingAtOrigin},null,2));
    if (remainingAtOrigin?.length) process.exitCode = 1;
  }
}

module.exports = {planWithdrawal,checkCandidateOrigin};
