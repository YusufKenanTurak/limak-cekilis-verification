'use strict';
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const assert=require('node:assert/strict');
const {hash}=require('./fair-draw');
const {repo}=require('./registry');
async function verifyProvenance(report) {
  assert(/^[0-9a-f]{40}$/.test(report.sourceCommit));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'draw-attest-'));
  try {
    const url='https://github.com/'+repo+'/releases/download/build-'+report.sourceCommit+'/manifest.json';
    const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
    assert(response.ok);
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal('sha256:'+hash(bytes),report.imageDigest);
    const filename=path.join(dir,'manifest.json');
    fs.writeFileSync(filename,bytes);
    execFileSync('gh',['attestation','verify',filename,'--repo',repo,'--signer-workflow',repo+'/.github/workflows/publish.yml',
      '--source-digest',report.sourceCommit,'--source-ref','refs/heads/main','--deny-self-hosted-runners'],{stdio:['ignore','ignore','inherit']});
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports={verifyProvenance};
