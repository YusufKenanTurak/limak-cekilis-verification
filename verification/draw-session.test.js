'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addPeople } = require('./roster');
const { createSession } = require('./draw-session');

const beacon = { round: 77, randomness: 'cd'.repeat(32) };

function load(rows) {
  return addPeople([], rows).people.map((person, index) => ({ id: index + 1, ...person }));
}

test('Hariç tutulan kişi kazanamaz ve aynı oturum aynı sonucu verir', async () => {
  const people = load([
    { firstName: 'Ece', lastName: 'Yılmaz', company: 'Limak' },
    { firstName: 'Mert', lastName: 'Kaya', company: 'Nova' },
    { firstName: 'Zeynep', lastName: 'Demir', company: 'Limak' },
    { firstName: 'Can', lastName: 'Aksoy', company: 'Nova' }
  ]);
  const excluded = load([{ firstName: 'Ece', lastName: 'Yılmaz', company: 'Limak' }]);
  const prizes = [{ title: 'Ana çekiliş', slots: ['iPhone Duo', 'iPad Air'] }, { title: 'Kulaklık', prize: 'AirPods Pro', count: 1 }];
  const first = await createSession(people, excluded, prizes, beacon);
  const second = await createSession(people, excluded, prizes, beacon);
  assert.deepEqual(second.results, first.results);
  const labels = first.results.flatMap(prize => prize.winners.map(winner => winner.label));
  assert.equal(labels.length, 3);
  assert.equal(new Set(labels).size, 3);
  assert.equal(labels.includes('Ece Yılmaz · Limak'), false);
  assert.deepEqual(first.results[0].winners.map(winner => winner.prize), ['iPhone Duo', 'iPad Air']);
  assert.equal(first.record.people.length, 3);
  assert.equal(first.record.announcedRound, 76);
  assert.equal(first.record.round, 77);
});

test('Boş havuz ve yetersiz kişi çekiliş başlatmaz', async () => {
  const people = load([{ firstName: 'Ece', lastName: 'Yılmaz', company: 'Limak' }]);
  await assert.rejects(() => createSession(people, people, [{ title: 'Ödül', prize: 'Ödül', count: 1 }], beacon), /kimse kalmadı/);
  await assert.rejects(() => createSession(people, [], [{ title: 'Çift', slots: ['Bir', 'İki'] }], beacon), /az/);
});

test('Farklı rastgelelik farklı kazanan sırası üretir', async () => {
  const people = load([
    { firstName: 'Ece', lastName: 'Yılmaz', company: 'Limak' },
    { firstName: 'Mert', lastName: 'Kaya', company: 'Nova' },
    { firstName: 'Zeynep', lastName: 'Demir', company: 'Limak' },
    { firstName: 'Can', lastName: 'Aksoy', company: 'Nova' },
    { firstName: 'Selin', lastName: 'Koç', company: 'Limak' },
    { firstName: 'Deniz', lastName: 'Acar', company: 'Nova' }
  ]);
  const prizes = [{ title: 'Çekiliş', prize: 'Ödül', count: 3 }];
  const left = await createSession(people, [], prizes, beacon);
  const right = await createSession(people, [], prizes, { round: 77, randomness: 'ef'.repeat(32) });
  assert.notDeepEqual(left.results[0].winners.map(winner => winner.label), right.results[0].winners.map(winner => winner.label));
});
