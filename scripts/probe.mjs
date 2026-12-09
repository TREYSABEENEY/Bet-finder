// Diagnostic: why are NBA props missing? Checks ESPN's odds providers and prop endpoints for today's NBA games.
const get = async (u) => { try { const r = await fetch(u); return { s: r.status, j: r.ok ? await r.json() : null }; } catch (e) { return { s: 'ERR ' + e.message }; } };
const sb = await get('https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard');
const evs = sb.j?.events || [];
console.log('NBA scoreboard', sb.s, evs.length, 'games', evs.map((e) => e.id + ' ' + e.shortName + ' ' + e.date).join(' | '));
for (const e of evs.slice(0, 4)) {
  const base = `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${e.id}/competitions/${e.id}/odds`;
  const o = await get(base);
  console.log('ODDS', e.shortName, o.s, JSON.stringify((o.j?.items || []).map((i) => [i.provider?.id, i.provider?.name, i.propBets?.$ref ? 'has propBets' : ''])));
  for (const pid of [...new Set([100, ...(o.j?.items || []).map((i) => i.provider?.id)])]) {
    const pb = await get(`${base}/${pid}/propBets?limit=5`);
    console.log('  propBets provider', pid, pb.s, 'count', pb.j?.count, (pb.j?.items || [])[0]?.type?.name || '');
  }
}
// NFL check for comparison (should work).
const nf = await get('https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard');
const ne = (nf.j?.events || [])[0];
if (ne) { const pb = await get(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${ne.id}/competitions/${ne.id}/odds/100/propBets?limit=5`); console.log('NFL', ne.shortName, pb.s, pb.j?.count); }
