'use strict';
const { Buffer } = require('buffer');
const { fetchBeacon } = require('drand-client');
const draw = require('./public-draw');
const roster = require('./roster');
const excel = require('./excel-list');
const { createSession } = require('./draw-session');
const ledgerLib = require('./ledger');
globalThis.Buffer ??= Buffer;

const SOURCE = 'https://github.com/YusufKenanTurak/limak-cekilis-verification/blob/main/verification/public-draw.js';
const STORE = 'limak-raffle-v4';
const LEDGER = 'limak-raffle-ledger-v1';
const IDLE_SPEED = 7;
const DRAW_SPEED = 32;
const LAND_MS = 4500;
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
].map(([title, prize]) => ({ title, prize, count: 1, slots: null }));

async function verifiedBeacon(round) {
  const response = await fetch('https://api.drand.sh/' + draw.CHAIN + '/public/' + round);
  if (!response.ok) throw Error('Rastgelelik kaynağına ulaşılamadı.');
  const body = await response.json();
  const beacon = await fetchBeacon({
    options: { disableBeaconVerification: false },
    get: async () => body,
    chain: () => ({ info: async () => ({ public_key: draw.PUBLIC_KEY, schemeID: draw.SCHEME }) })
  }, round);
  if (beacon.round !== round || !/^[0-9a-f]{64}$/.test(beacon.randomness)) throw Error('Drand imzası doğrulanamadı.');
  return { round: beacon.round, randomness: beacon.randomness };
}

async function latestRoundNumber() {
  const response = await fetch('https://api.drand.sh/' + draw.CHAIN + '/public/latest');
  if (!response.ok) throw Error('Rastgelelik kaynağına ulaşılamadı.');
  const body = await response.json();
  if (!Number.isSafeInteger(body.round) || body.round < 1) throw Error('Tur numarası doğrulanamadı.');
  return body.round;
}

