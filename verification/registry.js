'use strict';
const assert = require('node:assert/strict');
const {createHmac} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const f = require('./fair-draw');
const repo = 'YusufKenanTurak/limak-cekilis-verification';
const api = 'https://api.github.com/repos/'+repo;
const registryId = 1490941337;
const idPattern = /^[a-z0-9][a-z0-9-]{0,47}$/;
function validId(id) { assert(typeof id==='string' && idPattern.test(id),'invalid draw ID'); }
async function json(url) {
  const headers = {'User-Agent':'limak-independent-verifier'};
  if (process.env.GH_TOKEN && url.startsWith(api+'/')) headers.Authorization='Bearer '+process.env.GH_TOKEN;
  const response = await fetch(url,{headers,signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw Error('HTTP '+response.status+' '+new URL(url).pathname);
  return response.json();
}
async function payload(release) {
  assert.equal(release.immutable,true,'mutable release');
  assert.equal(release.draft,false);
  const asset = release.assets.find(a=>a.name==='record.json');
  assert(asset && asset.size<=12*1024*1024 && asset.browser_download_url.startsWith('https://github.com/'+repo+'/releases/download/'));
  const response = await fetch(asset.browser_download_url,{signal:AbortSignal.timeout(30000)});
  assert(response.ok,'record download failed');
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length,asset.size);
  assert.equal('sha256:'+f.hash(bytes),asset.digest);
  return {record:JSON.parse(bytes), at:Date.parse(release.published_at), digest:asset.digest};
}
const tag = (id,stage) => 'draw.'+id+'.'+stage;
async function read(id,stage) {
  const name=tag(id,stage);
  const release=await json(api+'/releases/tags/'+name);
  assert.equal(release.tag_name,name);
  return payload(release);
}
async function acceptedIds(id,opening,closeAt) {
  const ids=[];
  const prefix=tag(id,'batch.');
  for (let page=1;;page++) {
    const releases=await json(api+'/releases?per_page=100&page='+page);
    for (const release of releases) {
      if (!release.tag_name.startsWith(prefix) || release.draft) continue;
      const at=Date.parse(release.published_at);
      if(at<opening || at>=closeAt) continue;
      const {record}=await payload(release);
      const tree=f.snapshot(record.ids);
      assert.deepEqual(record,{ids:tree.ids});
      assert.equal(release.tag_name,prefix+tree.listHash);
      ids.push(...tree.ids);
      assert(ids.length<=100000);
    }
    if(releases.length<100) break;
  }
  return ids;
}
async function parameters(id) {
  validId(id);
  assert.equal((await json(api)).id,registryId);
  const saved=await read(id,'plan');
  const plan=saved.record;
  f.planTuple(plan);
  assert.equal(plan.drawId,id);
  assert(saved.at<plan.closeAt);
  return {plan,opened:saved.at,planDigest:saved.digest};
}
async function frozen(id) {
  const {plan,opened,planDigest}=await parameters(id);
  const saved=await read(id,'snapshot');
  assert(saved.at>=plan.closeAt && saved.at<f.genesis+(plan.round-1)*3000,'missed snapshot window');
  const tree=f.snapshot(await acceptedIds(id,opened,plan.closeAt));
  assert.deepEqual(saved.record,{planDigest,ids:tree.ids,listHash:tree.listHash,merkleRoot:tree.root});
  return {plan,tree,snapshotDigest:saved.digest};
}
async function verifyRegistry(id, downloadedRecord) {
  const {plan,tree,snapshotDigest}=await frozen(id);
  const saved=await read(id,'result');
  if(downloadedRecord !== undefined) assert.deepEqual(downloadedRecord,saved.record,'downloaded bundle differs from public record');
  const {beacon,seed,result}=saved.record;
  assert(saved.at>=f.genesis+(plan.round-1)*3000);
  const expected=await f.outcome(plan,tree.ids,seed,beacon);
  assert.deepEqual(saved.record,{plan,snapshotDigest,ids:tree.ids,seed,beacon,result:expected});
  return {drawId:id,publishedAt:new Date(saved.at).toISOString(),result,sourceCommit:plan.sourceCommit,imageDigest:plan.imageDigest};
}
function publish(id,stage,record) {
  assert.equal(process.env.GITHUB_REPOSITORY?.toLowerCase(),repo.toLowerCase());
  assert.equal(process.env.GITHUB_REF,'refs/heads/main');
  assert.equal(process.env.GITHUB_REF_PROTECTED,'true');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'draw-record-'));
  try {
    const file=path.join(dir,'record.json');
    fs.writeFileSync(file,JSON.stringify(record));
    const assets=[file];
    if(stage==='result'){
      const archive=path.join(dir,'draw-'+id+'-verification-bundle.zip');
      execFileSync('zip',['-q',archive,'record.json'],{cwd:dir});
      assets.push(archive);
    }
    execFileSync('gh',['release','create',tag(id,stage),...assets,'--repo',repo,'--target',process.env.GITHUB_SHA,
      '--title',tag(id,stage),'--notes','Public verification record'],{stdio:'inherit'});
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
function getSeed(id) {
  const key=process.env.DRAW_SEED_KEY;
  assert(typeof key==='string' && /^[a-f0-9]{64}$/.test(key),'missing seed key');
  return createHmac('sha256',Buffer.from(key,'hex')).update(f.encoded([f.version,registryId,id])).digest('hex');
}
async function operate(stage,id) {
  validId(id);
  assert.equal((await json(api)).id,registryId);
  // Each published record must independently pass its immutable-release check.
  if(stage==='plan'){
    const closeAt=Date.parse(process.env.CLOSE_AT);
    assert(closeAt>Date.now()+300000,'registration window too short');
    const plan={algorithm:f.version,drawId:id,provider:f.chain.hash,round:f.roundFor(closeAt),closeAt,
      winnerCount:Number(process.env.WINNER_COUNT),commitment:f.hash(Buffer.from(getSeed(id),'hex')),
      sourceCommit:process.env.GITHUB_SHA,imageDigest:process.env.IMAGE_DIGEST};
    f.planTuple(plan);
    publish(id,'plan',plan);
    await parameters(id);
    return;
  }
  const {plan,opened,planDigest}=await parameters(id);
  assert.equal(process.env.GITHUB_SHA,plan.sourceCommit,'draw requires original implementation');
  assert.equal(process.env.IMAGE_DIGEST,plan.imageDigest);
  if(stage==='register'){
    assert(Date.now()<plan.closeAt);
    const {ids,listHash}=f.snapshot(JSON.parse(process.env.PUBLIC_IDS));
    const accepted=await acceptedIds(id,opened,plan.closeAt);
    f.snapshot([...accepted,...ids]);
    publish(id,'batch.'+listHash,{ids});
    const saved=await read(id,'batch.'+listHash);
    assert(saved.at<plan.closeAt,'late registration');
  } else if(stage==='snapshot'){
    assert(Date.now()>=plan.closeAt && Date.now()<f.genesis+(plan.round-1)*3000);
    const tree=f.snapshot(await acceptedIds(id,opened,plan.closeAt));
    assert(tree.ids.length>=plan.winnerCount);
    publish(id,'snapshot',{planDigest,ids:tree.ids,listHash:tree.listHash,merkleRoot:tree.root});
    await frozen(id);
  } else if(stage==='result'){
    const {tree,snapshotDigest}=await frozen(id);
    const raw=await json('https://api.drand.sh/'+f.chain.hash+'/public/'+plan.round);
    const beacon={round:raw.round,randomness:raw.randomness,signature:raw.signature};
    const seed=getSeed(id);
    const result=await f.outcome(plan,tree.ids,seed,beacon);
    publish(id,'result',{plan,snapshotDigest,ids:tree.ids,seed,beacon,result});
    await verifyRegistry(id);
  } else throw Error('unknown stage');
}
if(require.main===module) operate(process.argv[2],process.argv[3]).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={verifyRegistry,frozen,repo,registryId,json,payload};
