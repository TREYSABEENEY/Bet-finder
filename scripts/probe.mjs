// Diagnostic: can a phone's browser read ESPN's DraftKings odds directly (CORS)?
const origin = 'https://treysabeeney.github.io';
const sb = await (await fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard')).json();
const ev = sb.events?.[0];
const urls = [
  'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard',
  ev && `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${ev.id}/competitions/${ev.id}/odds/100/propBets?limit=5`,
  ev && `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${ev.id}/competitions/${ev.id}/odds`,
  ev && `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${ev.id}`,
].filter(Boolean);
for (const u of urls) {
  const r = await fetch(u, { headers: { Origin: origin } });
  const pre = await fetch(u, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } }).catch(() => null);
  console.log(r.status, 'ACAO:', r.headers.get('access-control-allow-origin'), '| cache-control:', r.headers.get('cache-control'), '| preflight', pre?.status, pre?.headers.get('access-control-allow-origin'), '|', u.replace(/\?.*/, ''));
}
