'use strict';
const { createHash, randomBytes, createHmac, verify, createPublicKey } = require('node:crypto');
const { fetchBeacon } = require('drand-client');
const assert = require('node:assert/strict');
const version = 'draw-algorithm-v1';
const genesis = 1692803367000;
const chain = Object.freeze({
  hash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  public_key: '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  schemeID: 'bls-unchained-g1-rfc9380'
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const encoded = tuple => Buffer.from(JSON.stringify(tuple), 'utf8');
function hex(value, length) {
  assert(typeof value === 'string' && value.length === length && /^[a-f0-9]+$/.test(value), 'invalid hex');
  return Buffer.from(value, 'hex');
}
function roundFor(closeAt) {
  assert(Number.isSafeInteger(closeAt) && closeAt > genesis && closeAt < 8640000000000000);
  return Math.ceil((closeAt + 300000 - genesis) / 3000) + 1;
}
function planTuple(p) {
  assert.equal(p.algorithm, version);
  assert.equal(p.provider, chain.hash);
  assert(typeof p.drawId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(p.drawId));
  assert(Number.isSafeInteger(p.winnerCount) && p.winnerCount > 0);
  assert.equal(p.round, roundFor(p.closeAt));
  hex(p.commitment, 64);
  hex(p.sourceCommit, 40);
  assert(/^sha256:[a-f0-9]{64}$/.test(p.imageDigest));
  return [version, p.drawId, p.provider, p.round, p.closeAt, p.winnerCount, p.commitment, p.sourceCommit, p.imageDigest];
}
function prepare(drawId, closeAt, winnerCount, sourceCommit, imageDigest) {
  assert(closeAt > Date.now(), 'registration already closed');
  const seed = randomBytes(32);
  const plan = {algorithm:version, drawId, provider:chain.hash, round:roundFor(closeAt), closeAt, winnerCount,
    commitment:hash(seed), sourceCommit, imageDigest};
  planTuple(plan);
  return {plan, seed:seed.toString('hex')};
}
const parent = (left, right) => hash(Buffer.concat([Buffer.from([1]), hex(left,64), hex(right,64)]));
function snapshot(values) {
  assert(Array.isArray(values) && values.length > 0 && values.length <= 100000);
  const ids = values.map(id => { hex(id, 32); return id; }).sort();
  assert.equal(new Set(ids).size, ids.length, 'duplicate participant');
  const levels = [ids.map(id => hash(Buffer.concat([Buffer.from([0]),hex(id,32)])))];
  while (levels.at(-1).length > 1) {
    const row = levels.at(-1), next = [];
    for (let i=0; i<row.length; i+=2) next.push(parent(row[i], row[i+1] ?? row[i]));
    levels.push(next);
  }
  return {ids, listHash:hash(encoded(ids)), root:levels.at(-1)[0], levels};
}
function proof(tree, index) {
  assert(Number.isSafeInteger(index) && index>=0 && index<tree.ids.length);
  return tree.levels.slice(0,-1).map(row => {
    const sibling = row[index ^ 1] ?? row[index];
    index = Math.floor(index/2);
    return sibling;
  });
}
function member(id, index, siblings, root, count) {
  if (!Number.isSafeInteger(count) || count<1 || count>100000 || !Number.isSafeInteger(index) ||
      index<0 || index>=count || siblings.length!==Math.ceil(Math.log2(count))) return false;
  let node = hash(Buffer.concat([Buffer.from([0]), hex(id,32)]));
  for (const other of siblings) {
    if ((index ^ 1) >= count && other !== node) return false;
    node = index%2 ? parent(other,node) : parent(node,other);
    index = Math.floor(index/2);
    count = Math.ceil(count/2);
  }
  return node === root;
}
function uniform(bound, next) {
  assert(Number.isInteger(bound) && bound>=1 && bound<=100000);
  const limit = 2**32 - (2**32 % bound);
  let value;
  do { value = next(); } while (value >= limit);
  return value % bound;
}
async function outcome(plan, ids, seed, beacon) {
  const tuple = planTuple(plan);
  assert.equal(hash(hex(seed,64)), plan.commitment, 'seed commitment mismatch');
  const tree = snapshot(ids);
  assert.deepEqual(ids, tree.ids, 'snapshot order');
  assert(plan.winnerCount <= ids.length);
  hex(beacon.signature,96);
  hex(beacon.randomness,64);
  await fetchBeacon({options:{disableBeaconVerification:false}, chain:()=>({info:async()=>chain}), get:async()=>beacon}, plan.round);
  const key = Buffer.from(hash(encoded([tuple,tree.listHash,seed,beacon.randomness])), 'hex');
  let counter = 0;
  const next = () => {
    const block = Buffer.alloc(8);
    block.writeBigUInt64BE(BigInt(counter++));
    return createHmac('sha256',key).update(block).digest().readUInt32BE();
  };
  const pool = ids.map((_,i)=>i);
  for (let i=0; i<plan.winnerCount; i++) {
    const j = i + uniform(pool.length-i,next);
    [pool[i],pool[j]] = [pool[j],pool[i]];
  }
  const indexes = pool.slice(0,plan.winnerCount);
  return {participantCount:ids.length, listHash:tree.listHash, merkleRoot:tree.root, indexes, winners:indexes.map(i=>ids[i])};
}
function checkpoint(key, receipt, kind, drawId, digest, min, max) {
  const publicKey = createPublicKey(key);
  assert.equal(publicKey.asymmetricKeyType,'ed25519');
  const {at,signature} = receipt;
  assert(Number.isSafeInteger(at) && at>=min && at<max, 'checkpoint outside protocol window');
  assert(verify(null,encoded([version,kind,drawId,digest,at]), publicKey,hex(signature,128)), 'invalid witness receipt');
}
async function verifyBundle(bundle, witnessKey, expectedId) {
  const {plan, ids, seed, beacon, receipts, result, publishedAt} = bundle;
  assert.equal(plan.drawId,expectedId);
  const planHash = hash(encoded(planTuple(plan)));
  checkpoint(witnessKey,receipts.plan,'plan',expectedId,planHash,0,plan.closeAt);
  const computed = await outcome(plan,ids,seed,beacon);
  const roundAt = genesis + (plan.round-1)*3000;
  checkpoint(witnessKey,receipts.snapshot,'snapshot',expectedId,hash(encoded([planHash,computed.listHash,computed.merkleRoot,ids.length])),plan.closeAt,roundAt);
  assert.deepEqual(result,computed);
  assert(Number.isSafeInteger(publishedAt) && publishedAt>=roundAt && publishedAt<=Date.now());
  checkpoint(witnessKey,receipts.result,'result',expectedId,hash(encoded([planHash,computed.listHash,seed,beacon.signature,computed.indexes,publishedAt])),publishedAt,Date.now()+1);
  return computed;
}
module.exports = {version,chain,genesis,hash,encoded,planTuple,roundFor,prepare,snapshot,proof,member,uniform,outcome,checkpoint,verifyBundle};
