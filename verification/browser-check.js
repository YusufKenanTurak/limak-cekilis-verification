'use strict';
const {Buffer}=require('buffer');
const {fetchBeacon}=require('drand-client');
// drand-client encodes round numbers with the Node Buffer interface.
globalThis.Buffer ??= Buffer;
const publicKey='83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a';
const quicknet='52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const utf8=value=>new TextEncoder().encode(JSON.stringify(value));
const sha=async bytes=>Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
function check(ok){if(!ok) throw Error('Paket doğrulanamadı.');}
async function calculate(record){
  const {plan,ids,seed,beacon,result}=record;
  check(plan.algorithm==='draw-algorithm-v1' && plan.provider===quicknet);
  check(typeof plan.drawId==='string' && /^[a-z0-9-]{1,48}$/.test(plan.drawId));
  check(Number.isSafeInteger(plan.closeAt) && plan.round===Math.ceil((plan.closeAt+300000-1692803367000)/3000)+1);
  check(/^[0-9a-f]{40}$/.test(plan.sourceCommit) && /^sha256:[0-9a-f]{64}$/.test(plan.imageDigest));
  check(/^[0-9a-f]{64}$/.test(seed) && await sha(Buffer.from(seed,'hex'))===plan.commitment);
  check(Array.isArray(ids) && ids.length>0 && ids.length<=100000 && ids.length===result.participantCount);
  check(ids.every((v,i)=>typeof v==='string' && /^[a-f0-9]{32}$/.test(v) && (!i || ids[i-1]<v)));
  check(await sha(utf8(ids))===result.listHash);
  let nodes=await Promise.all(ids.map(id=>sha(Buffer.from('00'+id,'hex'))));
  while(nodes.length>1){
    const next=[];
    for(let i=0;i<nodes.length;i+=2) next.push(sha(Buffer.from('01'+nodes[i]+(nodes[i+1]??nodes[i]),'hex')));
    nodes=await Promise.all(next);
  }
  check(nodes[0]===result.merkleRoot);
  await fetchBeacon({options:{disableBeaconVerification:false},get:async()=>beacon,
    chain:()=>({info:async()=>({public_key:publicKey,schemeID:'bls-unchained-g1-rfc9380'})})},plan.round);
  const tuple=[plan.algorithm,plan.drawId,plan.provider,plan.round,plan.closeAt,plan.winnerCount,plan.commitment,plan.sourceCommit,plan.imageDigest];
  const keyBytes=Buffer.from(await sha(utf8([tuple,result.listHash,seed,beacon.randomness])),'hex');
  const key=await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const indexes=ids.map((_,index)=>index);
  check(Number.isInteger(plan.winnerCount) && plan.winnerCount>0 && plan.winnerCount<=ids.length);
  let counter=0n;
  for(let i=0;i<plan.winnerCount;i++){
    const n=ids.length-i,limit=2**32-(2**32%n);
    let word;
    do {
      const block=new DataView(new ArrayBuffer(8));
      block.setBigUint64(0,counter++);
      word=new DataView(await crypto.subtle.sign('HMAC',key,block)).getUint32(0);
    } while(word>=limit);
    const j=i+word%n;
    [indexes[i],indexes[j]]=[indexes[j],indexes[i]];
  }
  const selected=indexes.slice(0,plan.winnerCount), winners=selected.map(i=>ids[i]);
  check(JSON.stringify(selected)===JSON.stringify(result.indexes) && JSON.stringify(winners)===JSON.stringify(result.winners));
  return winners;
}
if(typeof document!=='undefined') document.getElementById('record').addEventListener('change',async event=>{
  const file=event.target.files[0], output=document.getElementById('checked');
  output.textContent='Hesaplanıyor…';
  try {
    check(file && file.size<=12*1024*1024);
    const winners=await calculate(JSON.parse(await file.text()));
    output.textContent='Liste özeti, Merkle kökü, seed, drand imzası ve kazanan sırası doğrulandı. Kazanan kodları: '+winners.join(', ')+'. Yayın zamanlarını ve imaj imzasını da doğrulamak için bağımsız CLI komutunu çalıştırın.';
  } catch {output.textContent='Dosya doğrulanamadı.';}
});
module.exports={calculate};
