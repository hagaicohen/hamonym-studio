'use strict';

const jerusalem = require('./hist07-jerusalem.json');

// A preview identity is never the UUID or slug of the published campaign.
const referenceId = 'hist07-jerusalem';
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
  throw Object.assign(new Error('Not found'),{status:404});
}

module.exports = {readHist07Preview};
