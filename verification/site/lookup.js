'use strict';
document.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  const id=document.getElementById('id').value;
  const output=document.querySelector('output');
  output.textContent='Kayıt aranıyor…';
  try {
    const response=await fetch('https://api.github.com/repos/YusufKenanTurak/limak-cekilis-verification/releases/tags/draw.'+encodeURIComponent(id)+'.result');
    if(response.status===404){output.textContent='Bu kimlikle yayımlanmış bir sonuç bulunamadı.';return;}
    if(!response.ok) throw Error();
    const record=await response.json();
    if (!record.immutable) throw Error();
    const asset=record.assets.find(item=>item.name==='draw-'+id+'-verification-bundle.zip');
    if(!asset || !asset.browser_download_url.startsWith('https://github.com/YusufKenanTurak/limak-cekilis-verification/releases/download/')) throw Error();
    const link=document.createElement('a');
    link.href=asset.browser_download_url;
    link.textContent='Doğrulama paketini indir';
    const command=document.createElement('code');
    command.textContent='npm run verify:draw -- --draw-id='+id;
    output.replaceChildren(link,document.createElement('br'),command);
  } catch {output.textContent='Genel kayıt okunamadı. Daha sonra tekrar deneyin.';}
});
