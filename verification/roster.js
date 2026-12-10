'use strict';
const { clean, fold } = require('./text');

function personFrom(firstName, lastName, company) {
  const first = clean(firstName);
  const last = clean(lastName);
  const firm = clean(company, 200);
  return { firstName: first, lastName: last, company: firm, name: first + ' ' + last };
}

function personKey(person) {
  return [person.firstName, person.lastName, person.company].map(fold).join('\u0000');
}

function addPeople(people, incoming, force = false) {
  const next = people.slice();
  const have = new Set(next.map(personKey));
  const seen = new Set();
  const added = [];
  const duplicates = [];
  for (const raw of incoming) {
    const person = personFrom(raw.firstName, raw.lastName, raw.company);
    const key = personKey(person);
    if (!force && (have.has(key) || seen.has(key))) {
      duplicates.push(person);
      continue;
    }
    seen.add(key);
    have.add(key);
    added.push(person);
    next.push(person);
  }
  return { people: next, added, duplicates };
}

function eligible(people, excluded) {
  const blocked = new Set((excluded || []).map(personKey));
  if (!blocked.size) return people.slice();
  return people.filter(person => person.company && !blocked.has(personKey(person)));
}

function matches(person, query) {
  const needle = fold(query);
  if (!needle) return true;
  return fold(person.name + ' ' + (person.company || '')).includes(needle);
}

function removePerson(people, id) {
  const index = people.findIndex(person => person.id === id);
  if (index < 0) throw Error('Kişi bulunamadı.');
  const next = people.slice();
  const [removed] = next.splice(index, 1);
  return { people: next, removed, index };
}

module.exports = { personFrom, personKey, addPeople, eligible, matches, removePerson };
