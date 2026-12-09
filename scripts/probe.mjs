// Diagnostic: what props does the live app have, and what does Best Bets show?
const get = async (u) => { try { const r = await fetch(u); return { s: r.status, j: r.ok ? await r.json() : null }; } catch (e) { return { s: 'ERR ' + e.message }; } };
for (const day of ['20261209', '20261210']) {
  const sb = await get(`https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${day}`);
  console.log('NBA', day, sb.s, (sb.j?.events || []).map((e) => e.shortName + ' ' + e.date + ' ' + e.status?.type?.name).join(' | ') || 'no games');
}
const d = (await get('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).j;
console.log('updated', d.updated);
const g = Object.fromEntries(d.games.map((x) => [x.id, x]));
const by = {};
for (const p of d.props) {
  const gm = g[p.gameId]; const k = `${p.league} ${gm?.state} ${gm?.start?.slice(0, 10)}`;
  by[k] ||= { n: 0, key: 0, edge: 0, oddsNull: 0 }; by[k].n++;
  if (p.role === 'key') by[k].key++;
  if (p.dk?.over == null) by[k].oddsNull++;
  if (p.fairOver != null && Math.max(p.fairOver, 1 - p.fairOver) > 0.542) by[k].edge++;
}
console.log('props', JSON.stringify(by));
const { chromium } = await import('playwright');
const b = await chromium.launch(); const pg = await (await b.newContext({ viewport: { width: 400, height: 900 } })).newPage();
await pg.goto('https://treysabeeney.github.io/Bet-finder/'); await pg.waitForTimeout(3000);
for (const lg of ['ALL', 'NFL', 'NBA']) {
  await pg.click(`#leagueChips [data-lg="${lg}"]`); await pg.click('#tabs [data-tab="best"]'); await pg.waitForTimeout(500);
  console.log('BEST', lg, await pg.locator('#view .prow').count(), 'rows |', (await pg.textContent('#view')).slice(0, 200).replace(/\s+/g, ' '));
  await pg.click('#tabs [data-tab="players"]'); await pg.waitForTimeout(500);
  console.log('PLAYERS', lg, await pg.locator('#view .prow').count(), 'rows |', (await pg.textContent('#view')).slice(0, 200).replace(/\s+/g, ' '));
}
await b.close();
