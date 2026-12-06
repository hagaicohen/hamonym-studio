'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const categories = new Set(require('../../src/app/shared/config/category-catalog.json')
  .filter(item=>item.campaign).map(item=>item.id));
const fields = ['organizer','category','location','manager'];
const fail = (status,code) => { throw Object.assign(new Error(code),{status,code}); };

function createMetadataReview(directory,store,home,organization) {
  function read() {
    const selected = home.read(true);
    const file = path.join(directory,'r11-metadata-proposals.json');
    const seed = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {};
    const index = new Map(store.list().map(row=>[row.id,row]));
    const rows = selected.historical.filter(row=>row.selected).flatMap(({id}) => {
      const row = index.get(id);
      if (!row || !/^\d+$/.test(id)) return [];
      const source = path.join(directory,'reconverted','drafts',id+'.json');
      const sourceHash = fs.existsSync(source) ? createHash('sha256').update(fs.readFileSync(source)).digest('hex') : null;
      const valid = !!sourceHash && seed[id]?.sourceHash === sourceHash;
      return [{id,title:row.metadata.title.manualValue ?? row.metadata.title.sourceValue,
        revision:row.revision,sourceHash,analyzed:valid,fields:fields.map(field=>{
          const current = row.metadata[field] ?? {};
          return {field, current:current.manualValue ?? current.sourceValue ?? null,
            locked:current.manualValue != null || current.manuallyCleared === true,
            canonicalId:current.canonicalId ?? null, prior:row.aiReview[field] ?? null,
            proposal:valid ? seed[id].fields[field] ?? null : null};
        })}];
    });
    return {draftRevision:selected.revision, runtimeAnalysis:false,rows};
  }

  async function apply(body,authorization) {
    if (!body || !Array.isArray(body.items) || !body.items.length) fail(422,'invalid-review');
    const initial = read();
    if (body.draftRevision !== initial.draftRevision) fail(409,'stale-settings');
    if (body.items.length > initial.rows.length*fields.length) fail(422,'invalid-review');
    const byId = new Map(initial.rows.map(row=>[row.id,row]));
    const commands = new Map();
    const organizations = new Map();
    for (const item of body.items) {
      const row = byId.get(item?.id);
      if (!row) fail(403,'not-in-portal-draft');
      const field = row.fields.find(field=>field.field===item.field);
      if (!field?.proposal || !['approve','reject'].includes(item.decision)) fail(422,'invalid-proposal');
      if (row.revision !== item.revision || row.sourceHash !== item.sourceHash || field.locked ||
          field.prior?.sourceHash === row.sourceHash) fail(409,'stale-review');
      let command = commands.get(row.id);
      if (!command) commands.set(row.id,command={id:row.id,revision:row.revision,fields:{},aiReview:{}});
      if (Object.hasOwn(command.aiReview,item.field)) fail(422,'duplicate-review');
      const decision = {decision:item.decision,sourceHash:row.sourceHash};
      if (item.decision === 'approve') {
        const proposal = field.proposal;
        let value = proposal.value;
        if (item.field === 'category') {
          value = item.canonicalId ?? proposal.canonicalId;
          if (!categories.has(value)) fail(422,'invalid-category');
          decision.canonicalId = value;
        } else if (item.field === 'organizer') {
          if (typeof item.canonicalId !== 'string' || !/^[a-f0-9-]{36}$/i.test(item.canonicalId)) fail(422,'organization-required');
          if (!organizations.has(item.canonicalId)) organizations.set(item.canonicalId,await organization(item.canonicalId,authorization));
          const canonical = organizations.get(item.canonicalId);
          if (typeof canonical !== 'string' || !canonical.trim()) fail(422,'invalid-organization');
          value = canonical;
          decision.canonicalId = item.canonicalId;
        }
        command.fields[item.field] = decision.value = value;
      }
      command.aiReview[item.field] = decision;
    }
    const current = read();
    if (current.draftRevision !== body.draftRevision) fail(409,'stale-settings');
    for (const item of body.items) {
      const row = current.rows.find(row=>row.id===item.id);
      if (!row || row.sourceHash!==item.sourceHash || row.revision!==item.revision) fail(409,'stale-review');
    }
    store.update([...commands.values()],true);
    return read();
  }

  return {read,apply};
}

module.exports = {createMetadataReview};
