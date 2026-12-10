'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {hash,encoded,roundFor,genesis,planTuple,snapshot,outcome}=require('./fair-draw');
const {json,payload,repo,registryId}=require('./registry');
const url='https://api.github.com/repos/'+repo;
function link(previous,row){
  return hash(encoded([previous,row.releaseId,row.tag,row.at,row.digest]));
}
async function capture(){
  assert.equal((await json(url)).id,registryId);
  const rows=[];
  for(let page=1;;page++){
    const releases=await json(url+'/releases?per_page=100&page='+page);
    for(const r of releases){
      if(r.draft || !r.tag_name.startsWith('draw.')) continue;
      const {record,at,digest}=await payload(r);
      rows.push({releaseId:r.id,tag:r.tag_name,at,digest,record});
    }
    if(releases.length<100) break;
  }
  rows.sort((a,b)=>a.releaseId-b.releaseId);
  let head='0'.repeat(64);
  for(const row of rows){row.previous=head;head=link(head,row);}
  return {schema:1,registryId,head,rows};
}
async function restore(archive){
  assert.equal(archive.schema,1);
  assert.equal(archive.registryId,registryId);
  let head='0'.repeat(64), prior=0;
  const tags=new Map();
  for(const row of archive.rows){
    assert(Number.isSafeInteger(row.releaseId) && row.releaseId>prior);
    prior=row.releaseId;
    assert(!tags.has(row.tag));
    assert.equal(row.previous,head);
    assert.equal(row.digest,'sha256:'+hash(encoded(row.record)));
    head=link(head,row);
    tags.set(row.tag,row);
  }
  assert.equal(head,archive.head);
  let results=0;
  for(const row of tags.values()){
    if(!row.tag.endsWith('.result')) continue;
    const {plan,ids,seed,beacon,result,snapshotDigest}=row.record;
    planTuple(plan);
    const prefix='draw.'+plan.drawId+'.';
    assert.equal(row.tag,prefix+'result');
    const opening=tags.get(prefix+'plan'),closed=tags.get(prefix+'snapshot');
    assert.deepEqual(opening.record,plan);
    assert(opening.at<plan.closeAt);
    assert.equal(snapshotDigest,closed.digest);
    assert.equal(plan.round,roundFor(plan.closeAt));
    const roundAt=genesis+(plan.round-1)*3000;
    assert(closed.at>=plan.closeAt && closed.at<roundAt && row.at>=roundAt);
    const validIds=[];
    for(const batch of tags.values()){
      if(!batch.tag.startsWith(prefix+'batch.') || batch.at<opening.at || batch.at>=plan.closeAt) continue;
      const tree=snapshot(batch.record.ids);
      assert.equal(batch.tag,prefix+'batch.'+tree.listHash);
      validIds.push(...tree.ids);
    }
    const tree=snapshot(validIds);
    assert.deepEqual(closed.record,{planDigest:opening.digest,ids:tree.ids,listHash:tree.listHash,merkleRoot:tree.root});
    assert.deepEqual(ids,tree.ids);
    assert.deepEqual(result,await outcome(plan,ids,seed,beacon));
    results++;
  }
  return {head,records:tags.size,results};
}
async function main(){
  const [mode,file]=process.argv.slice(2);
  if(mode==='export'){
    const archive=await capture();
    console.log(await restore(archive));
    fs.writeFileSync(file,JSON.stringify(archive),{flag:'wx'});
  } else if(mode==='restore'){
    console.log(await restore(JSON.parse(fs.readFileSync(file,'utf8'))));
  } else throw Error('archive.js export|restore checkpoint.json');
}
if(require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={link,restore};
