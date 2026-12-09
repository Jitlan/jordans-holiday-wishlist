#!/usr/bin/env node
// Encrypts wishlist.json into wishlist.enc.js, which is the only list file the site needs.
//
//   node tools/encrypt.mjs                     # reads wishlist.json, asks for both codes
//   node tools/encrypt.mjs path/to/list.json   # any other source file
//   WISHLIST_CODE='...' WISHLIST_GUEST_CODE='...' node tools/encrypt.mjs   # non-interactive
//   node tools/encrypt.mjs --sign-everyone-out  # new salt: every remembered device must re-enter its code
//
// Devices that ticked "Remember me" keep working after you re-encrypt, because the
// salt is reused from the current wishlist.enc.js. Changing a code signs out the
// devices that used that code.
//
// Two codes open the same list:
//   - your own code: shows the list with no claim buttons or "claimed" markers,
//     so your gifts stay a surprise;
//   - the guest code (for family and friends): shows claim buttons.
// Neither code is written anywhere. The list is encrypted once with a random key,
// and that key is locked separately under each code. Only the guest copy carries
// the claim database settings. Local image paths are packed inside the encrypted
// data so thumbnails stay private too.
import { readFile, writeFile } from 'node:fs/promises';
import { webcrypto as crypto, createHash } from 'node:crypto';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARGS = process.argv.slice(2);
const SIGN_OUT = ARGS.includes('--sign-everyone-out');
const SRC = path.resolve(ARGS.find((a) => !a.startsWith('--')) || path.join(ROOT, 'wishlist.json'));
const OUT = path.join(ROOT, 'wishlist.enc.js');
const ITERATIONS = 600_000;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

// Must match normalize() in app.js: case and extra spaces don't matter.
const normalize = (code) => code.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const tidy = (code) => code.normalize('NFKC').trim().replace(/\s+/g, ' ');
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const enc = (obj) => new TextEncoder().encode(JSON.stringify(obj));

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (s) => { if (!muted || s.includes('\n')) process.stdout.write(muted ? '\n' : s); };
    rl.question(question, (answer) => { rl.close(); resolve(answer); });
    muted = true;
  });
}

async function askCode(label) {
  const code = await askHidden(`${label}: `);
  const again = await askHidden('Type it again: ');
  if (code !== again) { console.error('Codes did not match.'); process.exit(1); }
  return code;
}

function checkCode(code, label) {
  const n = normalize(code);
  if (n.length < 6) { console.error(`${label}: use at least 6 characters (a few words is best).`); process.exit(1); }
  if (n.length < 12) console.warn(`Tip: a longer ${label.toLowerCase()} (like three random words) is much harder to guess.`);
  return n;
}

async function inlineImage(img, baseDir) {
  if (!img || /^(https?:|data:)/i.test(img)) return img;
  const file = path.resolve(baseDir, img);
  const mime = MIME[path.extname(file).toLowerCase()];
  if (!mime) throw new Error(`Unsupported image type: ${img}`);
  const buf = await readFile(file);
  if (buf.length > 400_000) console.warn(`  warning: ${img} is ${(buf.length / 1024).toFixed(0)} KB; resizing it to ~600px wide keeps the page fast.`);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

// A stable id per gift, so claims survive re-encrypting. Set "id" on an item to pin it.
const itemId = (item) => item.id || createHash('sha256').update(item.link || item.name).digest('hex').slice(0, 16);

async function lockKey(code, salt, contents) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  const kek = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt'],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, enc(contents)));
  return { iv: b64(iv), ct: b64(ct) };
}

// The salt of the current wishlist.enc.js, so remembered devices stay signed in.
async function currentSalt() {
  try {
    const js = await readFile(OUT, 'utf8');
    const json = js.slice(js.indexOf('{'), js.lastIndexOf('}') + 1);
    const old = JSON.parse(json);
    if (old.v === 2 && old.iterations === ITERATIONS && typeof old.salt === 'string') {
      const salt = new Uint8Array(Buffer.from(old.salt, 'base64'));
      if (salt.length === 16) return salt;
    }
  } catch {}
  return null;
}

