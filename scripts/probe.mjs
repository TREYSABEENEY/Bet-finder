// Diagnostic: NHL props in the app vs ESPN.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).json();
const gs = D.games.filter((g) => g.league === 'NHL');
console.log('NHL GAMES', gs.map((g) => `${g.away.abbr}@${g.home.abbr} ${g.state} ${g.start}`).join(' | '));
const ps = D.props.filter((p) => p.league === 'NHL');
const st = {}; for (const p of ps) st[p.stat] = (st[p.stat] || 0) + 1;
console.log('NHL PROPS', ps.length, 'priced', ps.filter((p) => p.dk.over != null).length, JSON.stringify(st), 'roles', JSON.stringify(ps.reduce((o, p) => ((o[p.role] = (o[p.role] || 0) + 1), o), {})), 'games', JSON.stringify([...new Set(ps.map((p) => p.gameId))]));
for (const g of gs.filter((g) => g.state === 'pre').slice(0, 3)) {
  const j = await (await fetch(`https://sports.core.api.espn.com/v2/sports/hockey/leagues/nhl/events/${g.id}/competitions/${g.id}/odds/100/propBets?limit=1000`)).json();
  const items = j.items || []; const t = {}; for (const x of items) t[x.type?.name] = (t[x.type?.name] || 0) + 1;
  console.log('ESPN', g.away.abbr + '@' + g.home.abbr, 'count', j.count, 'priced', items.filter((x) => x.odds?.american?.value != null).length, JSON.stringify(t).slice(0, 600));
}
console.log('UNKNOWN', JSON.stringify(D.unknownStats?.NHL));
