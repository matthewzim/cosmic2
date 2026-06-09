// Headless smoke test: loads the experience, begins a journey from a real
// address, then jumps through every scale and screenshots each one.
// Usage: node smoke-test.mjs   (expects the site served on :8000)
import { chromium } from 'playwright';
import fs from 'node:fs';

const OUT = './shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

// --- offline shims -------------------------------------------------------
// This sandbox's egress proxy blocks the CDNs the app uses in production,
// so serve the same module versions from local node_modules and stub the
// geocoder + imagery. (Run with REAL_NETWORK=1 to skip all of this.)
if (!process.env.REAL_NETWORK) {
  const TILE_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkkLT5DwACzAGXJyD6vAAAAABJRU5ErkJggg==',
    'base64');
  const serve = (file, type) => (route) =>
    route.fulfill({ body: fs.readFileSync(file), contentType: type });

  await page.route('**cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js',
    serve('node_modules/three/build/three.module.js', 'text/javascript'));
  await page.route('**cdn.jsdelivr.net/npm/three@0.165.0/examples/jsm/**', (route) => {
    const rel = route.request().url().split('/examples/jsm/')[1];
    route.fulfill({
      body: fs.readFileSync(`node_modules/three/examples/jsm/${rel}`),
      contentType: 'text/javascript',
    });
  });
  await page.route('**cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl.js',
    serve('node_modules/maplibre-gl/dist/maplibre-gl.js', 'text/javascript'));
  await page.route('**cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl.css',
    serve('node_modules/maplibre-gl/dist/maplibre-gl.css', 'text/css'));
  await page.route('**nominatim.openstreetmap.org/search**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{
        lat: '40.7484', lon: '-73.9857',
        display_name: '350, 5th Avenue, Manhattan, New York, United States',
        address: { road: '5th Avenue', city: 'New York', state: 'New York' },
      }]),
    }));
  await page.route('**server.arcgisonline.com/**', (route) =>
    route.fulfill({ body: TILE_PNG, contentType: 'image/png' }));
  await page.route('**unpkg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**s3.amazonaws.com/**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**fonts.googleapis.com/**', (route) => route.fulfill({ status: 404, body: '' }));
}
// -------------------------------------------------------------------------

const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text());
});

await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load' });
await page.waitForTimeout(4000);
await page.screenshot({ path: `${OUT}/00-landing.png` });

await page.fill('#address-input', '350 Fifth Avenue, New York');
await page.fill('#worry-input', 'the decision I keep putting off');
await page.click('#begin-btn');

// wait for the journey to unlock (geocode + tile preload)
await page.waitForFunction(() => window.__cit && window.__cit.journey.enabled, null, { timeout: 60000 });
await page.waitForTimeout(5000);
await page.screenshot({ path: `${OUT}/01-street.png` });

const stops = [
  ['02-city', 0.07], ['03-country', 0.14], ['04-earth', 0.193],
  ['05-handoff', 0.20], ['06-moon', 0.27], ['07-solar', 0.36],
  ['08-outer-solar', 0.44], ['09-stars', 0.55], ['10-neighbourhood', 0.62],
  ['11-galaxy', 0.72], ['12-local-group', 0.84], ['13-web', 0.92],
  ['14-universe', 1.0],
];

for (const [name, p] of stops) {
  // jump most of the way, then let the journey's own smoothing finish the
  // approach (headless software rendering runs the loop far below 60 fps)
  await page.evaluate((pp) => {
    window.__cit.journey.target = pp;
    window.__cit.journey.progress = pp - Math.sign(pp - window.__cit.journey.progress) * 0.004;
  }, p);
  await page.waitForFunction(
    (pp) => Math.abs(window.__cit.journey.progress - pp) < 0.004, p, { timeout: 90000 });
  await page.waitForTimeout(name === '14-universe' ? 9000 : 2500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name, 'exponent', await page.evaluate(() => window.__cit.journey.exponent.toFixed(2)));
}

// scroll home again to prove reversibility
await page.evaluate(() => { window.__cit.journey.target = 0; window.__cit.journey.progress = 0.01; });
await page.waitForFunction(() => window.__cit.journey.progress < 0.005, null, { timeout: 90000 });
await page.waitForTimeout(4000);
await page.screenshot({ path: `${OUT}/15-home-again.png` });

console.log(errors.length ? `\nERRORS:\n${errors.join('\n')}` : '\nNo page errors.');
await browser.close();
process.exit(errors.some((e) => e.startsWith('pageerror')) ? 1 : 0);
