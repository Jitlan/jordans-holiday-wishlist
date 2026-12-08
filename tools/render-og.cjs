// Renders tools/og-image.html to og-image.png (1200x630) with Playwright.
//   node tools/render-og.cjs
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto('file://' + path.join(__dirname, 'og-image.html'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(__dirname, '..', 'og-image.png') });
  await browser.close();
  console.log('Wrote og-image.png');
})();
