'use strict';
const { Buffer } = require('buffer');
const { fetchBeacon } = require('drand-client');
const draw = require('./public-draw');
globalThis.Buffer ??= Buffer;

const DEFAULT_PRIZES = [
  ['iPhone Duo Çekilişi', 'iPhone Duo'],
  ['iPad Air Çekilişi', 'iPad Air'],
  ['AirPods Pro Çekilişi', 'AirPods Pro'],
  ['Kahve Makinesi Çekilişi', 'Philips 5500 Tam Otomatik Kahve Makinesi'],
  ['MacBook Air Çekilişi', 'MacBook Air'],
  ['Oyuncu Kulaklığı Çekilişi', 'SteelSeries Arctis Nova Pro Oyuncu Kulaklığı'],
  ['Masaj Keyfi Çekilişi', 'Spa & Masaj Paketi'],
  ['Limak Ambassadore Otel Tatili Çekilişi', 'Limak Ambassadore Otel 2 Gece Konaklama'],
  ['PlayStation 5 Çekilişi', 'PlayStation 5'],
  ['Alışveriş Çeki Çekilişi', '20.000 TL Alışveriş Çeki']
].map(([title, prize]) => ({ title, prize, count: 1 }));
const STORE = 'limak-public-draw-v2';
const IDLE_SPEED = 7;
const DRAW_SPEED = 32;
const LAND_MS = 4500;

async function officialBeacon(round) {
  const response = await fetch('https://api.drand.sh/' + draw.CHAIN + '/public/' + round);
  if (!response.ok) throw Error('Tur henüz açıklanmadı.');
  const body = await response.json();
  const beacon = await fetchBeacon({
    options: { disableBeaconVerification: false },
    get: async () => body,
    chain: () => ({ info: async () => ({ public_key: draw.PUBLIC_KEY, schemeID: 'bls-unchained-g1-rfc9380' }) })
  }, round);
  if (beacon.round !== round || !/^[0-9a-f]{64}$/.test(beacon.randomness)) throw Error('Drand imzası doğrulanamadı.');
  return { round: beacon.round, randomness: beacon.randomness };
}

function peopleFromText(text) {
  return text.split(/\r?\n/).map(line => {
    const row = line.trim();
    if (!row) return '';
    if (!/[;,]/.test(row)) return row;
    const cells = row.split(/[;,]/).map(cell => cell.trim().replace(/^"|"$/g, ''));
    if (/^(ad|isim|name)$/i.test(cells[0])) return '';
    return cells.length > 1 && cells[1] && !/^soyad$/i.test(cells[1]) ? (cells[0] + ' ' + cells[1]).trim() : cells[0];
  }).filter(Boolean);
}

