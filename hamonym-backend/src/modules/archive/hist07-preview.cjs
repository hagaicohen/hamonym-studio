'use strict';

const hutim = require('./hist07-hutim.json');
const jerusalem = require('./hist07-jerusalem.json');

// A preview identity is never the UUID or slug of the published campaign.
const referenceId = 'hist07-jerusalem';
const reviewedImages = new Set(hutim.reviewedPreviewImages);
const sourceHost = 'foqahyayhrdtoqjtcovt.supabase.co';
const approvedPublicMedia = Object.fromEntries(Object.entries(jerusalem.referenceMedia).filter(([, value]) => {
  const url = new URL(value);
  return url.protocol === 'https:' && url.host === sourceHost && !url.username && !url.password
    && !url.search && !url.hash && url.pathname.startsWith('/storage/v1/object/public/media/');
}));

async function readHist07Preview(archive, id) {
  if (id === referenceId) {
    const document = jerusalem.document;
    return {
      kind:'archive', id:'archive:'+referenceId, status:'ended', canonical:null,
      title:document.content.hero.title, excerpt:null, organizations:[],
      approvedMetrics:{animate:false,values:[],progress:null,progressExact:null,fill:null},
      presentation:{template:document.template,content:{hero:{subtitle:''},story:{blocks:[]}},media:[]},
      convertedPreview:{unified:true,reviewStatus:'approved',document,bindings:{},referenceMedia:approvedPublicMedia},
    };
  }
  if (id !== hutim.archiveId) throw Object.assign(new Error('Not found'),{status:404});
  const legacy = await archive.preview(id,undefined,{draftOnly:true});
  const existing = legacy.convertedPreview?.bindings ?? {};
  const bindings = Object.fromEntries(Object.entries(existing).flatMap(([handle,row]) => {
    const intended = hutim.bindings[handle];
    if (!Object.hasOwn(hutim.bindings,handle) || row.role !== intended.role) return [];
    if (row.reviewStatus === 'approved') return [[handle,row]];
    if (row.reviewStatus === 'pending' && reviewedImages.has(handle) && ['hero','gallery'].includes(row.role)) {
      return [[handle,{...row,reviewedForPrivatePreview:true}]];
    }
    return [];
  }));
  const bound = new Set(Object.values(bindings).map(row=>row.role+':'+row.ordinal));
  const privateMedia = (legacy.presentation.privateMedia ?? []).filter(row=>bound.has(row.role+':'+row.ordinal));
  const useDocumentedMetrics = !legacy.approvedMetrics.values.length;
  const {localReview, convertedPreview, ...base} = legacy;
  return {
    ...base, canonical:null, approvedMetrics:useDocumentedMetrics ? hutim.documentedMetrics : legacy.approvedMetrics,
    presentation:{...legacy.presentation,media:[],privateMedia},
    convertedPreview:{unified:true,reviewStatus:'pending',document:hutim.document,bindings,
      documentedMetrics:useDocumentedMetrics,
      rewards:hutim.rewardPresentation.items,replacesStoryBlockIds:hutim.rewardPresentation.replacesStoryBlockIds},
  };
}

module.exports = {readHist07Preview};
