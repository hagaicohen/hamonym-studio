'use strict';
const fs = require('node:fs');
const path = require('node:path');
const source = path.join(__dirname,'local');
const output = path.join(source,'default-template');
const reference = JSON.parse(fs.readFileSync(path.join(source,'approved-promotion/5263-r7.json'),'utf8'));
if (reference.approvedRevision !== 'HIST-13A-R7.2' || require('./approved-preview-revisions.json')['5263'].serverRevision !== '4b5a1922-793b-4536-b782-f4736638a190') throw new Error('Unexpected template reference');
const approved = reference.payload.document;
const settings = {
  template:approved.template,
  hero:{splitEnabled:approved.content.hero.splitEnabled, splitRatio:approved.content.hero.splitRatio},
  donatePresentation:approved.content.donatePresentation,
};
const ids = ['5540','855','2640','5073','591'];
const drafts = ids.map(id => [id, JSON.parse(fs.readFileSync(path.join(source,'reconverted/drafts', id + '.json'),'utf8'))]);
fs.mkdirSync(output);
for (const [id,bundle] of drafts) {
  const document = bundle.document;
  document.template = settings.template;
  Object.assign(document.content.hero,settings.hero);
  document.content.donatePresentation = settings.donatePresentation;
  fs.writeFileSync(path.join(output,id + '.json'),JSON.stringify(bundle),{flag:'wx'});
}
fs.writeFileSync(path.join(output,'index.json'),JSON.stringify({ids,settings},null,2),{flag:'wx'});
console.log('Prepared',ids.length,'independent template drafts');
