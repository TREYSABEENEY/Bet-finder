// Diagnostic: NHL shots-on-goal props from ESPN, with timestamps, to compare with DraftKings.
const get = (u) => fetch(u, { headers: { 'User-Agent': 'bet-finder diagnostic' } }).then((r) => r.json());
const sb = await get('https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard');
const ev = sb.events.find((e) => e.status.type.state === 'pre');
console.log('event', ev.id, ev.name, new Date().toISOString());
const j = await get(`https://sports.core.api.espn.com/v2/sports/hockey/leagues/nhl/events/${ev.id}/competitions/${ev.id}/odds/100/propBets?limit=1000`);
const types = {};
for (const it of j.items) types[it.type?.name] = (types[it.type?.name] || 0) + 1;
console.log('types', JSON.stringify(types));
const sog = j.items.filter((it) => /shot/i.test(it.type?.name || ''));
for (const it of sog.slice(0, 24)) console.log(it.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1], it.type?.name, it.current?.target?.value, it.odds?.american?.value, 'open', it.odds?.american?.open, it.lastUpdated, JSON.stringify(Object.keys(it)));
const key = process.env.ODDS_API_KEY;
const evs = await get(`https://api.the-odds-api.com/v4/sports/icehockey_nhl/events?apiKey=${key}`);
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const home = ev.competitions[0].competitors.find((c) => c.homeAway === 'home').team.displayName;
const oe = evs.find((e) => norm(e.home_team) === norm(home));
if (oe) {
  const o = await get(`https://api.the-odds-api.com/v4/sports/icehockey_nhl/events/${oe.id}/odds?apiKey=${key}&markets=player_shots_on_goal&bookmakers=draftkings&oddsFormat=american`);
  const b = o.bookmakers?.[0];
  console.log('oddsapi last_update', b?.last_update, b?.markets?.[0]?.last_update);
  console.log(JSON.stringify(b?.markets?.[0]?.outcomes?.slice(0, 16)));
}
