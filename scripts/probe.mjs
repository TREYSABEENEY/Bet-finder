// Diagnostic: NFL prop items for the next game, all price fields, plus the odds summary for the event.
const nf = await (await fetch('https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')).json();
const ne = nf.events.find((e) => e.status?.type?.state === 'pre');
const base = `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${ne.id}/competitions/${ne.id}/odds`;
const o = await (await fetch(base)).json();
console.log('NFLP', ne.shortName, ne.date, 'providers', JSON.stringify((o.items || []).map((i) => [i.provider?.id, i.provider?.name])));
for (const pid of (o.items || []).map((i) => i.provider?.id)) {
  const r = await fetch(`${base}/${pid}/propBets?limit=1000`); const j = r.ok ? await r.json() : null;
  const its = j?.items || [];
  const shapes = {}; for (const it of its) { const k = Object.keys(it.current || {}).sort().join('+') + '|' + Object.keys(it.odds || {}).sort().join('+'); shapes[k] = (shapes[k] || 0) + 1; }
  console.log('NFLP provider', pid, r.status, 'count', j?.count, 'shapes', JSON.stringify(shapes));
  const ex = its.find((i) => /Passing Yards/.test(i.type?.name || '')); if (ex) { const { competition, provider, ...rest } = ex; console.log('NFLPITEM', JSON.stringify(rest).slice(0, 900)); }
  const ex2 = its.find((i) => i.odds || i.current?.over); if (ex2) { const { competition, provider, ...rest } = ex2; console.log('NFLPPRICED', JSON.stringify(rest).slice(0, 900)); }
}
