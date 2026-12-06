'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const ts = require('typescript');

const file = path.join(__dirname, '../../src/app/modules/platform/pages/platform-campaigns-page/historical-campaigns.component.ts');
const {outputText} = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true},
});
const exportsObject = {};
const ActivatedRoute = Symbol("ActivatedRoute");
const Router = Symbol('Router');
let sampleMode = false;
vm.runInNewContext(outputText, {exports: exportsObject, queueMicrotask, require(name) {
  if (name === '@angular/core') return {Component: () => target => target, effect: () => {}, viewChildren: () => () => [], inject: token => token === ActivatedRoute ? {snapshot:{data:{historicalTemplateSample:sampleMode}}} : token === Router ? {navigate:()=>Promise.resolve(true)} : {}};
  if (name === '@angular/router') return {ActivatedRoute,Router};
  if (name.endsWith('/campaign-display-text')) return {campaignDisplayText: value=>value};
  if (name === './historical-campaign-source') return {historicalSourceOrganizer:()=>undefined};
  if (name.endsWith('/campaign-categories')) return {CAMPAIGN_CATEGORY_CATALOG: [{id:'health',label:'בריאות'}]};
  return {};
}});

const row = (id, amount, title, outcome, manager, planned = false) => ({
  id, target: {value: amount, currency:'ILS', unit:'money'}, outcome, planned,
  conversion:'local', metadata: {
    title: {sourceValue:title}, manager: {sourceValue:manager}, tags:{sourceValue:['קהילה']},
    category: {proposal:'health'},
  },
});

test('admin filters combine, amounts sort numerically and selection affects only the current page', () => {
  const component = new exportsObject.HistoricalCampaignsComponent();
  component.selectionFilter = '';
  component.catalog = {rows: [
    row('1','10.5','קמפיין ראשון','unknown','אורי כהן'),
    row('2','10.12','קמפיין שני','failed','אורי כהן'),
    row('3','12','קמפיין שלישי','failed','טל לוי',true),
  ]};
  component.sort('target');
  assert.equal(component.filtered.map(item => item.id).join(','), '2,1,3');
  component.query = 'קהילה כהן';
  component.filters.outcome = 'failed';
  assert.equal(component.filtered.map(item => item.id).join(','), '2');

  component.catalog.rows[1].hasCardImage = true;
  component.filters.cardImage = 'no';
  assert.equal(component.filtered.length,0);
  component.filters.cardImage = 'yes';
  assert.equal(component.filtered.map(item => item.id).join(','), '2');
  component.reset();
  assert.equal(component.selectionFilter, 'chosen');
  component.selectionFilter = '';
  assert.equal(component.sorting, 'title');
  component.sort('target');
  component.pageSize = 2;
  component.selectPage(component.paged(component.filtered),true);
  assert.deepEqual([...component.selected], ['2','1']);
  component.page = 2;
  assert.equal(component.allSelected(component.paged(component.filtered)),false);
  assert.equal(component.catalog.rows[2].planned,true);
});


test('preparation and portal designation are independent; sample and regular entries resolve a single draft', () => {
  const component = new exportsObject.HistoricalCampaignsComponent();
  const one = {...row('1','20','Alpha','success',''), preparation:true, batchPreviewId:'local-1-batch', templatePreviewId:'local-1-template'};
  const two = {...row('2','30','Beta','success','',true), preferredPreviewId:'server-approved'};
  component.catalog = {rows:[one,two]};
  component.selectionFilter = 'preparation';
  assert.equal(component.filtered.map(item => item.id).join(','), '1');
  component.selectionFilter = 'planned';
  assert.equal(component.filtered.map(item => item.id).join(','), '2');
  assert.equal(component.documentId(one), 'local-1-batch');
  assert.equal(component.documentId(two), 'server-approved');
  sampleMode = true;
  try {
    const sample = new exportsObject.HistoricalCampaignsComponent();
    sample.catalog = component.catalog;
    assert.equal(sample.filtered.map(item => item.id).join(','), '1');
    assert.equal(sample.documentId(one), 'local-1-template');
  } finally { sampleMode = false; }
});
