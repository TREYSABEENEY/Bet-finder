// Diagnostic: NFL props tonight - what the app has and what ESPN carries.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now())).json();
for (const g of D.games.filter((x) => x.league === 'NFL' && x.state !== 'post')) {
  const ps = D.props.filter((p) => p.gameId === g.id);
  const c = (f) => ps.filter(f).length;
  console.log('NFL', g.away.abbr, '@', g.home.abbr, g.state, g.start, 'props', ps.length, 'dkPriced', c((p) => p.dk?.over != null), 'alt', c((p) => p.alt), 'pp', c((p) => p.pp), 'fairOver', c((p) => p.fairOver != null), 'market', c((p) => p.market), 'stale', c((p) => p.stale), 'live', c((p) => p.live), 'pricedVia', g.pricedVia, JSON.stringify(g.pricedStats || null));
  console.log('SAMPLE', JSON.stringify(ps.slice(0, 2).map((p) => ({ pl: p.player, st: p.stat, dk: p.dk, alt: p.alt, fo: p.fairOver, pp: p.pp, line: p.line }))).slice(0, 900));
  const items = [];
  for (let page = 1; page <= 4; page++) { const r = await fetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${g.id}/competitions/${g.id}/odds/100/propBets?limit=1000&page=${page}`); if (!r.ok) { console.log('ESPN status', r.status); break; } const j = await r.json(); items.push(...(j.items || [])); if (page >= (j.pageCount || 1)) break; }
  console.log('ESPN items', items.length, 'priced', items.filter((x) => x.odds?.american?.value != null).length);
  const sum = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${g.id}`)).json();
  console.log('PICKCENTER', JSON.stringify((sum.pickcenter || []).map((x) => [x.provider?.name, x.details, x.overUnder])).slice(0, 300));
}
console.log('PP NFL', JSON.stringify(D.odds?.propsAt?.NFL), 'credits', D.oddsApiCreditsLeft);
