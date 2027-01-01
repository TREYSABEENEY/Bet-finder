// Diagnostic: which "more bets" markets does basketball have right now? Reads the published data only.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now())).json();
for (const lg of ['NBA', 'NCAAB']) {
  const gs = D.games.filter((g) => g.league === lg && g.more);
  const tt = {}, ow = {}, per = {};
  for (const g of gs) {
    for (const x of g.more.teamTotals) tt[x.market] = (tt[x.market] || 0) + 1;
    for (const x of g.more.oneway) { const k = `${x.market} [${x.code.split(':').slice(0, 2).join(':')}]`; ow[k] = (ow[k] || 0) + 1; }
    for (const x of g.more.periods) per[x.market] = (per[x.market] || 0) + 1;
  }
  console.log(lg, 'games with more:', gs.length);
  console.log(' teamTotals', JSON.stringify(tt));
  console.log(' periods', JSON.stringify(per));
  console.log(' oneway', JSON.stringify(ow));
  const g = gs.find((y) => y.more.teamTotals.length);
  if (g) console.log(' sample', g.away.abbr, '@', g.home.abbr, JSON.stringify(g.more.teamTotals.slice(0, 8)));
}
