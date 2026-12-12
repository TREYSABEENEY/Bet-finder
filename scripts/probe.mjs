// Diagnostic: props missing prices, per game.
const d = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).json();
const g = Object.fromEntries(d.games.map((x) => [x.id, x]));
const by = {};
for (const p of d.props) {
  const gm = g[p.gameId]; const k = `${p.league} ${gm?.away?.abbr}@${gm?.home?.abbr} ${gm?.start} ${gm?.state}`;
  by[k] ||= { n: 0, priced: 0, stats: {} }; by[k].n++;
  if (p.dk?.over != null && (p.dk?.under != null || p.est)) by[k].priced++; else by[k].stats[p.stat] = (by[k].stats[p.stat] || 0) + 1;
}
for (const [k, v] of Object.entries(by)) if (v.priced < v.n) console.log('MISS', k, `${v.priced}/${v.n}`, JSON.stringify(v.stats));
const ex = d.props.find((p) => p.dk?.over != null && p.dk?.under == null && !p.est) || d.props.find((p) => p.dk?.over == null && !p.est);
console.log('MISSEX', JSON.stringify(ex && { league: ex.league, player: ex.player, stat: ex.stat, dk: ex.dk, priceVia: ex.priceVia }));
