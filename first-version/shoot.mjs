// Opens the first version of the site and takes phone-size screenshots of each tab.
import { chromium } from 'playwright';
const out = process.argv[2];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
p.on('console', (m) => console.log('console:', m.text()));
p.on('pageerror', (e) => console.log('pageerror:', e.message));
await p.goto('http://localhost:8080/index.html');
await p.waitForTimeout(3000);
for (const tab of ['edges', 'money', 'players', 'games', 'log']) {
  await p.click(`#tabs [data-tab="${tab}"]`);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}/${tab}.png` });
  await p.screenshot({ path: `${out}/${tab}-full.png`, fullPage: true });
}
await p.click('#settingsBtn');
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}/settings.png` });
await b.close();
