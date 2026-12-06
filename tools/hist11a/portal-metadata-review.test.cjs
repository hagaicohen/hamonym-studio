'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {test} = require('node:test');
const {createMetadataReview} = require('./portal-metadata-review.cjs');

test('metadata review respects draft selection, exact versions, canonical ids and manual decisions',async t=>{
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'hamonym-review-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const sources = path.join(directory,'reconverted','drafts');
  fs.mkdirSync(sources,{recursive:true});
  const body = '{"source":"fixture"}';
  const sourceHash = createHash('sha256').update(body).digest('hex');
  const proposal = {value:'health',canonicalId:'health',evidence:'source',sourceLocation:'title'};
  const organizer = {value:'Source organizer',evidence:'source',sourceLocation:'story'};
  for (const id of ['1','2','3']) fs.writeFileSync(path.join(sources,id+'.json'),body);
  fs.writeFileSync(path.join(directory,'r11-metadata-proposals.json'),JSON.stringify(Object.fromEntries(
    ['1','2','3'].map(id=>[id,{sourceHash,fields:{category:proposal,organizer}}]))));
  const rows = ['1','2','3'].map(id=>({id,revision:4,metadata:{title:{sourceValue:id},
    category:id==='3' ? {manualValue:'music'} : {}},aiReview:{}}));
  const state = {revision:8,historical:[{id:'1',selected:true},{id:'2',selected:false},{id:'3',selected:true}]};
  const commands = [];
  const canonical = '11111111-1111-1111-1111-111111111111';
  const service = createMetadataReview(directory,{list:()=>rows,update:(rows,trusted)=>{assert.ok(trusted);commands.push(...rows);}},
    {read:()=>state},async id=>id===canonical ? 'Canonical organizer' : null);
  assert.deepEqual(service.read().rows.map(row=>row.id),['1','3']);
  const item = {id:'1',field:'category',decision:'approve',revision:4,sourceHash};
  const send = (...items)=>service.apply({draftRevision:8,items},'authorized');
  await assert.rejects(send({...item,id:'2'}),{status:403,code:'not-in-portal-draft'});
  await assert.rejects(send({...item,id:'3'}),{status:409,code:'stale-review'});
  await assert.rejects(send({...item,revision:3}),{status:409,code:'stale-review'});
  await assert.rejects(send({...item,canonicalId:'invalid'}),{status:422,code:'invalid-category'});
  await assert.rejects(send({...item,field:'organizer'}),{status:422,code:'organization-required'});
  assert.equal(commands.length,0);
  await send(item,{...item,field:'organizer',canonicalId:canonical});
  assert.equal(commands[0].fields.category,'health');
  assert.equal(commands[0].aiReview.organizer.canonicalId,canonical);
});
