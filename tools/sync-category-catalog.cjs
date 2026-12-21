// Render can package hamonym-backend independently. Edit only category-catalog.json.
const fs = require('node:fs');
const path = require('node:path');
const rows = require('../src/app/shared/config/category-catalog.json');
const file = path.resolve(__dirname, '../hamonym-backend/src/modules/campaigns/catalog.generated.json');
const ids = new Set();
const orders = new Set();
for (const row of rows) {
  if (!row.id || ids.has(row.id) || !(row.entityLabel || row.campaign?.label)) throw Error('Invalid category ' + row.id);
  ids.add(row.id);
  if (row.legacyWriteOrder !== undefined) {
    if (!row.entityLabel || !Number.isInteger(row.legacyWriteOrder) || orders.has(row.legacyWriteOrder)) throw Error(row.id);
    orders.add(row.legacyWriteOrder);
  }
}
const output = JSON.stringify({
  writable: rows.filter(row => row.legacyWriteOrder !== undefined)
    .sort((a,b) => a.legacyWriteOrder - b.legacyWriteOrder)
    .map(({id,entityLabel}) => ({id,label:entityLabel})),
  archive: rows.filter(row => row.campaign).map(row => row.id)
}, null, 2) + '\n';
if (process.argv.includes('--write')) fs.writeFileSync(file,output);
if (fs.readFileSync(file,'utf8').replaceAll('\r\n','\n') !== output) throw Error('Run node tools/sync-category-catalog.cjs --write');
