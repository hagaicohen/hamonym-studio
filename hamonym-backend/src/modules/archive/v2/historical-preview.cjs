'use strict';
const {invalid} = require('./errors.cjs');

function validateHistorical(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key=>!['metrics','partners','donors','privateReview'].includes(key)) ||
      !Array.isArray(input.metrics) || input.metrics.length>4 ||
      !Array.isArray(input.partners) || input.partners.length>50) invalid('/historical','invalid-historical-content');
  const keys=new Set();
  const metrics=input.metrics.map((row,i)=>{
    const path='/historical/metrics/'+i;
    const units={target:['money','subscriptions'],raised:['money','subscriptions'],supporters:['supporters'],progress_pct:['percent']};
    if (!row || !Object.hasOwn(units,row.key) || !units[row.key].includes(row.unit) || keys.has(row.key) ||
        typeof row.value!=='string' || !/^\d{1,12}(?:\.\d{1,4})?$/.test(row.value) ||
        (['supporters','subscriptions'].includes(row.unit) && !/^\d+$/.test(row.value)) ||
        (row.unit==='money' ? !/^[A-Z]{3}$/.test(row.currency ?? '') : row.currency!=null) ||
        typeof row.evidence!=='string' || !row.evidence.trim() || row.evidence.length>1000) invalid(path,'invalid-historical-metric');
    keys.add(row.key);
    return {key:row.key,unit:row.unit,value:row.value,currency:row.currency??null,evidence:row.evidence};
  });
  const handles=new Set();
  const partners=input.partners.map((row,i)=>{
    if (!row || typeof row.handle!=='string' || !/^hamonymmedia:asset-[a-f0-9]{24}$/.test(row.handle) ||
        handles.has(row.handle) || typeof row.name!=='string' || row.name.length>200) {
      invalid('/historical/partners/'+i,'invalid-historical-partner');
    }
    handles.add(row.handle);
    return {handle:row.handle,name:row.name.trim()};
  });
  const facts = {metrics,partners};
  if (Object.hasOwn(input, 'privateReview')) facts.privateReview = privateReview(input.privateReview);
  if (!Object.hasOwn(input, 'donors')) return facts;
  if (!Array.isArray(input.donors) || input.donors.length > 100) invalid('/historical/donors','invalid-historical-donors');
  const donors = input.donors.map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        Object.keys(row).some(key => !['displayName','amount','currency'].includes(key)) ||
        typeof row.displayName !== 'string' || !row.displayName.trim() || row.displayName.length > 160 ||
        /[<>@]/.test(row.displayName) ||
        (row.amount == null ? row.currency != null :
          typeof row.amount !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(row.amount) ||
          !/^[A-Z]{3}$/.test(row.currency ?? ''))) {
      invalid('/historical/donors/' + index, 'invalid-historical-donor');
    }
    return {displayName:row.displayName.trim(), amount:row.amount ?? null, currency:row.currency ?? null};
  });
  return {...facts,donors};
}

function privateReview(value) {
  const path = '/historical/privateReview';
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key=>!['supportAmounts','displayMetrics','catalogRaised'].includes(key)) ||
      !Array.isArray(value.supportAmounts) || value.supportAmounts.length > 30 ||
      value.supportAmounts.some(amount=>!Number.isSafeInteger(amount) || amount <= 0 || amount >= 1e9) ||
      !Array.isArray(value.displayMetrics) || !value.catalogRaised) invalid(path,'invalid-private-review');
  const displayMetrics = validateHistorical({metrics:value.displayMetrics,partners:[]}).metrics;
  const [catalogRaised] = validateHistorical({metrics:[value.catalogRaised],partners:[]}).metrics;
  if (catalogRaised.key !== 'raised' || !displayMetrics.some(row=>row.key==='raised')) {
    invalid(path,'invalid-private-review');
  }
  return {supportAmounts:value.supportAmounts,displayMetrics,catalogRaised};
}

function historicalMetrics(rows,historical,approve) {
  const established=new Set(rows.filter(row=>row.review_state!=='pending').map(row=>row.metric_key));
  const historicalRows=(historical?.metrics??[]).filter(row=>!established.has(row.key)).map(row=>({
    metric_key:row.key,unit:row.unit,currency:row.currency,approved_value:row.value,review_state:'approved',
  }));
  const result=approve([...rows,...historicalRows]);
  const recorded=[...rows,...historicalRows].find(row=>row.metric_key==='progress_pct' && row.review_state==='approved');
  return {...result,sourceProgress:recorded?.approved_value ?? null};
}
module.exports={validateHistorical,historicalMetrics};
