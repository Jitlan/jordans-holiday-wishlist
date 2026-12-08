#!/usr/bin/env node
// Sets the site's public address in index.html, so link previews show the gift
// image and the Share button sends the right link.
//   node tools/set-url.mjs https://your-username.github.io/jordans-holiday-wishlist/
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let url = process.argv[2];
if (!url || !/^https:\/\/[^/]+/i.test(url)) {
  console.error('Usage: node tools/set-url.mjs https://your-username.github.io/jordans-holiday-wishlist/');
  process.exit(1);
}
if (!url.endsWith('/')) url += '/';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html');
let html = await readFile(file, 'utf8');
const set = (prop, value) => {
  const re = new RegExp(`(<meta (?:property|name)="${prop}" content=")[^"]*(")`);
  if (!re.test(html)) throw new Error(`index.html is missing <meta ${prop}>`);
  html = html.replace(re, `$1${value}$2`);
};
set('og:url', url);
set('og:image', url + 'og-image.png');
set('twitter:image', url + 'og-image.png');
await writeFile(file, html);
console.log(`index.html now points to ${url}`);
