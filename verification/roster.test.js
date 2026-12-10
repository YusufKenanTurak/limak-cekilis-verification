'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fold } = require('./text');
const roster = require('./roster');

test('Türkçe büyük harf aynı kişiye katlanır', () => {
  assert.equal(fold('İĞÜŞÖÇ Ilı'), fold('iğüşöç ili'));
  assert.equal(fold('  Ece   Yılmaz '), 'ece yilmaz');
});

test('Aynı isim ve şirket ikinci kez eklenmez', () => {
  const first = roster.addPeople([], [{ firstName: 'Ece', lastName: 'Yılmaz', company: 'Limak' }]);
  const second = roster.addPeople(first.people, [
    { firstName: 'ece', lastName: 'yılmaz', company: 'LİMAK' },
    { firstName: 'Ece', lastName: 'Yılmaz', company: 'Nova' }
  ]);
  assert.equal(second.duplicates.length, 1);
  assert.equal(second.added.length, 1);
  assert.equal(second.people.length, 2);
  const forced = roster.addPeople(second.people, second.duplicates, true);
  assert.equal(forced.added.length, 1);
  assert.equal(forced.people.length, 3);
});

test('Eksik şirket veya isim eklenemez', () => {
  assert.throws(() => roster.personFrom('Ece', '', 'Limak'), /Geçersiz/);
  assert.throws(() => roster.personFrom('Ece', 'Yılmaz', ''), /Geçersiz/);
});

test('Hariç liste eşleşeni havuzdan çıkarır, şirketsiz kaydı da bırakmaz', () => {
  const people = [
    { id: 1, ...roster.personFrom('Ece', 'Yılmaz', 'Limak') },
    { id: 2, ...roster.personFrom('Mert', 'Kaya', 'Nova') },
    { id: 3, firstName: 'Ali', lastName: 'Demir', company: '', name: 'Ali Demir' }
  ];
  const excluded = [roster.personFrom('ECE', 'YILMAZ', 'limak')];
  const pool = roster.eligible(people, excluded);
  assert.deepEqual(pool.map(person => person.id), [2]);
  assert.deepEqual(roster.eligible(people, []).map(person => person.id), [1, 2, 3]);
});

test('Arama katlanmış isim ve şirkette çalışır, kişi silinir', () => {
  const people = [
    { id: 7, ...roster.personFrom('Selin', 'Koç', 'Limak') },
    { id: 8, ...roster.personFrom('Can', 'Aksoy', 'Nova') }
  ];
  assert.deepEqual(people.filter(person => roster.matches(person, 'koç limak')).map(person => person.id), [7]);
  assert.equal(people.filter(person => roster.matches(person, '')).length, 2);
  const removed = roster.removePerson(people, 7);
  assert.equal(removed.removed.name, 'Selin Koç');
  assert.deepEqual(removed.people.map(person => person.id), [8]);
  assert.throws(() => roster.removePerson(people, 99), /bulunamadı/);
});