async function verifiedBeaconWhenReady(round) {
  let error;
  for (let attempt = 0; attempt < 20; attempt++) {
    try { return await verifiedBeacon(round); }
    catch (caught) { error = caught; await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  throw error || Error('Rastgelelik kaynağına ulaşılamadı.');
}

function boot() {
  const $ = id => document.getElementById(id);
  let people = [];
  let excluded = [];
  let prizes = DEFAULT_PRIZES.map(prize => ({ ...prize }));
  let nextId = 1;
  let session = null;
  let ledger = [];
  let frozenHash = '';
  let noteToken = 0;
  let cur = 0;
  let opened = [];
  let revealing = false;
  let report = null;
  let names = [' '];
  let pos = 0;
  let speed = 0;
  let targetSpeed = 0;
  let landing = null;
  let toastTimer = 0;
  const reel = $('reel');
  const items = Array.from({ length: 7 }, () => { const el = document.createElement('div'); el.className = 'item'; reel.appendChild(el); return el; });
  let reelH = 0;
  let itemH = 0;
  const bits = [];
  let fxOn = false;
  let fxLast = 0;
  const canvas = $('fx');
  const context = canvas.getContext('2d');

  function labelOf(person) {
    return person.company ? person.name + ' · ' + person.company : person.name;
  }
  function pool() { return roster.eligible(people, excluded); }
  function winnerTotal() {
    return prizes.reduce((sum, prize) => sum + (prize.slots ? prize.slots.length : Number(prize.count) || 0), 0);
  }
  function locked() { return !!session; }
  function remember() {
    try { localStorage.setItem(STORE, JSON.stringify({ people, excluded, prizes, nextId, session, cur, opened, onStage: $('prep').hidden })); }
    catch { /* Görünür liste durur; tarayıcı kotası doluysa kayıt atlanır. */ }
  }
  function saveLedger() {
    try { localStorage.setItem(LEDGER, JSON.stringify(ledger)); }
    catch { /* Site kaydı ve ekrandaki sonuç durur. */ }
  }
  function download(filename, bytes, type) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  }
  function toast(text, undo) {
    $('toastText').textContent = text;
    $('toast').hidden = false;
    $('toastBtn').onclick = () => { undo(); $('toast').hidden = true; };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
  }
  function adopt(result) {
    people = result.people.map(person => person.id ? person : { id: nextId++, ...person });
    report = result;
  }
  function setBusy(busy) {
    ['addxl', 'file', 'samplePeople', 'exportPeople', 'clearpeople', 'addone', 'newname', 'surname', 'company', 'excludedFile', 'sampleExcluded', 'clearExcluded', 'addPrize', 'resetPrizes'].forEach(id => { $(id).disabled = busy; });
    $('clearResults').hidden = !busy;
  }
  function renderReport() {
    $('report').replaceChildren();
    if (!report) return;
    const note = document.createElement('div');
    if (report.error) {
      note.className = 'note err';
      note.textContent = report.src + ' yüklenemedi: ' + report.error;
    } else {
      note.className = 'note ' + (report.duplicates.length ? 'warn' : 'ok');
      note.textContent = report.src + ': ' + report.added.length + ' kişi eklendi.' + (report.duplicates.length ? ' ' + report.duplicates.length + ' kayıt zaten vardı.' : '');
      if (report.duplicates.length) {
        const list = document.createElement('div');
        list.className = 'muted';
        list.textContent = report.duplicates.map(labelOf).join(', ');
        note.appendChild(list);
        const again = document.createElement('button');
        again.className = 'b';
        again.type = 'button';
        again.textContent = 'Bunlar farklı kişiler, yine de ekle';
        again.onclick = () => { adopt(roster.addPeople(people, report.duplicates, true)); report = { ...report, added: report.duplicates, duplicates: [], src: report.src }; renderReport(); renderPrep(); remember(); };
        note.appendChild(again);
      }
    }
    $('report').appendChild(note);
  }
  function renderPeople() {
    const list = $('people');
    list.replaceChildren();
    const query = $('search').value;
    const hits = people.filter(person => roster.matches(person, query));
    if (!people.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Liste boş. Excel yükleyin ya da kişi ekleyin.'; list.appendChild(empty); return; }
    if (!hits.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Eşleşen kişi yok.'; list.appendChild(empty); return; }
    const blocked = new Set(excluded.map(roster.personKey));
    hits.slice(0, 200).forEach(person => {
      const row = document.createElement('div');
      row.className = 'person';
      const index = document.createElement('span');
      index.className = 'i';
      index.textContent = String(people.indexOf(person) + 1);
      const name = document.createElement('span');
      name.className = 'nm';
      name.textContent = labelOf(person);
      row.append(index, name);
      if (blocked.has(roster.personKey(person))) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = 'HARİÇ'; row.appendChild(tag); }
      const remove = document.createElement('button');
      remove.className = 'x';
      remove.type = 'button';
      remove.textContent = '✕';
      remove.disabled = locked();
      remove.onclick = () => {
        const removed = roster.removePerson(people, person.id);
        people = removed.people;
        renderPrep();
        remember();
        toast(removed.removed.name + ' çıkarıldı.', () => { people.splice(removed.index, 0, removed.removed); renderPrep(); remember(); });
      };
      row.appendChild(remove);
      list.appendChild(row);
    });
  }
  function renderPrizes() {
    $('prizes').replaceChildren();
    prizes.forEach((prize, index) => {
      const block = document.createElement('div');
      block.className = 'prize-block';
      const head = document.createElement('div');
      head.className = 'prize-head';
      const no = document.createElement('div');
      no.className = 'prize-no';
      no.textContent = String(index + 1);
      const title = document.createElement('input');
      title.className = 'in';
      title.value = prize.title;
      title.disabled = locked();
      title.oninput = () => { prize.title = title.value; };
      const count = document.createElement('input');
      count.className = 'in prize-count';
      count.type = 'number';
      count.min = '1';
      count.max = '20';
      count.value = String(prize.slots ? prize.slots.length : prize.count);
      count.disabled = locked() || !!prize.slots;
      count.onchange = () => { prize.count = Math.max(1, Math.min(20, Number.parseInt(count.value, 10) || 1)); count.value = String(prize.count); renderPrep(); };
      const remove = document.createElement('button');
      remove.className = 'x prize-x';
      remove.type = 'button';
      remove.textContent = '✕';
      remove.disabled = locked();
      remove.onclick = () => { prizes.splice(index, 1); renderPrep(); };
      head.append(no, title, count, remove);
      block.appendChild(head);
      const products = prize.slots || [prize.prize];
      products.forEach((value, productIndex) => {
        const row = document.createElement('div');
        row.className = 'product-row';
        const mark = document.createElement('span');
        mark.className = 'product-no';
        mark.textContent = String(productIndex + 1);
        const input = document.createElement('input');
        input.className = 'in';
        input.value = value;
        input.disabled = locked();
        input.oninput = () => {
          if (prize.slots) { prize.slots[productIndex] = input.value; prize.prize = prize.slots[0]; }
          else prize.prize = input.value;
        };
        const drop = document.createElement('button');
        drop.className = 'x prize-x';
        drop.type = 'button';
        drop.textContent = '×';
        drop.disabled = locked() || !prize.slots;
        drop.hidden = !prize.slots;
        drop.onclick = () => {
          prize.slots.splice(productIndex, 1);
          if (prize.slots.length < 2) { prize.prize = prize.slots[0] || prize.prize; prize.count = 1; prize.slots = null; }
          else { prize.prize = prize.slots[0]; prize.count = prize.slots.length; }
          renderPrep();
        };
        row.append(mark, input, document.createElement('span'), drop);
        block.appendChild(row);
      });
      const add = document.createElement('button');
      add.className = 'b add-slot';
      add.type = 'button';
      add.textContent = 'Aynı çekilişe ödül ekle';
      add.disabled = locked() || products.length >= 20;
      add.onclick = () => {
        prize.slots = prize.slots ? prize.slots.slice() : [prize.prize];
        prize.slots.push('Yeni ödül');
        prize.count = prize.slots.length;
        prize.prize = prize.slots[0];
        renderPrep();
      };
      block.appendChild(add);
      $('prizes').appendChild(block);
    });
  }
  function renderExcluded() {
    $('excludedCount').textContent = excluded.length.toLocaleString('tr-TR');
    $('excludedNote').textContent = excluded.length ? 'kişi havuzun dışında' : 'hariç liste yok';
    $('clearExcluded').hidden = !excluded.length;
    $('excludedPreview').textContent = excluded.slice(0, 8).map(labelOf).join(', ');
  }
  function renderPrep() {
    const active = pool();
    $('pcount').textContent = people.length.toLocaleString('tr-TR');
    $('pcountNote').textContent = excluded.length ? active.length + ' kişi çekilişte' : '';
    $('wtotal').textContent = prizes.length + ' çekiliş · ' + winnerTotal() + ' ödül';
    const problem = !prizes.length ? 'En az bir çekiliş ekleyin.'
      : prizes.some(prize => prize.slots ? prize.slots.some(slot => !String(slot).trim()) || !prize.title.trim() : !String(prize.prize).trim() || !prize.title.trim()) ? 'Ödül adlarını doldurun.'
      : !people.length ? 'Önce katılımcı listesini yükleyin.'
      : active.length < winnerTotal() ? 'Kazanan sayısından az uygun kişi var.'
      : '';
    $('startNote').textContent = problem || (active.length + ' kişi · ' + winnerTotal() + ' ödül hazır. Bir kişi bir ödül alır.');
    const token = ++noteToken;
    draw.commitList(active.map(person => ({ name: person.name, company: person.company || '' })), prizes).then(committed => {
      if (token !== noteToken) return;
      frozenHash = committed.listHash;
      const savedDraw = ledger.find(item => item.record && item.record.listHash === frozenHash);
      $('ledgerNote').textContent = savedDraw ? 'Bu liste kayıtlı. Yenilemek ve yeniden başlatmak aynı isimleri açar. Duyurulan tur ' + savedDraw.record.announcedRound + ', doğrulama ' + savedDraw.record.round + '.' : ledger.some(item => item.record) ? 'Önceki listelerin kayıtları duruyor. Yeni liste yeni özettir; eski kayıt silinmez.' : '';
      if (!session && $('prep').hidden) proof();
    }).catch(() => { if (token === noteToken) $('ledgerNote').textContent = ''; });
    $('tostage').disabled = !!problem;
    setBusy(locked());
    renderPeople();
    renderPrizes();
    renderExcluded();
  }
  async function importFiles(files, asExcluded) {
    for (const file of files) {
      try {
        const incoming = await excel.readRosterFile(file.name, new Uint8Array(await file.arrayBuffer()));
        if (asExcluded) {
          excluded = roster.addPeople([], incoming).people;
          report = null;
        } else adopt(Object.assign(roster.addPeople(people, incoming), { src: file.name }));
      } catch (error) { report = { error: error.message, src: file.name }; }
    }
    renderReport();
    renderPrep();
    remember();
  }
  function measure() { reelH = reel.clientHeight; itemH = items[0].offsetHeight || reelH / 3; }
  function renderReel() {
    if (!reelH) measure();
    const base = Math.floor(pos);
    const frac = pos - base;
    items.forEach((el, index) => {
      const off = index - 3;
      const name = names[((base + off) % names.length + names.length) % names.length];
      const dist = Math.abs(off - frac);
      if (el.textContent !== name) el.textContent = name;
      el.style.transform = 'translate3d(0,' + (reelH / 2 - itemH / 2 + (off - frac) * itemH).toFixed(2) + 'px,0) scale(' + (1 - Math.min(dist, 2) * .14).toFixed(4) + ')';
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
  function burst() {
    const ratio = devicePixelRatio || 1;
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    const colors = ['#f2c14e', '#ffe39a', '#ffffff', '#4f8cff', '#e8463a'];
    for (let i = 0; i < 160; i++) bits.push({ x: canvas.width * ((i * 37) % 100) / 100, y: canvas.height * .42, vx: ((i % 17) - 8) * ratio, vy: (-8 - (i % 11)) * ratio, g: .35 * ratio, s: (6 + (i % 6)) * ratio, life: 180, c: colors[i % 5] });
    if (!fxOn) { fxOn = true; requestAnimationFrame(paint); }
  }
  function paint(now) {
    const step = fxLast ? Math.min(3, (now - fxLast) / 16.7) : 1;
    fxLast = now;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const bit of bits) {
      bit.vy += bit.g * step; bit.x += bit.vx * step; bit.y += bit.vy * step; bit.life -= step;
      context.fillStyle = bit.c; context.globalAlpha = Math.max(0, bit.life / 50); context.fillRect(bit.x, bit.y, bit.s, bit.s / 2);
    }
    context.globalAlpha = 1;
    for (let i = bits.length - 1; i >= 0; i--) if (bits[i].life <= 0) bits.splice(i, 1);
    if (bits.length) requestAnimationFrame(paint); else { context.clearRect(0, 0, canvas.width, canvas.height); fxOn = false; fxLast = 0; }
  }
  function shown(index) {
    if (!session) return [];
    return session.results[index].winners.slice(0, opened[index] || 0);
  }
  function nextUndrawn() {
    if (!session) return -1;
    for (let index = cur + 1; index < session.results.length; index++) if ((opened[index] || 0) < session.results[index].winners.length) return index;
    for (let index = 0; index < cur; index++) if ((opened[index] || 0) < session.results[index].winners.length) return index;
    return -1;
  }
  function parkOn(name) {
    let index = names.indexOf(name);
    if (index < 0) { names = names.concat(name); index = names.length - 1; }
    pos = index;
    speed = 0;
    targetSpeed = 0;
    reel.classList.add('landed');
  }
  function renderStrip() {
    $('strip').replaceChildren();
    const list = session ? session.results : prizes;
    $('strip').hidden = list.length < 2;
    list.forEach((prize, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (index === cur ? ' cur' : '');
      chip.onclick = () => goTo(index);
      const n = document.createElement('div'); n.className = 'n'; n.textContent = String(index + 1);
      const t = document.createElement('div'); t.className = 't'; t.textContent = prize.title;
      const w = document.createElement('div'); w.className = 'w'; w.textContent = shown(index).map(winner => winner.label).join(', ');
      chip.append(n, t, w);
      $('strip').appendChild(chip);
    });
  }
  function proof() {
    $('sub').replaceChildren();
    if (!session) { $('sub').textContent = pool().length + ' kişi çekilişte.' + (frozenHash ? ' Liste özeti ' + frozenHash + '.' : ''); return; }
    $('sub').append(document.createTextNode('Liste özeti ' + session.record.listHash + ' · duyurulan ' + session.record.announcedRound + ' · doğrulama ' + session.record.round + ' · '));
    const link = document.createElement('a');
    link.href = 'kanit.html';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'kaynak kod';
    $('sub').appendChild(link);
  }
  function showPrize() {
    const prize = session ? session.results[cur] : prizes[cur];
    $('title').textContent = prize.title;
    $('prize').textContent = prize.slots ? prize.slots.join(' · ') : prize.prize;
    $('winners').replaceChildren();
    if (session) shown(cur).forEach((winner, index) => addCard(winner, index + 1, prize.winners.length > 1));
    proof();
    renderStrip();
  }
  function goTo(index) {
    const total = session ? session.results.length : prizes.length;
    if (revealing || landing || index < 0 || index >= total) return;
    cur = index;
    reel.classList.remove('landed');
    $('label').textContent = '';
    $('msg').textContent = '';
    showPrize();
    if (session) {
      const winners = session.results[cur].winners;
      const count = opened[cur] || 0;
      if (count >= winners.length && winners.length) {
        $('label').textContent = 'Tebrikler!';
        parkOn(winners[winners.length - 1].label);
      } else {
        targetSpeed = IDLE_SPEED;
        if (count > 0) parkOn(winners[count - 1].label);
      }
    } else targetSpeed = IDLE_SPEED;
    updateButton();
    remember();
  }
  function addCard(winner, number, many) {
    const card = document.createElement('div');
    card.className = 'card';
    const no = document.createElement('div'); no.className = 'no'; no.textContent = many ? number + '. KAZANAN' : 'KAZANAN';
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = winner.label;
    const pz = document.createElement('div'); pz.className = 'pz'; pz.textContent = winner.prize;
    card.append(no, nm, pz);
    $('winners').appendChild(card);
  }
  function updateButton() {
    const button = $('go');
    const done = session && (opened[cur] || 0) >= session.results[cur].winners.length;
    button.classList.toggle('next', !!done);
    button.disabled = revealing;
    const text = revealing ? 'ÇEKİLİŞ' : done ? (nextUndrawn() >= 0 ? 'SIRADAKİ ÇEKİLİŞ' : 'TÜM KAZANANLAR') : 'ÇEKİLİŞİ BAŞLAT';
    if (button.textContent !== text) button.textContent = text;
  }
  function showSummary() {
    $('sumgrid').replaceChildren();
    session.results.forEach((prize, index) => {
      const card = document.createElement('div');
      card.className = 'sumcard';
      const n = document.createElement('div'); n.className = 'n'; n.textContent = 'ÇEKİLİŞ ' + (index + 1);
      const t = document.createElement('div'); t.className = 't'; t.textContent = prize.title;
      card.append(n, t);
      const winners = shown(index);
      if (!winners.length) { const wait = document.createElement('div'); wait.className = 'w'; wait.textContent = 'Henüz açıklanmadı'; card.appendChild(wait); }
      winners.forEach(winner => { const row = document.createElement('div'); row.className = 'w'; row.textContent = winner.label; const small = document.createElement('small'); small.textContent = winner.prize; row.appendChild(small); card.appendChild(row); });
      $('sumgrid').appendChild(card);
    });
    $('sum').hidden = false;
  }
  function enterStage() {
    $('prep').hidden = true;
    $('wrap').hidden = false;
    $('sum').hidden = true;
    $('msg').textContent = '';
    names = (session ? session.pool : pool()).map(labelOf);
    if (!names.length) names = [' '];
    const total = session ? session.results.length : prizes.length;
    cur = Math.min(Math.max(cur, 0), Math.max(total - 1, 0));
    measure();
    goTo(cur);
    if (!session) showCommitment();
  }
  async function showCommitment() {
    try {
      const committed = await draw.commitList(pool().map(person => ({ name: person.name, company: person.company || '' })), prizes);
      frozenHash = committed.listHash;
      if (!session) proof();
    } catch { frozenHash = ''; }
  }
  async function ensureSession() {
    if (session) return;
    const committed = await draw.commitList(pool().map(person => ({ name: person.name, company: person.company || '' })), prizes);
    frozenHash = committed.listHash;
    const existing = ledger.find(item => item.record && item.record.listHash === committed.listHash);
    if (existing) session = existing;
    else {
      let pending = ledger.find(item => item.listHash === committed.listHash && Number.isSafeInteger(item.announcedRound));
      if (!pending) {
        const announced = await latestRoundNumber();
        const stored = ledgerLib.rememberFreeze(ledger, { listHash: committed.listHash, announcedRound: announced, people: committed.people, prizes: committed.prizes });
        ledger = stored.records;
        pending = stored.freeze;
        saveLedger();
      }
      const beacon = await verifiedBeaconWhenReady(draw.targetRound(pending.announcedRound));
      session = await createSession(people, excluded, prizes, beacon);
      if (session.record.listHash !== committed.listHash || session.record.announcedRound !== pending.announcedRound || session.record.round !== pending.announcedRound + 1) throw Error('Kayıt doğrulanamadı.');
      ledger = ledgerLib.putDraw(ledger, session);
      saveLedger();
    }
    opened = session.results.map(() => 0);
    names = session.pool.map(labelOf);
    showPrize();
    setBusy(true);
    remember();
  }
  async function runDraw() {
    revealing = true;
    $('msg').textContent = '';
    updateButton();
    try {
      if (!session) {
        $('label').textContent = 'Kaynak doğrulanıyor';
        await ensureSession();
      }
      const winners = session.results[cur].winners;
      const many = winners.length > 1;
      targetSpeed = DRAW_SPEED;
      while ((opened[cur] || 0) < winners.length) {
        const next = opened[cur] || 0;
        $('label').textContent = many ? (next + 1) + '. ödül' : 'Kazanan belirleniyor';
        reel.classList.remove('landed');
        if (next) await new Promise(resolve => setTimeout(resolve, 900));
        await landOn(winners[next].label);
        reel.classList.add('landed');
        opened[cur] = next + 1;
        showPrize();
        burst();
      }
      $('label').textContent = 'Tebrikler!';
      targetSpeed = 0;
      remember();
    } catch (error) {
      targetSpeed = IDLE_SPEED;
      $('label').textContent = '';
      $('msg').textContent = error.message || 'Çekiliş yapılamadı.';
    } finally {
      revealing = false;
      updateButton();
    }
  }

  $('source').href = 'kanit.html';
  $('source').addEventListener('click', event => { event.preventDefault(); window.open(SOURCE, '_blank', 'noopener'); });
  renderPrep();
  $('addxl').onclick = () => $('file').click();
  $('drop').onclick = () => $('file').click();
  $('file').onchange = () => { importFiles([...$('file').files], false); $('file').value = ''; };
  ['dragenter', 'dragover'].forEach(name => $('drop').addEventListener(name, event => { event.preventDefault(); $('drop').classList.add('over'); }));
  ['dragleave', 'drop'].forEach(name => $('drop').addEventListener(name, event => { event.preventDefault(); $('drop').classList.remove('over'); }));
  $('drop').addEventListener('drop', event => importFiles([...event.dataTransfer.files], false));
  $('samplePeople').onclick = () => download('katilimci-ornek.xlsx', excel.xlsxBytes('Katılımcılar', [['İsim', 'Soyisim', 'Şirket'], ['Ayşe', 'Yılmaz', 'Örnek Şirket A.Ş.'], ['Mehmet', 'Kaya', 'Örnek Şirket Ltd.']]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('sampleExcluded').onclick = () => download('haric-liste-ornek.xlsx', excel.xlsxBytes('Hariç', [['İsim', 'Soyisim', 'Şirket'], ['Zeynep', 'Demir', 'Örnek Şirket A.Ş.']]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('exportPeople').onclick = () => download('katilimcilar.xlsx', excel.xlsxBytes('Katılımcılar', [['İsim', 'Soyisim', 'Şirket'], ...people.map(person => [person.firstName, person.lastName, person.company])]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('exportWinners').onclick = () => {
    if (!session) return;
    const rows = [['Çekiliş', 'Ödül', 'İsim', 'Şirket']];
    session.results.forEach(prize => prize.winners.forEach(winner => rows.push([prize.title, winner.prize, winner.name, winner.company])));
    download('kazananlar.xlsx', excel.xlsxBytes('Kazananlar', rows), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  $('clearpeople').onclick = () => { if (!people.length || !confirm('Listedeki kişilerin tamamı silinecek.')) return; people = []; report = null; renderReport(); renderPrep(); remember(); };
  $('addone').onclick = () => {
    try {
      const incoming = [{ firstName: $('newname').value, lastName: $('surname').value, company: $('company').value }];
      const result = roster.addPeople(people, incoming);
      if (result.duplicates.length && !confirm('Aynı kayıt listede var. Yine de eklensin mi?')) return;
      adopt(roster.addPeople(people, incoming, result.duplicates.length > 0));
      report = null; renderReport();
      $('newname').value = $('surname').value = $('company').value = '';
      renderPrep(); remember();
    } catch (error) { report = { error: error.message, src: 'Elle ekleme' }; renderReport(); }
  };
  $('newname').onkeydown = event => { if (event.key === 'Enter') $('addone').click(); };
  $('search').oninput = renderPeople;
  $('excludedFile').onchange = () => { importFiles([...$('excludedFile').files], true); $('excludedFile').value = ''; };
  $('clearExcluded').onclick = () => { excluded = []; renderPrep(); remember(); };
  $('addPrize').onclick = () => { prizes.push({ title: 'Yeni çekiliş', prize: 'Yeni ödül', count: 1, slots: null }); renderPrep(); };
  $('resetPrizes').onclick = () => { if (locked()) return; prizes = DEFAULT_PRIZES.map(prize => ({ ...prize })); renderPrep(); };
  $('clearResults').onclick = () => { session = null; cur = 0; opened = []; renderPrep(); remember(); };
  $('tostage').onclick = () => enterStage();
  $('go').onclick = () => {
    if (revealing || landing) return;
    if (session && (opened[cur] || 0) >= session.results[cur].winners.length) {
      const next = nextUndrawn();
      if (next >= 0) goTo(next);
      else showSummary();
      return;
    }
    runDraw();
  };
  $('setup').onclick = () => { $('sum').hidden = true; $('wrap').hidden = true; $('prep').hidden = false; targetSpeed = 0; renderPrep(); remember(); };
  function saveResult() {
    if (!session) return;
    download('cekilis-sonuc.json', new TextEncoder().encode(JSON.stringify({ ...session.record, results: session.results, excluded: session.excluded }, null, 2)), 'application/json');
  }
  $('saveResult').onclick = saveResult;
  $('sumb').onclick = () => { if (session) showSummary(); };
  $('sumclose').onclick = () => { $('sum').hidden = true; };
  $('fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  $('auditFile').onchange = async () => {
    $('auditMsg').textContent = 'Hesaplanıyor…';
    try {
      const file = JSON.parse(await $('auditFile').files[0].text());
      const beacon = await verifiedBeacon(file.round);
      const results = await draw.winnersFromBeacon(file, beacon);
      $('auditMsg').textContent = 'İmza ve liste doğrulandı. ' + results.flatMap(prize => prize.winners.map(winner => winner.label + ' (' + winner.prize + ')')).join(', ');
    } catch (error) { $('auditMsg').textContent = error.message || 'Dosya doğrulanamadı.'; }
    $('auditFile').value = '';
  };
  addEventListener('keydown', event => {
    if (!$('prep').hidden) return;
    if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA')) return;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $('go').click(); }
    else if (event.key === 'f' || event.key === 'F') $('fs').click();
    else if (event.key === 'Escape' && !document.fullscreenElement) $('setup').click();
    else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && $('sum').hidden && !revealing && !landing) { event.preventDefault(); goTo(cur + (event.key === 'ArrowRight' ? 1 : -1)); }
  });
  addEventListener('resize', () => { reelH = 0; });
  let last = performance.now();
  (function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (landing) {
      const t = Math.min(1, (now - landing.start) / landing.dur);
      pos = landing.from + (landing.to - landing.from) * (1 - Math.pow(1 - t, 3));
      if (t >= 1) { pos = landing.to; const done = landing.resolve; landing = null; speed = 0; targetSpeed = 0; done(); }
    } else if (!$('wrap').hidden) { speed += (targetSpeed - speed) * Math.min(1, dt * 2.5); pos += speed * dt; }
    if (!$('wrap').hidden && $('sum').hidden) renderReel();
    requestAnimationFrame(frame);
  })(last);
  try {
    try { ledger = JSON.parse(localStorage.getItem(LEDGER) || '[]'); } catch { ledger = []; }
    if (!Array.isArray(ledger)) ledger = [];
    const saved = JSON.parse(localStorage.getItem(STORE) || localStorage.getItem('limak-raffle-v3') || sessionStorage.getItem('limak-raffle-v3') || 'null');
    if (saved && Array.isArray(saved.people) && Array.isArray(saved.prizes)) {
      people = saved.people; excluded = saved.excluded || []; prizes = saved.prizes; nextId = saved.nextId || 1;
      session = saved.session; cur = saved.cur || 0;
      opened = Array.isArray(saved.opened) ? saved.opened : session && Array.isArray(session.results) ? session.results.map((prize, index) => index < cur ? prize.winners.length : index === cur ? (saved.revealed || 0) : 0) : [];
      renderPrep();
      if (saved.onStage) enterStage();
    }
  } catch { /* Bozuk kayıt hazırlık ekranını değiştirmez. */ }
  fetch('kayitlar/index.json', { cache: 'no-store' }).then(async response => {
    if (!response.ok) return;
    const body = await response.json();
    ledger = ledgerLib.mergeDraws(ledger, Array.isArray(body.records) ? body.records : []);
    saveLedger();
    renderPrep();
  }).catch(() => { /* Site kaydı yoksa tarayıcı kaydı durur. */ });
}

if (typeof document !== 'undefined' && document.getElementById('prep')) boot();
module.exports = { latestRoundNumber, verifiedBeacon };
