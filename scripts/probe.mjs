// Diagnostic: what the live app shows on the NFL tab (Games, Best Bets, a game page).
import { chromium } from 'playwright';
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 400, height: 900 } });
await pg.goto('https://treysabeeney.github.io/Bet-finder/?t=' + Date.now()); await pg.waitForTimeout(3000);
await pg.click('#leagueChips [data-lg="NFL"]'); await pg.waitForTimeout(500);
const stats = await pg.evaluate(() => {
  const nfl = D.props.filter((p) => p.league === 'NFL');
  const priced = nfl.filter((p) => p.dk.fairOver != null);
  const withE = priced.filter((p) => edgeOf(p));
  const why = {}; for (const p of priced.filter((p) => !edgeOf(p))) { const r = p.stale ? 'stale' : weakCat(p) ? 'weakCat' : (() => { const fo = overAt(p.dk.fairOver, p.dk.line, lineOf(p), p.stat); return fo == null ? 'noFo' : Math.max(fo, 1 - fo) > 0.62 && !p.pp ? 'lopsided' : 'other'; })(); why[r] = (why[r] || 0) + 1; }
  const avail = withE.filter(available);
  return { nfl: nfl.length, priced: priced.length, withEdgeObj: withE.length, available: avail.length, positive: avail.filter((p) => edgeOf(p).edge > 0).length, why,
    top: avail.sort((a, b) => edgeOf(b).edge - edgeOf(a).edge).slice(0, 8).map((p) => `${p.player} ${p.statLabel} ${edgeOf(p).line} ${edgeOf(p).side} ${(edgeOf(p).prob * 100).toFixed(1)} pp=${!!p.pp} role=${p.role}`),
    bench: S.bench, be: S.breakeven };
});
console.log('STATS', JSON.stringify(stats));
await pg.click('#tabs [data-tab="best"]'); await pg.waitForTimeout(800);
console.log('BEST', (await pg.innerText('#view')).slice(0, 2500).replace(/\n+/g, ' | '));
await pg.click('#tabs [data-tab="games"]'); await pg.waitForTimeout(800);
console.log('GAMES', (await pg.innerText('#view')).slice(0, 1500).replace(/\n+/g, ' | '));
await b.close();
