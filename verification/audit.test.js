'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const draw = require('./public-draw');

const read = name => fs.readFileSync(name, 'utf8');

test('Kazanan seçen kaynaklarda yerel rastgele sayı yoktur', () => {
  for (const name of ['public-draw.js', 'draw-session.js', 'roster.js', 'excel-list.js', 'ledger.js', 'raffle-browser.js', 'text.js']) {
    const source = read(name);
    assert.equal(source.includes('Math.random'), false, name);
    assert.equal(source.includes('crypto.getRandomValues'), false, name);
  }
  const page = read('raffle-browser.js');
  assert.match(page, /createSession\(/);
  assert.match(page, /fetchBeacon\(/);
  assert.match(page, /disableBeaconVerification:\s*false/);
  assert.doesNotMatch(page, /disableBeaconVerification:\s*true/);
  assert.match(read('draw-session.js'), /winnersFromBeacon\(/);
  assert.match(read('Dockerfile'), /public-draw\.js/);
  assert.match(read('Dockerfile'), /raffle-browser\.js/);
});

test('Sahne tur beklemez ve kilit istemez', () => {
  const html = read('site/index.html');
  assert.equal(html.includes('Listeyi kilitle'), false);
  assert.equal(html.includes('Tur bekleniyor'), false);
  assert.match(html, /SAHNEYE GEÇ/);
  assert.match(html, /kanit\.html/);
  assert.match(html, /\.prize-head,\s*\.product-row \{ display:grid; grid-template-columns:32px minmax\(0,1fr\) 72px 32px/);
  const page = read('raffle-browser.js');
  assert.match(page, /function goTo\(index, intro\)/);
  assert.match(page, /chip\.onclick = \(\) => pick\(index\)/);
  assert.match(page, /function pick\(index\)/);
  assert.match(page, /Spa Keyfi Çekilişi/);
  assert.match(page, /iPhone 17/);
  assert.match(page, /winners\[next\]\.label/);
  assert.equal(page.includes('Liste özeti '), false);
  assert.match(page, /kişiden 1 kişi açılacak/);
  assert.doesNotMatch(page, /kişi çekilişte\./);
  assert.doesNotMatch(page, /while \(\(opened\[cur\]/);
  assert.match(page, /Bir kişi bir ödül alır/);
  assert.match(read('public-draw.js'), /new Set\(labels\)\.size !== labels\.length/);
  assert.match(page, /for \(let index = 0; index < total; index\+\+\) if \(!prizeDone\(index\)\) return index/);
  assert.doesNotMatch(page, /done \+= 1/);
  assert.doesNotMatch(page, /index = cur \+ 1/);
  assert.match(page, /odul-gorselleri\/01-iphone-17-1080\.mp4/);
  assert.match(page, /odul-gorselleri\/02-ipad\.mp4/);
  assert.match(page, /odul-gorselleri\/05-dyson\.mp4/);
  assert.match(page, /ar: '646\/1080', bg: '#fff'/);
  assert.match(page, /ar: '1\/1', bg: '#fff'/);
  assert.match(page, /ar: '1098\/618'/);
  assert.match(html, /\.pr\.filmMode \.stagep \{ aspect-ratio:16\/9/);
  assert.match(html, /\.pr\.appleMode \{ background:var\(--bg,#fff\)/);
  for (const name of ['01-iphone-17-1080.mp4', '01-iphone-duo.mp4', '02-ipad.mp4', '02-ipad.svg', '03-airpods.mp4', '03-airpods.png', '04-kahve.mp4', '04-kahve.png', '05-dyson.mp4', '05-macbook.png', '06-kulaklik.png', '07-spa.jpg', '08-otel.jpg', '09-ps5.png', '10-cek.svg', '11-yarim-altin.png']) {
    assert.equal(fs.existsSync('site/odul-gorselleri/' + name), true, name);
  }
  assert.match(page, /07-spa\.jpg/);
  assert.match(page, /11-yarim-altin\.png/);
  assert.match(page, /05-macbook\.png/);
  assert.match(html, /id="prShine"/);
  assert.match(html, /perde-acilis-1080\.mp4/);
  assert.match(html, /id="perde"/);
  assert.match(html, /id="pr"/);
  assert.match(html, /id="cel"/);
  assert.match(page, /row\.append\(mark, input, document\.createElement\('span'\), drop\)/);
  assert.match(html, /\.strip \{ display:flex; width:100%; gap:\.35vw; overflow:hidden/);
  assert.match(html, /#addPrize \{ margin-top:20px/);
  assert.match(page, /targetRound\(/);
  assert.match(page, /localStorage\.setItem\(LEDGER/);
  assert.match(page, /kayitlar\/index\.json/);
  assert.equal(page.includes('return verifiedBeacon(body.round)'), false);
  assert.match(page, /clearResults'\)\.onclick = \(\) => \{ session = null/);
  assert.doesNotMatch(page, /removeItem\(LEDGER\)/);
});

test('Kanıt sayfası çalışan fonksiyonun kimliğini taşır', () => {
  const page = read('site/kanit.html');
  assert.match(page, new RegExp(draw.VERSION));
  assert.match(page, new RegExp(draw.CHAIN));
  assert.match(page, new RegExp(draw.SCHEME));
  assert.match(page, /winnersFromBeacon/);
  assert.match(page, /verification\/public-draw\.js/);
  assert.match(page, /katılımcı olarak yüklenen/);
  assert.match(page, /bir sonraki tur/);
  assert.match(page, /kayitlar\/index\.json/);
  assert.match(page, /Sayfa yenilenince kayıt tarayıcıda durur/);
  assert.equal(page.includes('yayımlanmış son drand turunu alır'), false);
});
