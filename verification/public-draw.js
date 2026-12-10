'use strict';
const VERSION = 'draw-algorithm-v2-public-drand';
const GENESIS = 1692803367000;
const CHAIN = '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const PUBLIC_KEY = '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a';

function clean(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 120 || /[\u0000-\u001f]/.test(name)) throw Error('Geçersiz isim.');
  return name;
}
function fold(value) {
  return clean(value)
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
function canonicalPeople(names) {
  if (!Array.isArray(names) || names.length < 1 || names.length > 20000) throw Error('Katılımcı listesi geçersiz.');
  const people = names.map(name => ({ name: clean(name) }));
  const seen = new Set();
  for (const person of people) {
    const key = fold(person.name);
    if (seen.has(key)) throw Error('Aynı kişi iki kez yazılamaz: ' + person.name);
    seen.add(key);
  }
  people.sort((a, b) => fold(a.name) < fold(b.name) ? -1 : fold(a.name) > fold(b.name) ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return people;
}
function canonicalPrizes(prizes) {
  if (!Array.isArray(prizes) || prizes.length < 1 || prizes.length > 30) throw Error('Ödül listesi geçersiz.');
  return prizes.map((prize, index) => {
    const title = clean(prize.title || prize.prize);
    const name = clean(prize.prize || prize.title);
    const count = Number(prize.count);
    if (!Number.isInteger(count) || count < 1 || count > 20) throw Error('Kazanan sayısı 1 ile 20 arasında olmalı.');
    return { id: 'p' + (index + 1), title, prize: name, count };
  });
}
function roundFor(closeAt) {
  if (!Number.isSafeInteger(closeAt) || closeAt <= GENESIS) throw Error('Kapanış zamanı geçersiz.');
  return Math.ceil((closeAt + 300000 - GENESIS) / 3000) + 1;
}
function bytesOf(hex) {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw Error('Rastgelelik doğrulanamadı.');
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
async function listHash(people, prizes) {
  return sha256Hex(JSON.stringify({
    people: people.map(person => person.name),
    prizes: prizes.map(prize => [prize.title, prize.prize, prize.count])
  }));
}
async function lockRecord(names, prizes, closeAt) {
  const people = canonicalPeople(names);
  const prizeList = canonicalPrizes(prizes);
  const needed = prizeList.reduce((sum, prize) => sum + prize.count, 0);
  if (people.length < needed) throw Error('Katılımcı sayısı kazanan sayısından az.');
  const round = roundFor(closeAt);
  return {
    algorithm: VERSION,
    provider: CHAIN,
    closeAt,
    round,
    roundAt: GENESIS + (round - 1) * 3000,
    people,
    prizes: prizeList,
    listHash: await listHash(people, prizeList)
  };
}
async function chooseOrder(length, count, domain) {
  const material = await sha256Hex(JSON.stringify(domain));
  const key = await crypto.subtle.importKey('raw', bytesOf(material), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const order = Array.from({ length }, (_, index) => index);
  let counter = 0n;
  const next = async () => {
    const block = new ArrayBuffer(8);
    new DataView(block).setBigUint64(0, counter++);
    return new DataView(await crypto.subtle.sign('HMAC', key, block)).getUint32(0);
  };
  for (let index = 0; index < count; index++) {
    const bound = length - index;
    const limit = 2 ** 32 - (2 ** 32 % bound);
    let word;
    do { word = await next(); } while (word >= limit);
    const pick = index + (word % bound);
    [order[index], order[pick]] = [order[pick], order[index]];
  }
  return order.slice(0, count);
}
async function winnersFromBeacon(record, beacon) {
  if (!record || record.algorithm !== VERSION || record.provider !== CHAIN || beacon?.round !== record.round) throw Error('Kayıt doğrulanamadı.');
  if (record.round !== roundFor(record.closeAt) || record.roundAt !== GENESIS + (record.round - 1) * 3000) throw Error('Tur zamanı tutmuyor.');
  const people = canonicalPeople(record.people.map(person => person.name));
  const prizes = canonicalPrizes(record.prizes);
  if (JSON.stringify(people) !== JSON.stringify(record.people) || JSON.stringify(prizes) !== JSON.stringify(record.prizes)) throw Error('Liste değiştirilmiş.');
  if (await listHash(people, prizes) !== record.listHash) throw Error('Liste özeti tutmuyor.');
  const needed = record.prizes.reduce((sum, prize) => sum + prize.count, 0);
  const indexes = await chooseOrder(people.length, needed, [VERSION, record.listHash, record.round, beacon.randomness]);
  const result = [];
  let cursor = 0;
  for (const prize of record.prizes) {
    result.push({ ...prize, winners: indexes.slice(cursor, cursor + prize.count).map(index => people[index].name) });
    cursor += prize.count;
  }
  return result;
}
module.exports = { VERSION, CHAIN, PUBLIC_KEY, GENESIS, canonicalPeople, canonicalPrizes, roundFor, lockRecord, winnersFromBeacon, listHash, chooseOrder };
