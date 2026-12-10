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
const IDLE_SPEED = 5;
const DRAW_SPEED = 32;
const LAND_SLOW = 6;
const LAND_DECEL = 1.8;
const DEFAULT_PRIZES = [
  ['Spa Keyfi Çekilişi', "Limak Eurasia Luxury Hotel 5'li Spa Paketi"],
  ['Limak Skopje Luxury Hotel Çekilişi', 'Limak Skopje Luxury Hotel · 2 Gece 3 Gün'],
  ['Limak Cyprus Deluxe Hotel Çekilişi', 'Limak Cyprus Deluxe Hotel · 2 Gece 3 Gün'],
  ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 2 Gece 3 Gün'],
  ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 2 Gece 3 Gün'],
  ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 2 Gece 3 Gün'],
  ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 2 Gece 3 Gün'],
  ['Yarım Altın Çekilişi', 'Yarım Altın'],
  ['Dyson Çekilişi', 'Dyson V16 Piston Animal Submarine'],
  ['iPad Air Çekilişi', 'iPad Air'],
  ['iPhone 17 Çekilişi', 'iPhone 17']
].map(([title, prize]) => ({ title, prize, count: 1, slots: null }));
const PREVIOUS_PRIZES = ['iPhone Duo Çekilişi', 'iPad Air Çekilişi', 'AirPods Pro Çekilişi', 'Kahve Makinesi Çekilişi', 'MacBook Air Çekilişi', 'Oyuncu Kulaklığı Çekilişi', 'Masaj Keyfi Çekilişi', 'Limak Ambassadore Otel Tatili Çekilişi', 'PlayStation 5 Çekilişi', 'Alışveriş Çeki Çekilişi'];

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
  let introFor = -1;
  let sel = -1;
  let spinning = false;
  let stopReady = false;
  let waiting = false;
  let stopTimer = 0;
  let drawToken = 0;
  let curtainGo = null;
  let celebrateClip = null;
  let wakeLock = null;
  let toastTimer = 0;
  const sounds = {};
  const videoCache = {};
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
  const HOTELS = [[/eurasia/, 'limak-eurasia-luxury'], [/thermal|termal/, 'limak-thermal-boutique-hotel'], [/skopje|üsküp/, 'limak-skopje-luxury'], [/cyprus|kıbrıs/, 'limak-cyprus'], [/limra/, 'limak-limra'], [/arcadia/, 'limak-arcadia'], [/atlantis/, 'limak-atlantis-deluxe-hotel-resort'], [/\blara\b/, 'limak-lara']];
  const STILLS = [[/ipad|tablet/, '02-ipad.svg'], [/airpods/, '03-airpods.png'], [/kahve|philips/, '04-kahve.png'], [/macbook|laptop|bilgisayar/, '05-macbook.png'], [/kulakl/, '06-kulaklik.png'], [/masaj|spa/, '07-spa.jpg'], [/otel|konaklama|ambassador/, '08-otel.jpg'], [/playstation|ps5/, '09-ps5.png'], [/çek|cek|alışveriş/, '10-cek.svg'], [/altın|altin/, '11-yarim-altin.png']];
  function stillPath(name) {
    const hotel = HOTELS.find(([pattern]) => pattern.test(name));
    if (hotel) return 'odul-gorselleri/oteller/' + hotel[1] + '.jpg';
    const found = STILLS.find(([pattern]) => pattern.test(name));
    return found ? 'odul-gorselleri/' + found[1] : '';
  }
  function stillMedia(name) {
    const src = stillPath(name);
    if (!src) return { kind: 'gift', src: 'efekt/kutu.png' };
    if (/\.jpe?g$/i.test(src)) {
      const hotel = HOTELS.find(([pattern]) => pattern.test(name));
      if (hotel) return { kind: 'photo', src: src, logo: 'odul-gorselleri/oteller/' + hotel[1] + '-logo.png' };
      return { kind: 'photo', src: src };
    }
    return { kind: 'image', src: src };
  }
  function prizeMedia(prize) {
    const name = String(prize && prize.prize || '').toLocaleLowerCase('tr-TR');
    if (/ipad|tablet/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/02-ipad.mp4', ar: '646/1080', bg: '#fff' };
    if (/airpods/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/03-airpods.mp4', ar: '1800/1050', bg: '#ececee', fade: true };
    if (/kahve|philips/.test(name)) return { kind: 'film', src: 'odul-gorselleri/04-kahve.mp4', ar: '16/9', end: 19.9 };
    if (/dyson/.test(name)) return { kind: 'film', src: 'odul-gorselleri/05-dyson.mp4', ar: '1098/618' };
    if (/iphone\s*duo|katlan/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/01-iphone-duo.mp4', ar: '966/640', bg: '#fff' };
    if (/iphone/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/01-iphone-17-1080.mp4', ar: '1/1', bg: '#fff' };
    return stillMedia(name);
  }
  function takeVideo(src) {
    Object.keys(videoCache).forEach(key => {
      if (key !== src && !videoCache[key].isConnected) {
        videoCache[key].removeAttribute('src');
        videoCache[key].load();
        delete videoCache[key];
      }
    });
    if (!videoCache[src]) {
      const video = document.createElement('video');
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'auto';
      video.loop = false;
      video.src = src;
      videoCache[src] = video;
    }
    return videoCache[src];
  }
  function warmPrize(index) {
    const list = session ? session.results : prizes;
    const media = prizeMedia(list[index]);
    if (media && (media.kind === 'apple' || media.kind === 'film')) takeVideo(media.src);
  }
  function kindLabel(prize) {
    const name = String(prize || '');
    if (/spa/i.test(name)) return 'SPA';
    if (/gece|hotel|resort/i.test(name)) return '2 GECE 3 GÜN';
    if (/alt[ıi]n/i.test(name)) return 'ALTIN';
    return 'HEDİYE';
  }
  function shortLabel(prize) {
    const name = String(prize || '');
    if (/spa/i.test(name)) return "5'li Spa Paketi";
    const hotel = name.match(/^Limak\s+(\S+)\s.*(Hotel|Resort)/i);
    if (hotel) return hotel[1] + ' Otel';
    const words = name.split(/\s+/);
    return words.length > 2 ? words.slice(0, 2).join(' ') : name;
  }
  function prizeDone(index) {
    return !!(session && session.results[index] && session.results[index].winners.length && (opened[index] || 0) >= session.results[index].winners.length);
  }
  function firstUndrawn() {
    const total = session ? session.results.length : prizes.length;
    let done = 0;
    for (let index = 0; index < total; index++) if (prizeDone(index)) done += 1;
    for (let index = done; index < total; index++) if (!prizeDone(index)) return index;
    for (let index = 0; index < done; index++) if (!prizeDone(index)) return index;
    return -1;
  }
  function holdWake() {
    if (!navigator.wakeLock || document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
    navigator.wakeLock.request('screen').then(lock => { wakeLock = lock; }).catch(() => {});
  }
  function sound(name) {
    try {
      const clip = new Audio('ses/' + name + '.mp3');
      clip.volume = name === 'tezahurat' ? .55 : name === 'havaifisek' ? .7 : .9;
      clip.play().catch(() => {});
      sounds[name] = clip;
    } catch { /* Ses çalmazsa kutlama yazısı durur. */ }
  }
  function whenIntroShown(done) {
    const start = performance.now();
    (function wait() {
      if (!$('pr').hidden || performance.now() - start > 3000) done();
      else setTimeout(wait, 40);
    })();
  }
  function closeIntro() {
    const panel = $('pr');
    const video = panel.querySelector('video');
    if (video) video.pause();
    panel.hidden = true;
    panel.className = 'pr intro';
    panel.style.removeProperty('--ar');
    panel.style.removeProperty('--bg');
  }
  function placeStill(obj, media, prize) {
    const shine = $('prShine');
    const image = new Image();
    image.alt = prize.prize;
    image.src = media.src;
    obj.appendChild(image);
    if (media.logo) {
      const logo = new Image();
      logo.className = 'plogo';
      logo.alt = '';
      logo.src = media.logo;
      obj.appendChild(logo);
    }
    if (!shine) return;
    if (media.kind === 'image') {
      shine.style.display = '';
      shine.style.webkitMaskImage = 'url("' + media.src + '")';
      shine.style.maskImage = 'url("' + media.src + '")';
    } else shine.style.display = 'none';
  }
  function showIntro(index) {
    const list = session ? session.results : prizes;
    const prize = list[index];
    if (!prize) return false;
    const panel = $('pr');
    const media = prizeMedia(prize);
    panel.className = 'pr intro' + (media.kind === 'photo' ? ' photoMode' : media.kind === 'apple' ? ' appleMode' : media.kind === 'film' ? ' filmMode' : '') + (media.fade ? ' vfade' : '');
    panel.style.removeProperty('--ar');
    panel.style.removeProperty('--bg');
    const last = index === list.length - 1;
    $('prKicker').textContent = media.kind === 'apple' ? (last ? 'Büyük ödül' : 'Sıradaki ödül') : (last ? 'BÜYÜK ÖDÜL' : 'SIRADAKİ ÖDÜL');
    $('prName').textContent = prize.prize;
    const obj = $('prObj');
    obj.replaceChildren();
    const shine = $('prShine');
    if (shine) shine.style.display = 'none';
    if (media.kind === 'apple' || media.kind === 'film') {
      if (media.ar) panel.style.setProperty('--ar', media.ar);
      if (media.bg) panel.style.setProperty('--bg', media.bg);
      const video = takeVideo(media.src);
      const fail = () => {
        if (!video.isConnected) return;
        panel.classList.remove('appleMode', 'filmMode', 'vfade');
        panel.style.removeProperty('--ar');
        panel.style.removeProperty('--bg');
        $('prKicker').textContent = last ? 'BÜYÜK ÖDÜL' : 'SIRADAKİ ÖDÜL';
        $('prName').textContent = prize.prize;
        obj.replaceChildren();
        const fallback = stillMedia(String(prize.prize || '').toLocaleLowerCase('tr-TR'));
        if (fallback.kind === 'photo') panel.classList.add('photoMode');
        placeStill(obj, fallback, prize);
      };
      video.onerror = fail;
      if (media.end) {
        const stopAt = () => {
          if (!video.isConnected) return;
          if (video.currentTime >= media.end) video.pause();
          else requestAnimationFrame(stopAt);
        };
        video.onplay = () => requestAnimationFrame(stopAt);
      } else video.onplay = null;
      obj.appendChild(video);
      if (video.error) fail();
      else {
        video.pause();
        try { video.currentTime = 0; } catch { /* İlk kare henüz yok. */ }
        setTimeout(() => { if (video.isConnected) video.play().catch(() => {}); }, 900);
      }
    } else placeStill(obj, media, prize);
    panel.hidden = false;
    introFor = index;
    return true;
  }
  function celebrateVideo() {
    if (!celebrateClip) {
      celebrateClip = document.createElement('video');
      celebrateClip.className = 'kt';
      celebrateClip.muted = true;
      celebrateClip.playsInline = true;
      celebrateClip.preload = 'auto';
      celebrateClip.src = 'efekt/kutlama.mp4';
      celebrateClip.addEventListener('ended', () => {
        try { celebrateClip.currentTime = 4; } catch { /* Video başa alınamazsa durur. */ }
        celebrateClip.play().catch(() => {});
      });
    }
    return celebrateClip;
  }
  function closeCelebration() {
    const box = $('cel');
    if (box.hidden) return;
    box.hidden = true;
    if (celebrateClip) { celebrateClip.pause(); celebrateClip.classList.remove('on'); }
    box.replaceChildren();
  }
  function showCelebration(index) {
    if (!prizeDone(index)) return;
    closeIntro();
    const prize = session.results[index];
    const box = $('cel');
    box.replaceChildren();
    const back = document.createElement('div'); back.className = 'bg';
    const mirror = document.createElement('div'); mirror.className = 'bg m';
    const shade = document.createElement('div'); shade.className = 'shade';
    const video = celebrateVideo();
    video.classList.remove('on');
    video.pause();
    try { video.currentTime = 0; } catch { /* Kutlama filmi hazır değil. */ }
    const glowL = document.createElement('div'); glowL.className = 'glow gl';
    const glowR = document.createElement('div'); glowR.className = 'glow gr';
    const giftL = document.createElement('img'); giftL.className = 'gift l'; giftL.alt = ''; giftL.src = 'efekt/paketler.png';
    const giftR = document.createElement('img'); giftR.className = 'gift r'; giftR.alt = ''; giftR.src = 'efekt/kutu.png';
    const text = document.createElement('div'); text.className = 'txt';
    const heading = document.createElement('div'); heading.className = 'k'; heading.textContent = 'TEBRİKLER';
    const rule = document.createElement('div'); rule.className = 'rule';
    const lineup = document.createElement('div'); lineup.className = 'names' + (shown(index).length > 1 ? ' many' : '');
    shown(index).forEach(winner => {
      const group = document.createElement('div'); group.className = 'wn';
      const person = document.createElement('div'); person.className = 'nm'; person.textContent = winner.name;
      group.appendChild(person);
      if (winner.company) {
        const firm = document.createElement('div');
        firm.className = 'co';
        firm.textContent = winner.company.toLocaleUpperCase('tr-TR');
        group.appendChild(firm);
      }
      lineup.appendChild(group);
    });
    const ruleBottom = document.createElement('div'); ruleBottom.className = 'rule b';
    const award = document.createElement('div'); award.className = 'pz';
    const small = document.createElement('small'); small.textContent = shown(index).length > 1 ? 'KAZANDILAR' : 'KAZANDI';
    const awardName = document.createElement('span'); awardName.textContent = prize.prize;
    award.append(small, awardName);
    text.append(heading, rule, lineup, ruleBottom, award);
    const next = document.createElement('button');
    next.className = 'go next nx'; next.type = 'button'; next.id = 'celNext';
    next.onclick = () => mainAction();
    box.append(back, mirror, shade, video, glowL, glowR, giftL, giftR, text, next);
    box.hidden = false;
    updateButton();
    setTimeout(() => { if (!box.hidden) { video.play().catch(() => {}); video.classList.add('on'); } }, 300);
    setTimeout(() => { if (!box.hidden) { glowL.classList.add('go1'); sound('patlama'); burst(); } }, 1000);
    setTimeout(() => { if (!box.hidden) glowR.classList.add('go1'); }, 1350);
    setTimeout(() => { if (!box.hidden) { sound('tezahurat'); sound('alkis'); } }, 1200);
    setTimeout(() => { if (!box.hidden) sound('havaifisek'); }, 1500);
    const upcoming = nextUndrawn();
    if (upcoming >= 0) setTimeout(() => warmPrize(upcoming), 800);
  }
  function showCurtain() {
    const curtain = $('perde');
    const video = curtain.querySelector('video');
    curtain.classList.remove('out');
    curtain.hidden = false;
    video.preload = 'auto';
    video.pause();
    try { video.currentTime = 0; } catch { /* Perde karesi bekleniyor. */ }
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      curtainGo = null;
      const hide = () => {
        curtain.classList.add('out');
        setTimeout(() => { curtain.hidden = true; curtain.classList.remove('out'); video.pause(); }, 850);
      };
      const index = firstUndrawn();
      if (index >= 0 && goTo(index, true)) whenIntroShown(hide);
      else hide();
    };
    const start = () => {
      if (!curtainGo) return;
      curtainGo = null;
      curtain.onclick = finish;
      video.onended = finish;
      video.onerror = finish;
      video.playbackRate = 1;
      video.play().catch(finish);
    };
    curtainGo = start;
    curtain.onclick = start;
  }
  function playLogo(after) {
    const panel = $('lo');
    const video = panel.querySelector('video');
    panel.classList.remove('out');
    panel.hidden = false;
    video.preload = 'auto';
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      const hide = () => {
        panel.classList.add('out');
        setTimeout(() => { if (panel.classList.contains('out')) { panel.hidden = true; panel.classList.remove('out'); video.pause(); } }, 750);
      };
      if (after && after()) whenIntroShown(hide);
      else hide();
    };
    video.onended = finish;
    video.onerror = finish;
    panel.onclick = finish;
    try { video.currentTime = 0; } catch { /* Logo filmi başa alınamadı. */ }
    video.playbackRate = 1;
    video.play().catch(finish);
  }
  function backToPick() {
    if (revealing || landing || spinning || waiting) return;
    closeIntro();
    introFor = -1;
    sel = -1;
    targetSpeed = IDLE_SPEED;
    updateButton();
    renderStrip();
  }
  function landOn(name) {
    return new Promise(resolve => {
      let index = names.indexOf(name);
      if (index < 0) { names = names.concat(name); index = names.length - 1; }
      const count = names.length;
      const velocity = Math.max(speed, DRAW_SPEED * .8);
      const distance = LAND_SLOW * LAND_DECEL + (velocity - LAND_SLOW) * LAND_DECEL / 3;
      const to = Math.ceil(pos + distance + LAND_SLOW * .45);
      const cruise = Math.max(0, (to - pos - distance) / LAND_SLOW);
      const slot = ((to % count) + count) % count;
      if (slot !== index) { const copy = names.slice(); [copy[slot], copy[index]] = [copy[index], copy[slot]]; names = copy; }
      landing = { from: pos, to, v: velocity, dist: distance, cruise, start: performance.now(), resolve };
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
  function nextUndrawn() { return firstUndrawn(); }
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
      chip.className = 'chip' + (index === cur && sel < 0 && (prizeDone(index) || introFor === cur) ? ' cur' : '') + (index === sel ? ' sel' : '');
      chip.title = prize.prize;
      chip.onclick = () => pick(index);
      const n = document.createElement('div'); n.className = 'n'; n.textContent = kindLabel(prize.prize);
      const t = document.createElement('div'); t.className = 't'; t.textContent = shortLabel(prize.prize);
      const w = document.createElement('div'); w.className = 'w'; w.textContent = shown(index).map(winner => winner.name).join(', ');
      chip.append(n, t, w);
      $('strip').appendChild(chip);
    });
  }
  function revealedCount() {
    return opened.reduce((sum, value) => sum + (Number(value) || 0), 0);
  }
  function proof() {
    const total = session ? session.pool.length : pool().length;
    const left = Math.max(total - revealedCount(), 0);
    const pending = !session || session.results.some((prize, index) => (opened[index] || 0) < prize.winners.length);
    $('sub').textContent = pending ? left + ' kişiden 1 kişi açılacak.' : 'Tüm ödüller açıldı.';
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
  function pick(index) {
    const total = session ? session.results.length : prizes.length;
    if (revealing || landing || spinning || waiting || index < 0 || index >= total) return;
    sel = sel === index ? -1 : index;
    updateButton();
    renderStrip();
  }
  function goTo(index, intro) {
    const total = session ? session.results.length : prizes.length;
    if (revealing || landing || spinning || index < 0 || index >= total) return false;
    cur = index;
    sel = -1;
    closeCelebration();
    reel.classList.remove('landed');
    $('label').textContent = '';
    $('msg').textContent = '';
    showPrize();
    if (prizeDone(cur)) {
      introFor = -1;
      closeIntro();
      $('label').textContent = 'Tebrikler!';
      parkOn(session.results[cur].winners[session.results[cur].winners.length - 1].label);
      targetSpeed = 0;
    } else if (intro) {
      targetSpeed = IDLE_SPEED;
      showIntro(cur);
    } else {
      introFor = -1;
      closeIntro();
      targetSpeed = IDLE_SPEED;
      const count = opened[cur] || 0;
      if (session && count > 0) parkOn(session.results[cur].winners[count - 1].label);
    }
    updateButton();
    renderStrip();
    remember();
    return introFor === index;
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
    button.classList.remove('next', 'arm');
    button.hidden = false;
    button.disabled = revealing || waiting;
    let text = 'ÇEKİLİŞİ BAŞLAT';
    if (revealing || waiting) text = 'ÇEKİLİŞ';
    else if (sel >= 0 && !spinning) text = prizeDone(sel) ? 'SONUCU GÖSTER' : 'ÖDÜLÜ GÖSTER';
    else if (spinning) {
      if (stopReady) { button.classList.add('arm'); text = 'DURDUR'; }
      else { button.hidden = true; text = 'ÇEKİLİŞ'; }
    } else if (prizeDone(cur)) {
      button.classList.add('next');
      text = nextUndrawn() >= 0 ? 'SIRADAKİ ÇEKİLİŞ' : 'TÜM KAZANANLAR';
    } else if (session && (opened[cur] || 0) > 0) text = 'SONRAKİ KİŞİ';
    else if (introFor === cur) text = 'ÇEKİLİŞİ BAŞLAT';
    else {
      button.classList.add('next');
      text = firstUndrawn() >= 0 ? 'ÇEKİLİŞE BAŞLA' : 'TÜM KAZANANLAR';
    }
    if (button.textContent !== text) button.textContent = text;
    const introButton = $('prNext');
    if (introButton) {
      introButton.textContent = introFor === cur && !prizeDone(cur) && !spinning ? 'ÇEKİLİŞİ BAŞLAT' : text;
      introButton.disabled = button.disabled;
    }
    const celebrateButton = $('celNext');
    if (celebrateButton) celebrateButton.textContent = nextUndrawn() >= 0 ? 'SIRADAKİ ÇEKİLİŞ' : 'TÜM KAZANANLAR';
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
    if (opened.some(count => count > 0)) {
      goTo(cur);
      if (prizeDone(cur)) showCelebration(cur);
    } else {
      showCurtain();
      warmPrize(firstUndrawn());
    }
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
  async function beginSpin() {
    if (spinning || waiting || revealing || landing) return;
    waiting = true;
    closeIntro();
    introFor = -1;
    $('msg').textContent = '';
    updateButton();
    try {
      if (!session) {
        $('label').textContent = 'Kaynak doğrulanıyor';
        await ensureSession();
      }
      if (prizeDone(cur)) {
        showCelebration(cur);
        return;
      }
      spinning = true;
      stopReady = false;
      targetSpeed = DRAW_SPEED;
      reel.classList.remove('landed');
      $('label').textContent = 'Kazanan belirleniyor';
      const token = ++drawToken;
      clearTimeout(stopTimer);
      stopTimer = setTimeout(() => {
        if (token === drawToken && spinning) { stopReady = true; updateButton(); }
      }, 1500);
    } catch (error) {
      spinning = false;
      stopReady = false;
      targetSpeed = IDLE_SPEED;
      $('label').textContent = '';
      $('msg').textContent = error.message || 'Çekiliş yapılamadı.';
      showIntro(cur);
    } finally {
      waiting = false;
      updateButton();
    }
  }
  async function finishSpin() {
    if (!spinning || !stopReady || revealing || !session) return;
    stopReady = false;
    spinning = false;
    clearTimeout(stopTimer);
    revealing = true;
    const token = drawToken;
    updateButton();
    try {
      const winners = session.results[cur].winners;
      const next = opened[cur] || 0;
      if (next >= winners.length) return;
      $('label').textContent = winners.length > 1 ? (next + 1) + '. ödül' : 'Kazanan belirleniyor';
      reel.classList.remove('landed');
      targetSpeed = DRAW_SPEED;
      await landOn(winners[next].label);
      if (token !== drawToken) return;
      reel.classList.add('landed');
      opened[cur] = next + 1;
      showPrize();
      burst();
      if ((opened[cur] || 0) < winners.length) {
        $('label').textContent = 'Sıradaki kişi';
        targetSpeed = IDLE_SPEED;
        remember();
      } else {
        $('label').textContent = 'Tebrikler!';
        targetSpeed = 0;
        remember();
        await new Promise(resolve => setTimeout(resolve, 700));
        if (token === drawToken && prizeDone(cur)) showCelebration(cur);
      }
    } catch (error) {
      targetSpeed = IDLE_SPEED;
      $('msg').textContent = error.message || 'Çekiliş yapılamadı.';
    } finally {
      revealing = false;
      updateButton();
    }
  }
  function mainAction() {
    if (curtainGo) { curtainGo(); return; }
    if (revealing || landing) return;
    if (spinning) { if (stopReady) finishSpin(); return; }
    if (sel >= 0) {
      const chosen = sel;
      const done = prizeDone(chosen);
      goTo(chosen, !done);
      if (done) showCelebration(chosen);
      return;
    }
    if (prizeDone(cur)) {
      const next = nextUndrawn();
      if (next < 0) { closeCelebration(); showSummary(); return; }
      closeCelebration();
      playLogo(() => goTo(next, true));
      return;
    }
    if (session && (opened[cur] || 0) > 0) { beginSpin(); return; }
    if (introFor !== cur) {
      const next = firstUndrawn();
      if (next < 0) showSummary();
      else goTo(next, true);
      return;
    }
    beginSpin();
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
  $('clearResults').onclick = () => { session = null; cur = 0; opened = [];
    if (prizes.length === PREVIOUS_PRIZES.length && prizes.every((prize, index) => prize && prize.title === PREVIOUS_PRIZES[index])) prizes = DEFAULT_PRIZES.map(prize => ({ ...prize }));
    renderPrep(); remember();
  };
  $('tostage').onclick = () => {
    holdWake();
    const root = document.documentElement;
    if (!document.fullscreenElement) {
      const request = root.requestFullscreen || root.webkitRequestFullscreen;
      if (request) { try { const pending = request.call(root); if (pending && pending.catch) pending.catch(() => {}); } catch { /* Tam ekran reddedilirse sahne yine açılır. */ } }
    }
    enterStage();
  };
  $('go').onclick = () => mainAction();
  $('prNext').onclick = () => mainAction();
  $('prBack').onclick = () => backToPick();
  document.addEventListener('visibilitychange', () => { if ($('prep').hidden) holdWake(); });
  $('setup').onclick = () => {
    if (revealing || landing || spinning || waiting) return;
    closeIntro();
    closeCelebration();
    $('perde').hidden = true;
    $('lo').hidden = true;
    curtainGo = null;
    $('sum').hidden = true;
    $('wrap').hidden = true;
    $('prep').hidden = false;
    targetSpeed = 0;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    renderPrep();
    remember();
  };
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
    if ((event.key === 'Enter' || event.key === ' ') && curtainGo) { event.preventDefault(); curtainGo(); }
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $('go').click(); }
    else if (event.key === 'f' || event.key === 'F') $('fs').click();
    else if (event.key === 'Escape' && !document.fullscreenElement) $('setup').click();
    else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && $('sum').hidden && !revealing && !landing && !spinning && !waiting) { event.preventDefault(); goTo(cur + (event.key === 'ArrowRight' ? 1 : -1)); }
  });
  addEventListener('resize', () => { reelH = 0; });
  let last = performance.now();
  (function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (landing) {
      const elapsed = (now - landing.start) / 1000;
      const slow = LAND_SLOW;
      const drop = landing.v - slow;
      if (elapsed < LAND_DECEL) {
        const remaining = 1 - elapsed / LAND_DECEL;
        pos = landing.from + slow * elapsed + drop * LAND_DECEL / 3 * (1 - remaining * remaining * remaining);
        speed = slow + drop * remaining * remaining;
      } else if (elapsed < LAND_DECEL + landing.cruise) {
        pos = landing.from + landing.dist + slow * (elapsed - LAND_DECEL);
        speed = slow;
      } else {
        const settle = elapsed - LAND_DECEL - landing.cruise;
        speed = 0;
        pos = landing.to + .14 * Math.exp(-settle * 14) * Math.sin(settle * 34);
        if (settle >= .45) { pos = landing.to; const done = landing.resolve; landing = null; speed = 0; targetSpeed = 0; done(); }
      }
    } else if (!$('wrap').hidden) { speed += (targetSpeed - speed) * Math.min(1, dt * (targetSpeed > speed ? 6 : 2.5)); pos += speed * dt; }
    if (!$('wrap').hidden && $('sum').hidden && $('pr').hidden && $('cel').hidden) renderReel();
    requestAnimationFrame(frame);
  })(last);
  try {
    try { ledger = JSON.parse(localStorage.getItem(LEDGER) || '[]'); } catch { ledger = []; }
    if (!Array.isArray(ledger)) ledger = [];
    const saved = JSON.parse(localStorage.getItem(STORE) || localStorage.getItem('limak-raffle-v3') || sessionStorage.getItem('limak-raffle-v3') || 'null');
    if (saved && Array.isArray(saved.people) && Array.isArray(saved.prizes)) {
      people = saved.people; excluded = saved.excluded || [];
      prizes = !saved.session && saved.prizes.length === PREVIOUS_PRIZES.length && saved.prizes.every((prize, index) => prize && prize.title === PREVIOUS_PRIZES[index]) ? DEFAULT_PRIZES.map(prize => ({ ...prize })) : saved.prizes;
      nextId = saved.nextId || 1;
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
