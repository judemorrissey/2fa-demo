// Run with: node --test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  base32Decode,
  base32Encode,
  buildOtpauthUri,
  findMatchingOffset,
  generateSecret,
  isValidSecret,
  timeStep,
  totpDetails,
} from '../js/totp.js';

const encoder = new TextEncoder();
const RFC_SECRET = base32Encode(encoder.encode('12345678901234567890'));

// RFC 6238 Appendix B, SHA-1 rows. The RFC lists 8 digits; we use the last 6.
const RFC_VECTORS = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

for (const [seconds, expected] of RFC_VECTORS) {
  test(`RFC 6238 SHA-1 vector at ${seconds}s`, async () => {
    const { code } = await totpDetails(RFC_SECRET, timeStep(seconds));
    assert.equal(code, expected.slice(-6));
  });
}

test('base32 matches the RFC 4648 vectors (unpadded) and round-trips', () => {
  const vectors = { '': '', f: 'MY', fo: 'MZXQ', foo: 'MZXW6', foob: 'MZXW6YQ', fooba: 'MZXW6YTB', foobar: 'MZXW6YTBOI' };
  for (const [plain, encoded] of Object.entries(vectors)) {
    assert.equal(base32Encode(encoder.encode(plain)), encoded);
    assert.deepEqual(base32Decode(encoded), encoder.encode(plain));
  }
});

test('generated secrets are valid and differ', () => {
  const first = generateSecret();
  assert.ok(isValidSecret(first));
  assert.equal(base32Decode(first).length, 20);
  assert.notEqual(first, generateSecret());
});

test('accepts one step either side and nothing further', async () => {
  const now = 1111111111;
  const expected = new Map([[-2, null], [-1, -1], [0, 0], [1, 1], [2, null]]);
  for (const [offset, result] of expected) {
    const { code } = await totpDetails(RFC_SECRET, timeStep(now) + offset);
    assert.equal(await findMatchingOffset(RFC_SECRET, code, now), result);
  }
});

test('builds an otpauth URI', () => {
  assert.equal(
    buildOtpauthUri({ secret: 'ABC', issuer: '2FA Demo', account: 'practice' }),
    'otpauth://totp/2FA%20Demo:practice?secret=ABC&issuer=2FA%20Demo&algorithm=SHA1&digits=6&period=30',
  );
});
