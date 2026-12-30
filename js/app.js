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
const STRIP_OFFSETS = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
const STYLED_CELLS = new Map([
  [-2, { label: 'Expired', className: 'cell just-expired' }],
  [-1, { label: 'Previous', className: 'cell previous' }],
  [0, { label: 'Now', className: 'cell now' }],
  [1, { label: 'Next', className: 'cell next-up' }],
]);
const TICK_MS = 250;

const byId = (id) => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let secret = '';
let renderedStep = null;
let makingIndex = 0;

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

function renderHash({ hash }) {
  const cells = Array.from(hash, (byte) => {
    const cell = document.createElement('span');
    cell.className = 'data';
    cell.textContent = toHex(byte);
    return cell;
  });
  byId('hash').replaceChildren(...cells);
}

function renderSelection({ hash, offset }) {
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
  byId('hash-picked').replaceChildren(...cells);
  byId('pointer').textContent = offset.toString(16);
  byId('pointer-meaning').textContent = offset > 9 ? `, which stands for ${offset}` : '';
  byId('first-position').textContent = offset;

}

function markFirstBit(bits) {
  const first = document.createElement('span');
  first.className = 'pointer';
  first.textContent = bits[0];
  return [first, bits.slice(1)];
}

function renderFirstBit({ hash, offset }) {
  const [original, ...rest] = hash.slice(offset, offset + 4);
  const masked = original & 127;
  const [high, low] = toHex(original);
  const [maskedHigh, maskedLow] = toHex(masked);
  const bits = original.toString(2).padStart(8, '0');
  const maskedBits = masked.toString(2).padStart(8, '0');

  byId('byte-high').textContent = high;
  byId('byte-low').textContent = low;
  byId('bits-high').replaceChildren(...markFirstBit(bits.slice(0, 4)));
  byId('bits-low').textContent = bits.slice(4);
  byId('masked-bits-high').replaceChildren(...markFirstBit(maskedBits.slice(0, 4)));
  byId('masked-bits-low').textContent = maskedBits.slice(4);
  byId('masked-high').textContent = maskedHigh;
  byId('masked-low').textContent = maskedLow;
  byId('masked-bytes').textContent = [masked, ...rest].map(toHex).join(' ');
  byId('mask-note').textContent = original === masked ? 'This time it was already 0, so nothing changes.' : '';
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
    const offset = STRIP_OFFSETS[index];
    const styled = STYLED_CELLS.get(offset);
    const cell = document.createElement('div');
    cell.className = styled?.className ?? 'cell';
    const caption = document.createElement('span');
    const otherLabel = offset < 0 ? 'Expired' : 'Not yet';
    caption.textContent = styled?.label ?? otherLabel;
    const digits = document.createElement('b');
    digits.textContent = groupCode(code);
    cell.append(caption, digits);
    return cell;
  });
  byId('track').replaceChildren(...cells);
}

function showMakingStep(index) {
  makingIndex = index;
  const items = [...byId('making').children];
  items.forEach((item, position) => item.classList.toggle('current', position === index));
  [...byId('jump').children].forEach((button, position) => {
    if (position === index) {
      button.setAttribute('aria-current', 'step');
    } else {
      button.removeAttribute('aria-current');
    }
  });
  const isLast = index === items.length - 1;
  byId('next').textContent = isLast ? 'Back to step 1' : 'Next step';
}

function goToMakingStep(index) {
  showMakingStep(index);
  const title = byId('making').children[index].querySelector('h4').textContent;
  byId('making-status').textContent = `Step ${index + 1}: ${title}`;
}

async function renderStep(step) {
  const forSecret = secret;
  const isSwitchover = renderedStep !== null && step === renderedStep + 1;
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
  renderFirstBit(current);
  renderNumber(current);
  byId('track').classList.toggle('switching', isSwitchover);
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
  showMakingStep(0);
  [...byId('jump').children].forEach((button, index) => {
    button.addEventListener('click', () => goToMakingStep(index));
  });
  byId('next').addEventListener('click', () => {
    goToMakingStep((makingIndex + 1) % byId('making').children.length);
  });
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
