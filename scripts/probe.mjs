// Diagnostic: which sportsbooks ESPN's free feed carries for NFL (game lines and player props), and whether props have prices.
const base = 'https://sports.core.api.espn.com/v2/sports/football/leagues/nfl';
const sb = await (await fetch('https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')).json();
let evs = (sb.events || []).filter((e) => e.status?.type?.state === 'pre');
const wk = sb.week?.number;
if (wk) { const nx = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=${wk + 1}`)).json(); evs = [...evs, ...(nx.events || []).filter((e) => e.status?.type?.state === 'pre')]; }
console.log('EVENTS', evs.length, evs.slice(0, 6).map((e) => e.shortName + ' ' + e.date).join(' | '));
const tryIds = [100, 38, 58, 59, 1001, 1002, 1003, 1004, 200, 2000, 25, 31, 36, 40, 41, 43, 45, 47, 1008, 1009, 1010, 1011];
for (const e of evs.slice(0, 4)) {
  const od = await (await fetch(`${base}/events/${e.id}/competitions/${e.id}/odds`)).json();
  console.log('GAMELINE PROVIDERS', e.shortName, JSON.stringify((od.items || []).map((x) => [x.provider?.id, x.provider?.name])));
  const ids = [...new Set([...tryIds.map(String), ...(od.items || []).map((x) => String(x.provider?.id))])];
  const found = [];
  for (const id of ids) {
    const r = await fetch(`${base}/events/${e.id}/competitions/${e.id}/odds/${id}/propBets?limit=1000`);
    if (!r.ok) continue;
    const j = await r.json(); if (!j.count) continue;
    const items = j.items || [];
    const priced = items.filter((x) => x.odds?.american?.value != null || x.current?.over?.american != null).length;
    const types = [...new Set(items.map((x) => x.type?.name))].slice(0, 12);
    found.push(`${id}: ${j.count} props, ${priced} priced on page 1 | ${types.join('; ')}`);
  }
  console.log('PROPS', e.shortName, found.length ? found.join(' || ') : 'none');
}
// Same check for NBA as a control (DraftKings prices there still work).
const nb = await (await fetch('https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard')).json();
const ne = (nb.events || []).find((e) => e.status?.type?.state === 'pre');
if (ne) {
  const od = await (await fetch(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${ne.id}/competitions/${ne.id}/odds`)).json();
  console.log('NBA PROVIDERS', ne.shortName, JSON.stringify((od.items || []).map((x) => [x.provider?.id, x.provider?.name])));
}
