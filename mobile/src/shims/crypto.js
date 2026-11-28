// Node 'crypto' subset used by shared code: SHA-1 (Excel duplicate detection) and
// randomBytes (bcryptjs salts, uids). Backed by js-sha1 and expo-crypto.
import sha1 from 'js-sha1';
import { getRandomBytes } from 'expo-crypto';
import { Buffer } from 'buffer';

function createHash(algorithm) {
  if (String(algorithm).toLowerCase() !== 'sha1') throw new Error(`Hash ${algorithm} is not available on the phone`);
  const h = sha1.create();
  const api = {
    update(data) { h.update(typeof data === 'string' ? data : new Uint8Array(data)); return api; },
    digest(enc) { return enc === 'hex' ? h.hex() : Buffer.from(h.arrayBuffer()); }
  };
  return api;
}

function randomBytes(n) {
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i += 1024) out.set(getRandomBytes(Math.min(1024, n - i)), i);
  return out;
}

module.exports = { createHash, randomBytes, randomUUID: () => require('expo-crypto').randomUUID() };
