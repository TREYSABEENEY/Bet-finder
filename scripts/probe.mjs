// Diagnostic: does ESPN carry DraftKings player props for soccer?
const P = { EPL: 'eng.1', LALIGA: 'esp.1', UCL: 'uefa.champions' };
for (const [lg, code] of Object.entries(P)) {
  for (const day of ['20261209', '20261210', '20261213']) {
    const sb = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=${day}`)).json();
    for (const e of (sb.events || []).slice(0, 2)) {
      const r = await fetch(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${code}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000`);
      const j = r.ok ? await r.json() : null;
      const types = {}; for (const it of j?.items || []) types[it.type?.name] = (types[it.type?.name] || 0) + 1;
      const priced = (j?.items || []).filter((i) => i.odds?.american?.value != null).length;
      console.log('SOC', lg, day, e.shortName, e.status?.type?.name, r.status, 'count', j?.count, 'priced', priced, JSON.stringify(types).slice(0, 600));
      if (j?.items?.[0]) { const { competition, provider, ...rest } = j.items[0]; console.log('SOCITEM', JSON.stringify(rest).slice(0, 700)); }
    }
  }
}
// Soccer athlete game log available?
const gl = await fetch('https://site.web.api.espn.com/apis/common/v3/sports/soccer/eng.1/athletes/253989/gamelog');
console.log('SOCGAMELOG', gl.status, (await gl.text()).slice(0, 400));
