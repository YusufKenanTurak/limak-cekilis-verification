'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const draw = require('./public-draw');

const read = name => fs.readFileSync(name, 'utf8');

test('Kazanan seçen kaynaklarda yerel rastgele sayı yoktur', () => {
  for (const name of ['public-draw.js', 'draw-session.js', 'roster.js', 'excel-list.js', 'raffle-browser.js', 'text.js']) {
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
});

test('Kanıt sayfası çalışan fonksiyonun kimliğini taşır', () => {
  const page = read('site/kanit.html');
  assert.match(page, new RegExp(draw.VERSION));
  assert.match(page, new RegExp(draw.CHAIN));
  assert.match(page, new RegExp(draw.SCHEME));
  assert.match(page, /winnersFromBeacon/);
  assert.match(page, /verification\/public-draw\.js/);
});
