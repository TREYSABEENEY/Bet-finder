const d = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).json();
const miss = d.props.filter((p) => p.dk?.over == null || p.dk?.under == null);
const by = {}; for (const p of miss) by[p.league + ' ' + p.stat] = (by[p.league + ' ' + p.stat] || 0) + 1;
console.log('missing', miss.length, 'of', d.props.length, JSON.stringify(by));
console.log('sample', JSON.stringify(miss.slice(0, 2).map((p) => ({ player: p.player, stat: p.stat, gameId: p.gameId, dk: p.dk, line: p.line }))));
const g = d.games.find((x) => x.id === miss[0]?.gameId); console.log('game', g?.league, g?.away.abbr, '@', g?.home.abbr, g?.start, g?.state);
if (miss[0]) {
  const path = { NBA: 'basketball/leagues/nba', NFL: 'football/leagues/nfl', NHL: 'hockey/leagues/nhl' }[miss[0].league];
  const pb = await (await fetch(`https://sports.core.api.espn.com/v2/sports/${path}/events/${miss[0].gameId}/competitions/${miss[0].gameId}/odds/100/propBets?limit=6`)).json();
  for (const it of (pb.items || []).slice(0, 4)) { const { competition, athlete, provider, ...rest } = it; console.log('ITEM', JSON.stringify(rest).slice(0, 700)); }
}
