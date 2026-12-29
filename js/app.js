import { qrcode } from '../vendor/qrcode-generator/qrcode.js';
import {
  PERIOD,
  buildOtpauthUri,
  findMatchingOffset,
  generateSecret,
  isValidSecret,
  timeStep,
  totpDetails,
} from './totp.js';

const STORAGE_KEY = '2fa-demo.secret';
const STRIP_OFFSETS = [-2, -1, 0, 1, 2];
const STRIP_LABELS = new Map([[-1, 'Previous'], [0, 'Now'], [1, 'Next']]);
const TICK_MS = 250;

const byId = (id) => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let secret = '';
let renderedStep = null;

function nowSeconds() {
  return Date.now() / 1000;
}

function readStoredSecret() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isValidSecret(stored) ? stored : null;
  } catch {
    return null;
  }
}

function storeSecret(value) {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    showProblem('This browser is blocking storage, so refreshing the page will create a new secret and your phone’s entry will stop matching.');
  }
}

function showProblem(message) {
  byId('problem').textContent = message;
  byId('problem').hidden = false;
}

function groupSecret(value) {
  return value.match(/.{4}/g).join(' ');
}

function groupCode(code) {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

function plural(count, noun) {
  return count === 1 ? `${count} ${noun}` : `${count} ${noun}s`;
}

function renderQr(uri) {
  const qr = qrcode(0, 'M');
  qr.addData(uri);
  qr.make();
  byId('qr').innerHTML = qr.createSvgTag({
    cellSize: 4,
    margin: 16,
    scalable: true,
    alt: 'QR code containing the setup key for your authenticator app',
  });
}

function useSecret(value) {
  secret = value;
  renderedStep = null;
  const uri = buildOtpauthUri({ secret, issuer: '2FA Demo', account: 'practice' });
  renderQr(uri);
  byId('open-app').href = uri;
  byId('setup-key').textContent = groupSecret(secret);
  byId('panel-secret').textContent = groupSecret(secret);
  byId('copy-status').textContent = '';
  byId('code').value = '';
  clearResult();
  tick();
}

function toHex(byte) {
  return byte.toString(16).padStart(2, '0');
}

function groupThousands(digits) {
  return digits.replace(/\B(?=(\d{3})+$)/g, ',');
}

function renderHash({ hash, offset }) {
  const cells = Array.from(hash, (byte, index) => {
    const cell = document.createElement('span');
    cell.className = 'byte';
    const position = document.createElement('small');
    position.textContent = index;
    const value = document.createElement('span');
    value.className = 'data';
    value.textContent = toHex(byte);
    if (index >= offset && index < offset + 4) {
      value.classList.add('picked');
    }
    if (index === hash.length - 1) {
      const pointer = document.createElement('span');
      pointer.className = 'pointer';
      pointer.textContent = toHex(byte)[1];
      value.replaceChildren(toHex(byte)[0], pointer);
    }
    cell.append(position, value);
    return cell;
  });
  byId('hash').replaceChildren(...cells);
}

function renderSelection({ hash, offset }) {
  const picked = hash.slice(offset, offset + 4);
  const hex = Array.from(picked, toHex).join(' ');
  byId('pointer').textContent = offset.toString(16);
  byId('pointer-meaning').textContent = offset > 9 ? `, which stands for ${offset}` : '';
  byId('first-position').textContent = offset;
  byId('picked-bytes').textContent = hex;

  const firstBitWasSet = picked[0] >= 128;
  picked[0] &= 127;
  byId('masked-bytes').textContent = Array.from(picked, toHex).join(' ');
  byId('mask-note').textContent = firstBitWasSet
    ? `(the first bit was 1, so ${hex.slice(0, 2)} became ${toHex(picked[0])})`
    : '(the first bit was already 0, so nothing changed)';
}

function renderNumber({ number, code }) {
  const digits = groupThousands(String(number).padStart(code.length, '0'));
  const keptLength = code.length + 1;
  byId('number').textContent = groupThousands(String(number));
  byId('dropped').textContent = digits.slice(0, -keptLength);
  byId('kept').textContent = digits.slice(-keptLength);
}

function renderStrip(steps) {
  const cells = steps.map(({ code }, index) => {
    const label = STRIP_LABELS.get(STRIP_OFFSETS[index]);
    const cell = document.createElement('div');
    cell.className = label ? 'cell accepted' : 'cell';
    const caption = document.createElement('span');
    caption.textContent = label ?? 'Not accepted';
    const digits = document.createElement('b');
    digits.textContent = groupCode(code);
    cell.append(caption, digits);
    return cell;
  });
  byId('track').replaceChildren(...cells);
}

async function renderStep(step) {
  const forSecret = secret;
  renderedStep = step;
  const steps = await Promise.all(STRIP_OFFSETS.map((offset) => totpDetails(forSecret, step + offset)));
  if (secret !== forSecret || renderedStep !== step) {
    return;
  }
  const current = steps[STRIP_OFFSETS.indexOf(0)];
  byId('live-code').textContent = groupCode(current.code);
  byId('step').textContent = groupThousands(String(step));
  renderHash(current);
  renderSelection(current);
  renderNumber(current);
  renderStrip(steps);
}

function tick() {
  const now = nowSeconds();
  const step = timeStep(now);
  if (step !== renderedStep) {
    renderStep(step);
  }
  const elapsed = now - step * PERIOD;
  const secondsLeft = PERIOD - Math.floor(elapsed);
  byId('seconds-left').textContent = `Changes in ${plural(secondsLeft, 'second')}`;
  byId('unix-seconds').textContent = groupThousands(String(Math.floor(now)));
  const position = reducedMotion.matches ? Math.floor(elapsed) : elapsed;
  byId('track').style.setProperty('--progress', position / PERIOD);
}

function clearResult() {
  byId('result').className = 'result';
  byId('result').replaceChildren();
}

function showResult(kind, title, detail) {
  const heading = document.createElement('strong');
  heading.textContent = title;
  const text = document.createElement('p');
  text.textContent = detail;
  byId('result').className = `result ${kind}`;
  byId('result').replaceChildren(heading, text);
}

function describeMatch(offset) {
  if (offset === -1) {
    return 'It matches the previous time step. Either the code has just changed or your phone’s clock is slightly behind. The page allows one step either side.';
  }
  if (offset === 1) {
    return 'It matches the next time step, so your phone’s clock is slightly ahead of this device’s. The page allows one step either side.';
  }
  return 'The code matches the current time step. The page worked out the same number by itself, from the secret and the time.';
}

async function checkCode(event) {
  event.preventDefault();
  const input = byId('code');
  const code = input.value.replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) {
    showResult('failure', 'Enter all 6 digits', 'The code is the 6-digit number under “2FA Demo” in your authenticator app.');
    input.focus();
    return;
  }

  const forSecret = secret;
  const offset = await findMatchingOffset(forSecret, code, nowSeconds());
  if (secret !== forSecret) {
    return;
  }
  if (offset === null) {
    showResult(
      'failure',
      'That code doesn’t match',
      'It may have expired, so try the one showing now. If it still fails, check that you’re using the newest “2FA Demo” entry and that both devices set their clocks automatically.',
    );
    input.select();
    return;
  }
  showResult('success', 'The code is correct', describeMatch(offset));
}

