'use strict';
const fs = require('node:fs');
const {verifyBundle,proof,member}=require('./fair-draw');
const {verifyRegistry,frozen,repo}=require('./registry');
const {verifyProvenance}=require('./provenance');
async function main() {
  const [arg,keyFile,drawId]=process.argv.slice(2);
  if(arg?.startsWith('--draw-id=')){
    const id=arg.slice(10);
    const report=await verifyRegistry(id);
    await verifyProvenance(report);
    if(keyFile?.startsWith('--participant=')){
      const {tree}=await frozen(id);
      const token=keyFile.slice('--participant='.length);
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
