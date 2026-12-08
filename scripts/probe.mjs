// Spot-check the live data for the new features.
const d = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).json();
const P = d.props;
console.log('updated', d.updated, 'props', P.length);
const w = P.filter((p) => p.without?.length);
console.log('with/without splits', w.length);
for (const p of w.slice(0, 5)) console.log(' ', p.player, p.statLabel, p.line, JSON.stringify(p.without));
const v = P.filter((p) => p.hits?.vsOppN >= 2);
console.log('vs opponent (2+ games)', v.length, 'of', P.filter((p) => p.hits).length, '| 4+ games', P.filter((p) => p.hits?.vsOppN >= 4).length);
for (const p of v.slice(0, 4)) console.log(' ', p.player, p.statLabel, p.line, 'vs', p.opp, `${p.hits.vsOppHit}/${p.hits.vsOppN}`, 'avg', p.hits.vsOppAvg, JSON.stringify(p.hits.vsOppLast));
const g = P.filter((p) => p.goalie);
console.log('saves props with goalie check', g.length, JSON.stringify(g.slice(0, 8).map((p) => [p.player, p.goalie.starter, p.goalie.expected, p.goalie.espn, p.goalie.df, p.goalie.conflict])));
for (const x of d.games.filter((x) => x.refInfo)) console.log('refs', x.league, x.away.abbr, '@', x.home.abbr, JSON.stringify(x.refInfo).slice(0, 500));
for (const x of d.games.filter((x) => x.wx)) console.log('wx', x.away.abbr, '@', x.home.abbr, x.city, JSON.stringify(x.wx));
const inj = d.injuries.filter((i) => i.official);
console.log('injuries with an official status', inj.length, JSON.stringify(inj.slice(0, 6).map((i) => [i.league, i.player, i.status, i.official])));
console.log('ids on hits', P.filter((p) => p.hits?.ids).length, 'ppOld', P.filter((p) => p.ppOld).length, 'ud', P.filter((p) => p.ud).length);
const c = await fetch('https://treysabeeney.github.io/Bet-finder/data/closing.json?t=' + Date.now());
const cj = c.ok ? await c.json() : null;
console.log('closing.json', c.status, cj ? Object.keys(cj).length + ' closed entries; sample ' + JSON.stringify(Object.entries(cj).slice(0, 2)) : '');
// Spot-check one with/without split by hand from ESPN game logs.
if (w[0]) {
  const p = w[0];
  const lg = { NBA: 'basketball/nba', NFL: 'football/nfl', NHL: 'hockey/nhl' }[p.league];
  const log = await (await fetch(`https://site.web.api.espn.com/apis/common/v3/sports/${lg}/athletes/${p.athleteId}/gamelog`)).json();
  console.log('hand check:', p.player, 'events in ESPN log', Object.keys(log.events || {}).length);
}
console.log('size KB', Math.round(JSON.stringify(d).length / 1024));
