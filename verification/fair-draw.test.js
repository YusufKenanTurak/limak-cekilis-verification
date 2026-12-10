'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {generateKeyPairSync,sign,randomBytes} = require('node:crypto');
const f = require('./fair-draw');
const beacon = {round:1000000,randomness:'b22aad4794f7451896f7a371aa46106fd84d919f3f569acd5b2fddf1d1440af3',signature:'83ad29e4c409f9470fc2ef02f90214df49e02b441a1a241a82d622d9f608ef98fd8b11a029f1bee9d9e83b45088abe72'};
const seed = '00'.repeat(32), ids = ['11','22','33'].map(x=>x.repeat(16));
const at = f.genesis + (beacon.round-1)*3000;
const plan = {drawId:'vector',algorithm:f.version,provider:f.chain.hash,round:beacon.round,closeAt:at-300000,
  winnerCount:2,commitment:f.hash(Buffer.from(seed,'hex')),sourceCommit:'1'.repeat(40),imageDigest:'sha256:'+'2'.repeat(64)};
test('quicknet known-answer and offline independent checkpoints',async()=>{
  const result = await f.outcome(plan,ids,seed,beacon);
  assert.deepEqual(result.indexes,[1,2]);
  const {calculate}=require('./browser-check');
  assert.deepEqual(await calculate({plan,ids,seed,beacon,result}),result.winners);
  await assert.rejects(calculate({plan,ids,seed,beacon,result:{...result,winners:[]}}));
  const key = generateKeyPairSync('ed25519');
  const pub = key.publicKey.export({type:'spki',format:'pem'});
  const planHash = f.hash(f.encoded(f.planTuple(plan)));
  function receipt(kind,digest,at) {
    return {at,signature:sign(null,f.encoded([f.version,kind,'vector',digest,at]),key.privateKey).toString('hex')};
  }
  const receipts = {
    plan:receipt('plan',planHash,plan.closeAt-1),
    snapshot:receipt('snapshot',f.hash(f.encoded([planHash,result.listHash,result.merkleRoot,3])),plan.closeAt),
    result:receipt('result',f.hash(f.encoded([planHash,result.listHash,seed,beacon.signature,result.indexes,at])),at)
  };
  const bundle = {plan,ids,seed,beacon,receipts,result,publishedAt:at};
  assert.deepEqual(await f.verifyBundle(bundle,pub,'vector'),result);
  for (const mutate of [
    b=>{b.seed='11'.repeat(32)},b=>{b.ids[0]='00'.repeat(16)},b=>{b.result.indexes.reverse()},
    b=>{b.beacon.signature='00'.repeat(48)},b=>{b.beacon.round++},b=>{b.plan.sourceCommit='0'.repeat(40)},
    b=>{b.receipts.snapshot.at=at},b=>{b.receipts.plan.at=b.plan.closeAt}
  ]) {
    const altered = structuredClone(bundle);
    mutate(altered);
    await assert.rejects(f.verifyBundle(altered,pub,'vector'));
  }
});
test('generated participant sets preserve canonical order and membership',()=>{
  for(let count=1; count<=65; count++) {
    const ids=Array.from({length:count},()=>randomBytes(16).toString('hex'));
    const tree=f.snapshot(ids);
    assert.equal(f.snapshot(ids.reverse()).root,tree.root);
    for(const [index,id] of tree.ids.entries()){
      const path=f.proof(tree,index);
      assert(f.member(id,index,path,tree.root,count));
      assert(!f.member('00'.repeat(16),index,path,tree.root,count));
    }
    assert.throws(()=>f.snapshot([...ids,ids[0]]));
  }
});
test('rejection boundary discards incomplete range before reduction',()=>{
  for (let bound=2; bound<1000; bound++) {
    const limit=2**32-(2**32%bound);
    assert.equal(limit%bound,0);
    const words=limit===2**32?[limit-1]:[limit,2**32-1,limit-1];
    assert.equal(f.uniform(bound,()=>words.shift()),bound-1);
    assert.equal(words.length,0);
  }
});
