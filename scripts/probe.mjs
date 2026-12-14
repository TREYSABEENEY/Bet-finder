// Diagnostic: every DraftKings market type ESPN carries per sport, how it's shaped, and a sample.
const L = { NBA: ['basketball', 'nba'], NHL: ['hockey', 'nhl'], NFL: ['football', 'nfl'], NCAAB: ['basketball', 'mens-college-basketball'], NCAAF: ['football', 'college-football'], EPL: ['soccer', 'eng.1'] };
for (const [lg, [sp, lc]] of Object.entries(L)) {
  const q = lg === 'NCAAB' ? '?groups=50&limit=400' : lg === 'NCAAF' ? '?groups=80&limit=400' : '';
  const sb = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${sp}/${lc}/scoreboard${q}`)).json();
  let e = (sb.events || []).find((x) => x.status?.type?.state === 'pre');
  if (!e && lg === 'NFL') { const nx = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${sp}/${lc}/scoreboard?week=${(sb.week?.number || 0) + 1}`)).json(); e = (nx.events || [])[0]; }
  if (!e) { console.log('TYPES', lg, 'no upcoming game'); continue; }
  const items = [];
  for (let page = 1; page <= 4; page++) {
    const r = await fetch(`https://sports.core.api.espn.com/v2/sports/${sp}/leagues/${lc}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000&page=${page}`);
    if (!r.ok) break; const j = await r.json(); items.push(...(j.items || [])); if (page >= (j.pageCount || 1)) break;
  }
  const by = {};
  for (const x of items) { const t = x.type?.name || '?'; (by[t] ||= { n: 0, priced: 0, ath: 0, team: 0, sample: null }); const o = by[t]; o.n++; if (x.odds?.american?.value != null || x.current?.over?.american != null) o.priced++; if (x.athlete) o.ath++; if (x.team) o.team++; if (!o.sample) o.sample = JSON.stringify({ cur: x.current, odds: x.odds, team: x.team?.$ref?.split('/').pop() }).slice(0, 240); }
  console.log('TYPES', lg, e.shortName, 'items', items.length);
  for (const [t, o] of Object.entries(by)) console.log('T', lg, '|', t, '| n', o.n, 'priced', o.priced, 'athlete', o.ath, 'team', o.team, '|', o.sample);
}