async function copyKey() {
  try {
    await navigator.clipboard.writeText(secret);
    byId('copy-status').textContent = 'Key copied';
  } catch {
    byId('copy-status').textContent = 'Couldn’t copy. Select the key and copy it instead.';
  }
}

function replaceSecret() {
  const next = generateSecret();
  storeSecret(next);
  useSecret(next);
}

function start() {
  if (!globalThis.crypto?.subtle) {
    showProblem('This demo needs a secure connection to work out codes. Open it over https:// or on localhost.');
    byId('workspace').hidden = true;
    byId('behind').hidden = true;
    byId('reset').disabled = true;
    return;
  }

  const stored = readStoredSecret();
  if (stored) {
    useSecret(stored);
  } else {
    replaceSecret();
  }

  const dialog = byId('reset-dialog');
  byId('check').addEventListener('submit', checkCode);
  byId('copy').addEventListener('click', copyKey);
  byId('reset').addEventListener('click', () => {
    dialog.returnValue = '';
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'reset') {
      return;
    }
    replaceSecret();
    byId('qr').scrollIntoView({ block: 'center' });
  });

  // Follow a reset made in another tab.
  addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY && isValidSecret(event.newValue)) {
      useSecret(event.newValue);
    }
  });

  setInterval(tick, TICK_MS);
}

start();