async function main() {
  let list;
  try {
    list = JSON.parse(await readFile(SRC, 'utf8'));
  } catch (e) {
    console.error(`Could not read ${path.relative(process.cwd(), SRC)}: ${e.message}`);
    console.error('Copy wishlist.example.json to wishlist.json and edit it first.');
    process.exit(1);
  }
  if (!Array.isArray(list.items)) { console.error('wishlist.json needs an "items" array.'); process.exit(1); }

  // Claim settings go only to guests.
  const claimsCfg = list.claims || {};
  delete list.claims;
  let claims = null;
  if (claimsCfg.supabaseUrl || claimsCfg.supabaseKey) {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(claimsCfg.supabaseUrl || '') || !claimsCfg.supabaseKey) {
      console.error('"claims" needs supabaseUrl (like https://abcd.supabase.co) and supabaseKey (the publishable / anon key).');
      process.exit(1);
    }
    claims = { url: claimsCfg.supabaseUrl.replace(/\/$/, ''), key: claimsCfg.supabaseKey };
  } else {
    console.warn('No Supabase settings in "claims": claim buttons will run in demo mode (saved in each browser only).');
  }

  const baseDir = path.dirname(SRC);
  const ids = new Set();
  for (const item of list.items) {
    if (!item.name) throw new Error('Every item needs a "name".');
    if (item.link && !/^https?:\/\//i.test(item.link)) throw new Error(`"${item.name}": link must start with https://`);
    item.id = itemId(item);
    if (ids.has(item.id)) throw new Error(`"${item.name}": two items share the same link; give one of them an "id".`);
    ids.add(item.id);
    item.image = await inlineImage(item.image, baseDir);
  }

  let owner = process.env.WISHLIST_CODE;
  let guest = process.env.WISHLIST_GUEST_CODE;
  if (!owner) owner = await askCode('Your own code (no claim buttons)');
  if (!guest) guest = await askCode('Guest code (for family and friends)');
  const ownerN = checkCode(owner, 'Your code');
  const guestN = checkCode(guest, 'Guest code');
  if (ownerN === guestN) { console.error('Your code and the guest code must be different.'); process.exit(1); }

  // Encrypt the list once with a random key...
  const dataKey = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', dataKey, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const dataIv = crypto.getRandomValues(new Uint8Array(12));
  const plain = enc(list);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: dataIv }, key, plain));
  const back = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: dataIv }, key, data));
  if (Buffer.compare(Buffer.from(back), Buffer.from(plain)) !== 0) throw new Error('Round-trip check failed.');

  // ...then lock that key under each code.
  const kept = SIGN_OUT ? null : await currentSalt();
  const salt = kept || crypto.getRandomValues(new Uint8Array(16));
  const slots = [
    await lockKey(ownerN, salt, { k: b64(dataKey), role: 'owner', guestCode: tidy(guest) }),
    await lockKey(guestN, salt, { k: b64(dataKey), role: 'guest', guestCode: tidy(guest), claims }),
  ];
  if (crypto.getRandomValues(new Uint8Array(1))[0] & 1) slots.reverse();

  const payload = { v: 2, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: b64(salt), slots, data: { iv: b64(dataIv), ct: b64(data) } };
  await writeFile(OUT, `// Encrypted wish list. Generated by tools/encrypt.mjs; do not edit by hand.\nwindow.WISHLIST = ${JSON.stringify(payload)};\n`);
  console.log(`Encrypted ${list.items.length} item(s) into ${path.relative(process.cwd(), OUT)} (${(data.length / 1024).toFixed(0)} KB). Claims: ${claims ? 'Supabase' : 'demo mode'}. ${kept ? 'Remembered devices stay signed in.' : 'New salt: remembered devices will be asked for the code again.'}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
