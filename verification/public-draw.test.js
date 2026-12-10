'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const draw = require('./public-draw');

const beacon = { round: 10, randomness: 'ab'.repeat(32) };
const people = [
  { name: 'Zeynep Demir', company: 'Limak' },
  { name: 'Ece Yılmaz', company: 'Limak' },
  { name: 'Mert Kaya', company: 'Nova' }
];
const prizes = [
  { title: 'Birincilik', prize: 'iPhone Duo', count: 1 },
  { title: 'İkincilik', slots: ['iPad Air', 'AirPods Pro'] }
];

test('Sabit liste ve sabit rastgelelik altın sonucu üretir', async () => {
  const record = await draw.prepare(['  Zeynep Demir  '].map(name => ({ name, company: 'Limak' })).concat(people.slice(1)), prizes, beacon);
  assert.equal(record.listHash, '5da3c25d59ac42bdc893d397ef71440ecb580feda487f8829424276cf887baba');
  assert.equal(record.announcedRound, 9);
  assert.equal(record.round, 10);
  assert.equal(draw.targetRound(record.announcedRound), record.round);
  const first = await draw.winnersFromBeacon(record, beacon);
  const second = await draw.winnersFromBeacon(record, beacon);
  assert.deepEqual(second, first);
  assert.deepEqual(first.map(prize => prize.winners.map(winner => [winner.label, winner.prize])), [
    [['Zeynep Demir · Limak', 'iPhone Duo']],
    [['Ece Yılmaz · Limak', 'iPad Air'], ['Mert Kaya · Nova', 'AirPods Pro']]
  ]);
  assert.equal(new Set(first.flatMap(prize => prize.winners.map(winner => winner.label))).size, 3);
});

test('Liste sırası sonucu değiştirmez, rastgelelik ve müdahale değiştirir', async () => {
  const record = await draw.prepare(people, prizes, beacon);
  const reversed = await draw.prepare([...people].reverse(), prizes, beacon);
  assert.equal(reversed.listHash, record.listHash);
  assert.deepEqual(await draw.winnersFromBeacon(reversed, beacon), await draw.winnersFromBeacon(record, beacon));
  const other = await draw.winnersFromBeacon(record, { round: 10, randomness: '11'.repeat(32) });
  assert.notDeepEqual(other, await draw.winnersFromBeacon(record, beacon));
  await assert.rejects(() => draw.winnersFromBeacon({ ...record, people: record.people.slice(1) }, beacon), /Liste/);
  const retitled = { ...record, prizes: record.prizes.map((prize, index) => index ? prize : { ...prize, title: 'Başka' }) };
  await assert.rejects(() => draw.winnersFromBeacon(retitled, beacon), /Liste|özet/);
  await assert.rejects(() => draw.winnersFromBeacon(record, { ...beacon, round: beacon.round + 1 }), /doğrulanamadı|Kayıt/);
  await assert.rejects(() => draw.winnersFromBeacon({ ...record, announcedRound: record.round }, beacon), /Kayıt/);
  await assert.rejects(() => draw.prepare(people, prizes, { round: 1, randomness: 'ab'.repeat(32) }), /Kayıt/);
});

test('Aynı kişi, eksik kişi ve bozuk ödül reddedilir', async () => {
  await assert.rejects(() => draw.prepare(people.concat([{ name: 'ece yılmaz', company: 'limak' }]), prizes, beacon), /iki kez/);
  await assert.rejects(() => draw.prepare(people.slice(0, 1), prizes, beacon), /az/);
  await assert.rejects(() => draw.prepare(people, [{ title: 'Boş', prize: 'Ödül', count: 0 }], beacon), /1 ile 20/);
  await assert.rejects(() => draw.prepare(people, [{ title: 'Tek', slots: ['Yalnız'] }], beacon), /2 ile 20/);
  await assert.rejects(() => draw.prepare(people, [{ title: 'Çok', prize: 'Ödül', count: 21 }], beacon), /1 ile 20/);
  await assert.rejects(() => draw.prepare([], prizes, beacon), /geçersiz/);
  await assert.rejects(() => draw.prepare(people, prizes, { round: 0, randomness: 'ab'.repeat(32) }), /doğrulanamadı/);
});

test('Aynı isim farklı şirkette iki kişidir', async () => {
  const pair = [{ name: 'Ece Yılmaz', company: 'Limak' }, { name: 'Ece Yılmaz', company: 'Nova' }];
  const record = await draw.prepare(pair, [{ title: 'Çekiliş', prize: 'Ödül', count: 1 }], beacon);
  assert.equal(record.people.length, 2);
  assert.notEqual(record.people[0].label, record.people[1].label);
});

test('Reddetme sınırı üst kuyruğu seçime katmaz', () => {
  assert.equal(draw.rejectionLimit(1), 2 ** 32);
  assert.equal(draw.rejectionLimit(3), 4294967295);
  assert.equal(2 ** 32 % 3, 1);
  assert.throws(() => draw.rejectionLimit(0), /aralığı/);
});

test('Seçim bir permütasyonun başıdır', async () => {
  const indexes = await draw.chooseOrder(8, 8, [draw.VERSION, 'liste', 4, '33'.repeat(32)]);
  assert.deepEqual([...indexes].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  const one = await draw.chooseOrder(5, 1, [draw.VERSION, 'liste', 4, '44'.repeat(32)]);
  assert.equal(one.length, 1);
  assert.ok(one[0] >= 0 && one[0] < 5);
  await assert.rejects(() => draw.chooseOrder(2, 3, ['x']), /boyutu/);
});
