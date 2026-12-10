'use strict';
const fs = require('node:fs');
const {verifyBundle,proof,member}=require('./fair-draw');
const {verifyRegistry,frozen}=require('./registry');
const {verifyProvenance}=require('./provenance');
async function main() {
  const [arg,keyFile,drawId]=process.argv.slice(2);
  if(arg?.startsWith('--draw-id=')){
    const id=arg.slice(10);
    const bundleOption=process.argv.slice(3).find(arg=>arg.startsWith('--bundle='));
    const record=bundleOption ? JSON.parse(fs.readFileSync(bundleOption.slice(9),'utf8')) : undefined;
    const report=await verifyRegistry(id,record);
    await verifyProvenance(report);
    const participant=process.argv.slice(3).find(arg=>arg.startsWith('--participant='));
    if(participant){
      const {tree}=await frozen(id);
      const token=participant.slice('--participant='.length);
      const index=tree.ids.indexOf(token);
      if(index<0) throw Error('participant absent');
      const siblings=proof(tree,index);
      report.membership={index,siblings,root:tree.root,verified:member(token,index,siblings,tree.root,tree.ids.length)};
    }
    console.log(JSON.stringify({...report,drawVerified:true,buildProvenanceVerified:true}));
    return;
  }
  if(!drawId) throw Error('Usage: --draw-id=ID [--participant=TOKEN] or signed-bundle.json trusted-witness.pub expected-id');
  const result=await verifyBundle(JSON.parse(fs.readFileSync(arg,'utf8')),fs.readFileSync(keyFile),drawId);
  console.log(JSON.stringify({drawId,drawVerified:true,buildProvenanceVerified:false,...result}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