function boot() {
  const $ = id => document.getElementById(id);
  let prizes = DEFAULT_PRIZES.map(prize => ({ ...prize }));
  let record = null;
  let results = null;
  let cur = 0;
  let revealed = 0;
  let phase = 'prep';
  let revealing = false;
  let names = [' '];
  let pos = 0;
  let speed = 0;
  let targetSpeed = 0;
  let landing = null;
  const reel = $('reel');
  const items = Array.from({ length: 7 }, () => { const el = document.createElement('div'); el.className = 'item'; reel.appendChild(el); return el; });
  let reelH = 0;
  let itemH = 0;
  const parts = [];
  let fxOn = false;
  let fxLast = 0;
  const canvas = $('fx');
  const context = canvas.getContext('2d');

  function clock(ms) {
    return new Date(ms).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function say(text, kind) {
    $('lockNote').className = 'note' + (kind ? ' ' + kind : '');
    $('lockNote').textContent = text;
  }
  function readPrizes() {
    $('prizes').querySelectorAll('.product').forEach(input => { prizes[input.dataset.i].prize = input.value; });
    $('prizes').querySelectorAll('.title').forEach(input => { prizes[input.dataset.i].title = input.value; });
    $('prizes').querySelectorAll('.count').forEach(input => { prizes[input.dataset.i].count = Number(input.value); });
    return prizes.filter(prize => prize.title.trim() && prize.prize.trim());
  }
  function renderPrizes() {
    $('prizes').replaceChildren();
    prizes.forEach((prize, index) => {
      const row = document.createElement('div');
      row.className = 'prize-row';
      const no = document.createElement('div');
      no.className = 'no';
      no.textContent = String(index + 1);
      const product = document.createElement('input');
      product.className = 'in product';
      product.dataset.i = String(index);
      product.value = prize.prize;
      const title = document.createElement('input');
      title.className = 'in title';
      title.dataset.i = String(index);
      title.value = prize.title;
      const count = document.createElement('input');
      count.className = 'in count';
      count.type = 'number';
      count.min = '1';
      count.max = '20';
      count.dataset.i = String(index);
      count.value = String(prize.count);
      const remove = document.createElement('button');
      remove.className = 'x';
      remove.type = 'button';
      remove.dataset.i = String(index);
      remove.textContent = '✕';
      row.append(no, product, title, count, remove);
      $('prizes').appendChild(row);
    });
  }
  function paintCount() {
    $('pcount').textContent = String(peopleFromText($('names').value).length);
  }
  function download(value) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    link.download = 'limak-cekilis-kilit.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  }
  function remember() {
    try { sessionStorage.setItem(STORE, JSON.stringify(record)); } catch {}
  }
  function setLocked(locked) {
    $('names').disabled = locked;
    $('prizes').querySelectorAll('input,button').forEach(el => { el.disabled = locked; });
    $('addPrize').disabled = locked;
    $('peopleFile').disabled = locked;
    $('clearPeople').disabled = locked;
    $('resetPrizes').disabled = locked;
    $('lockBtn').disabled = locked;
    $('fresh').hidden = !locked;
    $('resume').hidden = !locked;
  }
  function measure() {
    reelH = reel.clientHeight;
    itemH = items[0].offsetHeight || reelH / 3;
  }
  function renderReel() {
    if (!reelH) measure();
    const height = reelH;
    const row = itemH;
    const base = Math.floor(pos);
    const frac = pos - base;
    items.forEach((el, index) => {
      const off = index - 3;
      const name = names[((base + off) % names.length + names.length) % names.length];
      const dist = Math.abs(off - frac);
      if (el.textContent !== name) el.textContent = name;
      el.style.transform = 'translate3d(0,' + (height / 2 - row / 2 + (off - frac) * row).toFixed(2) + 'px,0) scale(' + (1 - Math.min(dist, 2) * .14).toFixed(4) + ')';
      el.style.opacity = Math.max(0, 1 - dist * .38).toFixed(3);
      el.classList.toggle('mid', off === 0 && frac < .01);
    });
  }
  function landOn(name) {
    return new Promise(resolve => {
      let index = names.indexOf(name);
      if (index < 0) { names = names.concat(name); index = names.length - 1; }
      const count = names.length;
      const to = Math.ceil(pos + Math.max(speed, 10) * (LAND_MS / 1000) / 3);
      const slot = ((to % count) + count) % count;
      if (slot !== index) { const copy = names.slice(); [copy[slot], copy[index]] = [copy[index], copy[slot]]; names = copy; }
      landing = { from: pos, to, start: performance.now(), dur: LAND_MS, resolve };
    });
  }
  function addCard(name, number, many) {
    const card = document.createElement('div');
    card.className = 'card';
    const no = document.createElement('div');
    no.className = 'no';
    no.textContent = many ? number + '. KAZANAN' : 'KAZANAN';
    const nm = document.createElement('div');
    nm.className = 'nm';
    nm.textContent = name;
    card.append(no, nm);
    $('winners').appendChild(card);
  }
  function shownWinners(index) {
    if (!results || !results[index]) return [];
    if (index < cur) return results[index].winners;
    if (index === cur) return results[index].winners.slice(0, revealed);
    return [];
  }
  function renderStrip() {
    $('strip').replaceChildren();
    record.prizes.forEach((prize, index) => {
      const chip = document.createElement('div');
      chip.className = 'chip' + (index === cur ? ' cur' : '');
      const n = document.createElement('div');
      n.className = 'n';
      n.textContent = String(index + 1);
      const t = document.createElement('div');
      t.className = 't';
      t.textContent = prize.title;
      const w = document.createElement('div');
      w.className = 'w';
      w.textContent = shownWinners(index).join(', ');
      chip.append(n, t, w);
      $('strip').appendChild(chip);
    });
  }
  function updateButton() {
    const left = record.roundAt - Date.now();
    const button = $('go');
    button.classList.toggle('next', phase === 'result');
    if (revealing) { button.disabled = true; button.textContent = 'ÇEKİLİŞ'; return; }
    if (left > 0) {
      phase = 'wait';
      const total = Math.ceil(left / 1000);
      const next = Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
      button.disabled = true;
      if (button.textContent !== next) button.textContent = next;
      if ($('label').textContent !== 'Tur bekleniyor') $('label').textContent = 'Tur bekleniyor';
      return;
    }
    if (phase === 'wait') phase = 'idle';
    if (phase === 'result') {
      button.disabled = false;
      const next = cur < record.prizes.length - 1 ? 'SIRADAKİ ÇEKİLİŞ' : 'TÜM KAZANANLAR';
      if (button.textContent !== next) button.textContent = next;
      return;
    }
    phase = 'idle';
    button.disabled = false;
    if (button.textContent !== 'ÇEKİLİŞİ BAŞLAT') button.textContent = 'ÇEKİLİŞİ BAŞLAT';
    if (!$('label').classList.contains('pulse')) $('label').textContent = '';
  }
  function showSummary() {
    $('sumgrid').replaceChildren();
    record.prizes.forEach((prize, index) => {
      const card = document.createElement('div');
      card.className = 'sumcard';
      const n = document.createElement('div');
      n.className = 'n';
      n.textContent = 'ÇEKİLİŞ ' + (index + 1);
      const t = document.createElement('div');
      t.className = 't';
      t.textContent = prize.title;
      card.append(n, t);
      const winners = shownWinners(index);
      if (!winners.length) { const wait = document.createElement('div'); wait.className = 'w'; wait.textContent = 'Henüz çekilmedi'; card.appendChild(wait); }
      winners.forEach(name => { const row = document.createElement('div'); row.className = 'w'; row.textContent = name; card.appendChild(row); });
      $('sumgrid').appendChild(card);
    });
    $('sum').hidden = false;
  }
  function burst() {
    const ratio = devicePixelRatio || 1;
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    const colors = ['#f2c14e', '#ffe39a', '#ffffff', '#4f8cff', '#e8463a'];
    for (let i = 0; i < 180; i++) parts.push({ x: canvas.width / 2, y: canvas.height * .42, vx: (Math.random() - .5) * 22 * ratio, vy: (-Math.random() * 18 - 6) * ratio, g: .4 * ratio, s: (6 + Math.random() * 8) * ratio, r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: colors[i % 5], life: 200 });
    if (!fxOn) { fxOn = true; requestAnimationFrame(paint); }
  }
  function paint(now) {
    const step = fxLast ? Math.min(3, (now - fxLast) / 16.7) : 1;
    fxLast = now;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const bit of parts) {
      bit.vy += bit.g * step; bit.x += bit.vx * step; bit.y += bit.vy * step; bit.r += bit.vr * step; bit.life -= step;
      const c = Math.cos(bit.r); const s = Math.sin(bit.r);
      context.setTransform(c, s, -s, c, bit.x, bit.y);
      context.fillStyle = bit.c; context.globalAlpha = Math.max(0, bit.life / 50); context.fillRect(-bit.s / 2, -bit.s / 4, bit.s, bit.s / 2);
    }
    context.setTransform(1, 0, 0, 1, 0, 0); context.globalAlpha = 1;
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
    if (parts.length) requestAnimationFrame(paint); else { context.clearRect(0, 0, canvas.width, canvas.height); fxOn = false; fxLast = 0; }
  }
  function showStage() {
    $('prep').hidden = true;
    $('wrap').hidden = false;
    $('sum').hidden = true;
    measure();
    targetSpeed = phase === 'result' || revealing ? targetSpeed : IDLE_SPEED;
    renderStrip();
    updateButton();
  }
  function enterStage() {
    if (record.round !== draw.roundFor(record.closeAt) || record.roundAt !== draw.GENESIS + (record.round - 1) * 3000) throw Error('Tur zamanı tutmuyor.');
    $('names').value = record.people.map(person => person.name).join('\n');
    prizes = record.prizes.map(prize => ({ title: prize.title, prize: prize.prize, count: prize.count }));
    renderPrizes();
    paintCount();
    names = record.people.map(person => person.name);
    cur = 0; revealed = 0; results = null; phase = 'wait'; revealing = false; landing = null;
    $('winners').replaceChildren();
    $('msg').textContent = '';
    $('title').textContent = record.prizes[0].title;
    $('prize').textContent = record.prizes[0].prize;
    $('sub').textContent = 'Liste özeti ' + record.listHash + ' · tur ' + record.round + ' · ' + clock(record.roundAt);
    reel.classList.remove('landed');
    setLocked(true);
    showStage();
  }
  async function runDraw() {
    revealing = true;
    $('msg').textContent = '';
    updateButton();
    try {
      if (!results) {
        $('label').textContent = 'Tur doğrulanıyor';
        $('label').classList.add('pulse');
        const beacon = await officialBeacon(record.round);
        results = await draw.winnersFromBeacon(record, beacon);
      }
      const winners = results[cur].winners;
      const many = winners.length > 1;
      targetSpeed = DRAW_SPEED;
      while (revealed < winners.length) {
        $('label').textContent = many ? (revealed + 1) + '. kazanan' : 'Kazanan belirleniyor';
        $('label').classList.add('pulse');
        reel.classList.remove('landed');
        if (revealed) await new Promise(resolve => setTimeout(resolve, 1200));
        await landOn(winners[revealed]);
        reel.classList.add('landed');
        $('label').classList.remove('pulse');
        revealed += 1;
        addCard(winners[revealed - 1], revealed, many);
        renderStrip();
        burst();
      }
      phase = 'result';
      $('label').textContent = 'Tebrikler!';
      targetSpeed = 0;
    } catch (error) {
      phase = 'idle';
      targetSpeed = IDLE_SPEED;
      $('label').classList.remove('pulse');
      $('label').textContent = '';
      $('msg').textContent = error.message || 'Tur doğrulanamadı.';
    } finally {
      revealing = false;
      updateButton();
    }
  }

  renderPrizes();
  paintCount();
  $('names').addEventListener('input', paintCount);
  $('prizes').addEventListener('input', event => {
    const index = Number(event.target.dataset.i);
    if (event.target.classList.contains('product')) prizes[index].prize = event.target.value;
    if (event.target.classList.contains('title')) prizes[index].title = event.target.value;
    if (event.target.classList.contains('count')) prizes[index].count = Number(event.target.value);
  });
  $('prizes').addEventListener('click', event => {
    if (!event.target.classList.contains('x') || record) return;
    prizes.splice(Number(event.target.dataset.i), 1);
    renderPrizes();
  });
  $('addPrize').onclick = () => { if (record) return; prizes.push({ title: 'Yeni çekiliş', prize: 'Yeni çekiliş', count: 1 }); renderPrizes(); };
  $('resetPrizes').onclick = () => { if (record) return; prizes = DEFAULT_PRIZES.map(prize => ({ ...prize })); renderPrizes(); };
  $('clearPeople').onclick = () => { if (record) return; $('names').value = ''; paintCount(); };
  $('peopleFile').onchange = async () => {
    if (!$('peopleFile').files[0]) return;
    const incoming = peopleFromText(await $('peopleFile').files[0].text());
    $('names').value = ($('names').value.trim() ? $('names').value.replace(/\s*$/, '\n') : '') + incoming.join('\n');
    paintCount();
    $('peopleFile').value = '';
  };
  $('lockBtn').onclick = async () => {
    try {
      record = await draw.lockRecord(peopleFromText($('names').value), readPrizes(), Date.now());
      remember();
      download(record);
      say('Liste kilitlendi. Tur ' + record.round + ', ' + clock(record.roundAt) + '. Özeti salonda görünün: ' + record.listHash, 'ok');
      $('lockMeta').textContent = record.listHash.slice(0, 16);
      enterStage();
    } catch (error) { say(error.message, 'err'); }
  };
  $('file').onchange = async () => {
    try {
      const value = JSON.parse(await $('file').files[0].text());
      const people = draw.canonicalPeople(value.people.map(person => person.name));
      const prizeList = draw.canonicalPrizes(value.prizes);
      if (value.algorithm !== draw.VERSION || value.provider !== draw.CHAIN || value.round !== draw.roundFor(value.closeAt) || value.roundAt !== draw.GENESIS + (value.round - 1) * 3000 || await draw.listHash(people, prizeList) !== value.listHash) throw Error('Kilit dosyası tutmuyor.');
      record = value;
      remember();
      say('Kilit açıldı. Tur ' + record.round + ', ' + clock(record.roundAt) + '.', 'ok');
      enterStage();
    } catch (error) { say(error.message || 'Dosya açılmadı.', 'err'); }
    $('file').value = '';
  };
  $('go').onclick = () => {
    if (!record || revealing || landing) return;
    if (Date.now() < record.roundAt) return;
    if (phase === 'result') { if (cur < record.prizes.length - 1) { cur += 1; revealed = 0; phase = 'idle'; $('winners').replaceChildren(); reel.classList.remove('landed'); $('title').textContent = record.prizes[cur].title; $('prize').textContent = record.prizes[cur].prize; $('label').textContent = ''; targetSpeed = IDLE_SPEED; renderStrip(); updateButton(); } else showSummary(); return; }
    runDraw();
  };
  $('setup').onclick = () => { $('sum').hidden = true; $('wrap').hidden = true; $('prep').hidden = false; targetSpeed = 0; };
  $('resume').onclick = () => { if (record) showStage(); };
  $('fresh').onclick = () => {
    record = null; results = null; phase = 'prep';
    try { sessionStorage.removeItem(STORE); } catch {}
    setLocked(false);
    say('Kazananı, kilitlenen liste ile bu turun halka açık drand sayısı belirler. Tur saatinden önce kazanan yoktur. Aynı kilit dosyasını açan her tarayıcı aynı ismi hesaplar.');
    $('lockMeta').textContent = '';
  };
  $('sumb').onclick = () => { if (record) showSummary(); };
  $('sumclose').onclick = () => { $('sum').hidden = true; };
  $('fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  addEventListener('keydown', event => {
    if (!$('prep').hidden) return;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $('go').click(); }
    else if (event.key === 'f' || event.key === 'F') $('fs').click();
    else if (event.key === 'Escape' && !document.fullscreenElement) { if (!$('sum').hidden) $('sum').hidden = true; else $('setup').click(); }
  });
  addEventListener('resize', () => { reelH = 0; });
  let last = performance.now();
  (function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (landing) {
      const t = Math.min(1, (now - landing.start) / landing.dur);
      const ease = 1 - Math.pow(1 - t, 3);
      pos = landing.from + (landing.to - landing.from) * ease;
      if (t >= 1) { pos = landing.to; const done = landing.resolve; landing = null; speed = 0; targetSpeed = phase === 'result' ? 0 : IDLE_SPEED; done(); }
    } else if (!$('wrap').hidden) { speed += (targetSpeed - speed) * Math.min(1, dt * 2.5); pos += speed * dt; }
    if (!$('wrap').hidden && $('sum').hidden) renderReel();
    if (record && $('prep').hidden) updateButton();
    requestAnimationFrame(frame);
  })(last);
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) || 'null');
    if (saved && saved.listHash && saved.algorithm === draw.VERSION) { record = saved; enterStage(); }
  } catch {}
}

if (typeof document !== 'undefined') boot();
module.exports = { officialBeacon, peopleFromText };
