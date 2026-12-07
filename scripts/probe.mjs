// Diagnostic: prints what ESPN returns for NFL DraftKings props. Run by hand from the Actions tab.
async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'bet-finder diagnostic' } });
  return { r, t: await r.text() };
}
const sb = JSON.parse((await get('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')).t);
for (const ev of sb.events.slice(0, 20)) console.log('event', ev.id, ev.date, ev.status.type.state, ev.name);
const ev = sb.events.find((e) => e.status.type.state === 'pre');
if (ev) {
  const { r, t } = await get(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${ev.id}/competitions/${ev.id}/odds/100/propBets?limit=1000`);
  console.log('=== propBets', ev.name, r.status, t.length);
  try {
    const j = JSON.parse(t);
    console.log('count', j.count, 'pageCount', j.pageCount);
    const types = {};
    for (const it of j.items || []) types[it.type?.name] = (types[it.type?.name] || 0) + 1;
    console.log('types', JSON.stringify(types));
    for (const it of (j.items || []).slice(0, 12)) console.log(JSON.stringify({ a: it.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1], type: it.type?.name, cur: it.current, odds: it.odds?.american, total: it.odds?.total }));
  } catch (e) { console.log(t.slice(0, 1500)); }
  const prov = await get(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${ev.id}/competitions/${ev.id}/odds`);
  console.log('=== providers', prov.t.slice(0, 600));
}
