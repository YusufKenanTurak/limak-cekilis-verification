'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fetchBeacon } = require('drand-client');
const draw = require('./public-draw');

test('Doğrulanmamış drand yanıtı seçime giremez', async () => {
  const body = { round: 3, randomness: 'ab'.repeat(32), signature: '11'.repeat(48) };
  await assert.rejects(() => fetchBeacon({
    options: { disableBeaconVerification: false },
    get: async () => body,
    chain: () => ({ info: async () => ({ public_key: draw.PUBLIC_KEY, schemeID: draw.SCHEME }) })
  }, body.round));
});
