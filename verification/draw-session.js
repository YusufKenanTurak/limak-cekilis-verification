'use strict';
const { eligible } = require('./roster');
const { prepare, winnersFromBeacon } = require('./public-draw');

async function createSession(people, excluded, prizes, beacon) {
  const pool = eligible(people, excluded);
  if (!pool.length) throw Error('Çekilişte kimse kalmadı.');
  const record = await prepare(pool.map(person => ({ name: person.name, company: person.company || '' })), prizes, beacon);
  const results = await winnersFromBeacon(record, beacon);
  return {
    pool,
    record,
    results,
    excluded: (excluded || []).map(person => ({ firstName: person.firstName, lastName: person.lastName, company: person.company, name: person.name }))
  };
}

module.exports = { createSession };
