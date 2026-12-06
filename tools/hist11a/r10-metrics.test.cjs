'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {corroboratedHistoricalMetrics, historicalMetrics} = require('./portal-store.cjs');

test('exact root observations preserve zero and never replace an approved total', () => {
  const source = {
    raised:{value:'0',unit:'money',currency:'ILS'},
    supporters:{value:'0',unit:'supporters',currency:null},
  };
  const excerpts = [
    {kind:'raised',value:'0',unit:'money',currency:'ILS',scope:'root',state:'observed',evidenceIds:['raised']},
    {kind:'participants',value:'0',unit:'supporters',currency:null,scope:'root',state:'observed',evidenceIds:['participants']},
  ];
  assert.deepEqual(corroboratedHistoricalMetrics(source,excerpts),source);
  assert.deepEqual(corroboratedHistoricalMetrics({...source,conflict:true},excerpts),{});
  assert.deepEqual(corroboratedHistoricalMetrics(source,[{...excerpts[0],scope:'sample'}]),{});
  const result = historicalMetrics({values:[{key:'raised',value:'12',unit:'money',currency:'ILS'}]},source);
  assert.equal(result.values.find(row=>row.key==='raised').value,'12');
  assert.equal(result.values.find(row=>row.key==='supporters').value,'0');
  assert.equal(result.progress,null);
  assert.ok(!result.values.some(row=>row.key==='target'));
  assert.deepEqual(corroboratedHistoricalMetrics(source,[excerpts[0],{...excerpts[0],currency:'USD'}]),{});
});
