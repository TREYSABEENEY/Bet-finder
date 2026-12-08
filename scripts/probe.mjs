const d = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).json();
for (const g of d.games.filter((g) => ['UCL', 'LALIGA'].includes(g.league))) console.log(g.league, g.id, g.away.abbr, '@', g.home.abbr, g.away.name, '@', g.home.name, g.start, g.state, JSON.stringify(g.lines));
const key = process.env.ODDS_API_KEY;
for (const sk of ['soccer_uefa_champs_league', 'soccer_spain_la_liga']) {
  const r = await fetch(`https://api.the-odds-api.com/v4/sports/${sk}/events?apiKey=${key}`); // events list is free
  const ev = await r.json();
  for (const e of ev.slice(0, 12)) console.log(sk, e.away_team, '@', e.home_team, e.commence_time);
}
// ESPN direct for FEN/LAS
for (const lg of ['uefa.champions', 'esp.1']) {
  const sb = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard`)).json();
  for (const e of sb.events) console.log('ESPN', lg, e.id, e.shortName, e.date, e.status.type.state, JSON.stringify((e.competitions[0].odds || [])[0]?.moneyline || null).slice(0, 300));
}
