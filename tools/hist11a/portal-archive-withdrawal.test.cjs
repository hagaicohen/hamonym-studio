'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {planWithdrawal} = require('./portal-archive-withdrawal.cjs');

test('withdrawal retires story and origin assets while retaining covers used by another card', () => {
  const shared = {file:'shared.webp'};
  const previous = {campaigns:[
    {id:'1',storyPath:'/archive/first',cover:shared},
    {id:'2',storyPath:'/archive/second',cover:{file:'second.avif'}},
    {id:'3',storyPath:'/archive/third',cover:shared},
  ]};
  const next = {campaigns:[previous.campaigns[2]]};
  assert.deepEqual(planWithdrawal(previous,next),{
    withdrawnIds:['1','2'],
    removeFiles:['/portal/archive-covers/second.avif'],
    removeDirectories:['/portal/archive-pages/first/','/portal/archive-pages/second/'],
    purgeUrls:['/','/archive/first','/portal/archive-covers/second.avif','/archive/second'],
    purgePrefixes:['/portal/archive-pages/first/','/portal/archive-pages/second/'],
    invalidatePreviousBundle:true,
  });
});
