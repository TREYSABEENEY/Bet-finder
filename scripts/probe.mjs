const O = { Origin: 'https://treysabeeney.github.io' };
const sb = await (await fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard')).json();
const ev = sb.events.find((e) => e.status.type.state === 'in') || sb.events[0];
const urls = [
  `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${ev.id}&_=1`,
  `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${ev.id}`,
  `https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${ev.id}`,
  `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?_=1`,
  `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard/${ev.id}`,
  `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${ev.id}/competitions/${ev.id}/odds?_=1`,
  `https://cdn.espn.com/core/nba/game?xhr=1&gameId=${ev.id}`,
];
for (const u of urls) { const r = await fetch(u, { headers: O }); console.log(r.status, 'ACAO=', r.headers.get('access-control-allow-origin'), 'age', r.headers.get('age'), r.headers.get('cache-control'), u); }
