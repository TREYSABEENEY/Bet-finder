// Diagnostic: prints what the public data sources return, so layouts can be checked. Run by hand from the Actions tab.
async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'bet-finder diagnostic' } });
  return { r, t: await r.text() };
}
// 1) Betting splits page layout (NBA tab)
{
  const { r, t } = await get('https://dknetwork.draftkings.com/draftkings-sportsbook-betting-splits/?tb_eg=42648&tb_edate=today&tb_emt=0');
  const body = t.slice(t.indexOf('<body'));
  const i = body.search(/\d{1,3}%/);
  console.log(`=== splits NBA ${r.status} first % at ${i}`);
  console.log(body.slice(Math.max(0, i - 3000), i + 2500));
}
// 2) ESPN DraftKings props vs The Odds API for the same game, to confirm which item is Over and which is Under
const sb = JSON.parse((await get('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard')).t);
const ev = sb.events.find((e) => e.status.type.state === 'pre') || sb.events[0];
console.log('=== event', ev.id, ev.name);
const pb = JSON.parse((await get(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${ev.id}/competitions/${ev.id}/odds/100/propBets?limit=1000`)).t);
console.log('count', pb.count, 'pageCount', pb.pageCount);
const types = {};
for (const it of pb.items) types[it.type?.name] = (types[it.type?.name] || 0) + 1;
console.log('types', JSON.stringify(types));
const pts = pb.items.filter((it) => it.type?.name === 'Total Points').slice(0, 8)
  .map((it) => `${it.athlete.$ref.match(/athletes\/(\d+)/)[1]} ${it.current?.target?.value} ${it.odds.american.value}`);
console.log('ESPN points items (athlete line odds):', pts.join(' | '));
console.log('full first item keys', Object.keys(pb.items[0]), JSON.stringify(pb.items[0]).slice(0, 900));
const key = process.env.ODDS_API_KEY;
if (key) {
  const evs = JSON.parse((await get(`https://api.the-odds-api.com/v4/sports/basketball_nba/events?apiKey=${key}`)).t);
  const home = ev.competitions[0].competitors.find((c) => c.homeAway === 'home').team.displayName;
  const oe = evs.find((e) => e.home_team === home);
  if (oe) {
    const { r, t } = await get(`https://api.the-odds-api.com/v4/sports/basketball_nba/events/${oe.id}/odds?apiKey=${key}&markets=player_points&bookmakers=draftkings,prizepicks&oddsFormat=american`);
    console.log('=== OddsAPI', r.status, 'remaining', r.headers.get('x-requests-remaining'), 'last cost', r.headers.get('x-requests-last'));
    const j = JSON.parse(t);
    for (const b of j.bookmakers || []) console.log(b.key, JSON.stringify(b.markets?.[0]?.outcomes?.slice(0, 6)));
  }
}
// 3) Athlete name lookup
const a = JSON.parse((await get(pb.items[0].athlete.$ref.replace('http:', 'https:'))).t);
console.log('athlete', a.id, a.displayName);
