'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rememberFreeze, putDraw, mergeDraws } = require('./ledger');

const session = {
  record: { listHash: 'abc', announcedRound: 5, round: 6 },
  results: [{ winners: [{ label: 'Ece' }] }]
};

test('Aynı liste ikinci tur almaz ve biten kayıt değişmez', () => {
  const first = rememberFreeze([], { listHash: 'abc', announcedRound: 5, people: [], prizes: [] });
  const second = rememberFreeze(first.records, { listHash: 'abc', announcedRound: 9, people: [], prizes: [] });
  assert.equal(second.added, false);
  assert.equal(second.freeze.announcedRound, 5);
  const saved = putDraw(second.records, session);
  const again = putDraw(saved, { record: { listHash: 'abc', announcedRound: 9, round: 10 }, results: [{ winners: [{ label: 'Başka' }] }] });
  assert.equal(again.length, 1);
  assert.equal(again[0].record.announcedRound, 5);
  assert.equal(again[0].results[0].winners[0].label, 'Ece');
});

test('Site kaydı aynı özeti kapatır, tarayıcıdaki diğer kayıt durur', () => {
  const local = [
    { listHash: 'abc', announcedRound: 5 },
    { record: { listHash: 'def', announcedRound: 8, round: 9 }, results: [{ winners: [] }] }
  ];
  const remote = [{ record: { listHash: 'abc', announcedRound: 5, round: 6 }, results: [{ winners: [{ label: 'Mert' }] }] }];
  const merged = mergeDraws(local, remote);
  assert.equal(merged.find(item => item.record && item.record.listHash === 'abc').results[0].winners[0].label, 'Mert');
  assert.equal(merged.find(item => item.record && item.record.listHash === 'def').record.round, 9);
});
