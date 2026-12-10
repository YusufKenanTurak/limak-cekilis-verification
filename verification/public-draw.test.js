'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const draw = require('./public-draw');

const names = ['Ece Yılmaz', 'Mert Kaya', 'Ece yılmaz', 'Zeynep Demir', 'Can Aksoy'];
const prizes = [{ title: 'Birincilik', prize: 'iPhone Duo', count: 1 }, { title: 'İkincilik', prize: 'iPad Air', count: 2 }];

test('Aynı liste ve aynı tur her zaman aynı kazananı üretir', async () => {
  const closeAt = Date.parse('2026-12-31T18:00:00Z');
  const record = await draw.lockRecord([' Zeynep Demir ', 'Ece Yılmaz', 'Mert Kaya', 'Can Aksoy'], prizes, closeAt);
  assert.equal(record.round, draw.roundFor(closeAt));
  assert.equal(record.listHash, await draw.listHash(record.people, record.prizes));
  const beacon = { round: record.round, randomness: 'ab'.repeat(32) };
  const first = await draw.winnersFromBeacon(record, beacon);
  const second = await draw.winnersFromBeacon(record, beacon);
  assert.deepEqual(second, first);
  assert.equal(first[0].winners.length, 1);
  assert.equal(first[1].winners.length, 2);
  assert.equal(new Set(first.flatMap(prize => prize.winners)).size, 3);
});

test('Liste veya rastgelelik değişince sonuç değişir', async () => {
  const roster = ['Ece Yılmaz', 'Mert Kaya', 'Zeynep Demir', 'Can Aksoy', 'Deniz Acar', 'Selin Koç'];
  const oneEach = prizes.map(prize => ({ ...prize, count: 1 }));
  const record = await draw.lockRecord(roster, oneEach, Date.parse('2026-12-31T18:00:00Z'));
  const beacon = { round: record.round, randomness: '11'.repeat(32) };
  const original = await draw.winnersFromBeacon(record, beacon);
  const other = await draw.winnersFromBeacon(record, { ...beacon, randomness: '22'.repeat(32) });
  assert.notDeepEqual(other, original);
  const changed = await draw.lockRecord(roster.slice(1), oneEach, record.closeAt);
  assert.notEqual(changed.listHash, record.listHash);
  await assert.rejects(() => draw.winnersFromBeacon({ ...record, people: changed.people }, beacon), /Liste/);
  const tampered = { ...record, prizes: record.prizes.map((prize, index) => index ? prize : { ...prize, title: 'Başka ödül' }) };
  await assert.rejects(() => draw.winnersFromBeacon(tampered, beacon), /Liste/);
});

test('Aynı kişi ve eksik katılımcı reddedilir', async () => {
  await assert.rejects(() => draw.lockRecord(names, prizes, Date.parse('2026-12-31T18:00:00Z')), /iki kez/);
  await assert.rejects(() => draw.lockRecord(['Yalnız Kişi'], prizes, Date.parse('2026-12-31T18:00:00Z')), /az/);
});

test('Seçim üst kuyruğu atarak kalanı kullanır', async () => {
  const indexes = await draw.chooseOrder(3, 3, [draw.VERSION, 'liste', 10, '33'.repeat(32)]);
  assert.deepEqual([...indexes].sort((a, b) => a - b), [0, 1, 2]);
});
