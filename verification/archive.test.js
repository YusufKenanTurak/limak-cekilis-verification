'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {restore,link}=require('./archive');
const {hash,encoded}=require('./fair-draw');
test('restore rejects deleted, reordered, rewritten and duplicate records', async()=>{
  const zero='0'.repeat(64);
  const row={releaseId:1,tag:'draw.test.plan',at:1,record:{version:1},previous:zero};
  row.digest='sha256:'+hash(encoded(row.record));
  const second={...row,releaseId:2,tag:'draw.test.batch',previous:link(zero,row)};
  const archive={schema:1,registryId:1490941337,head:link(second.previous,second),rows:[row,second]};
  assert.equal((await restore(archive)).records,2);
  for(const change of [a=>a.rows.pop(),a=>a.rows.reverse(),a=>a.rows[0].record.version++,a=>a.rows.push(a.rows[1])]){
    const altered=structuredClone(archive);
    change(altered);
    await assert.rejects(restore(altered));
  }
});
