// TOTP (RFC 6238): HMAC-SHA1, 6 digits, 30-second period.

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SECRET_BYTES = 20;
const DIGITS = 6;

export const PERIOD = 30;

export function generateSecret() {
  return base32Encode(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)));
}

export function isValidSecret(value) {
  return typeof value === 'string' && /^[A-Z2-7]{32}$/.test(value);
}

export function base32Encode(bytes) {
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET[(buffer >>> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(text) {
  const output = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = BASE32_ALPHABET.indexOf(char);
    if (value === -1) {
      throw new Error(`Invalid base32 character: ${char}`);
    }
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((buffer >>> bits) & 255);
    }
    buffer &= (1 << bits) - 1;
  }
  return new Uint8Array(output);
}

export function timeStep(unixSeconds) {
  return Math.floor(unixSeconds / PERIOD);
}

// Returns the code plus the intermediate values the page shows.
export async function totpDetails(secret, step) {
  const key = await crypto.subtle.importKey(
    'raw',
    base32Decode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const hash = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter.buffer));

  // The last 4 bits of the hash choose which 4 bytes become the code.
  const offset = hash[hash.length - 1] & 15;
  const number = new DataView(hash.buffer).getUint32(offset) & 0x7fffffff;
  const code = String(number % 10 ** DIGITS).padStart(DIGITS, '0');
  return { code, hash, offset, number };
}

// Returns the matching step's distance from now (0, -1 or 1), or null.
export async function findMatchingOffset(secret, code, unixSeconds) {
  const current = timeStep(unixSeconds);
  for (const offset of [0, -1, 1]) {
    const candidate = await totpDetails(secret, current + offset);
    if (candidate.code === code) {
      return offset;
    }
  }
  return null;
}

export function buildOtpauthUri({ secret, issuer, account }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = [
    `secret=${secret}`,
    `issuer=${encodeURIComponent(issuer)}`,
    'algorithm=SHA1',
    `digits=${DIGITS}`,
    `period=${PERIOD}`,
  ];
  return `otpauth://totp/${label}?${params.join('&')}`;
}
