// Diagnostic: every DraftKings market type on ESPN vs what the app shows.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now())).json();
const mapped = D.dkTypes || {};
const statCount = {}; for (const p of D.props) { const k = `${p.league}|${p.stat}`; statCount[k] = (statCount[k] || 0) + 1; }
for (const [k, v] of Object.entries(statCount)) console.log('STAT', k, v);
const more = {}; for (const g of D.games) for (const x of [...(g.more?.oneway || []), ...(g.more?.periods || []), ...(g.more?.teamTotals || [])]) more[`${g.league}|${x.market}`] = 1;
console.log('MORE', JSON.stringify(Object.keys(more)));
const L = { NBA: ['basketball', 'nba'], NHL: ['hockey', 'nhl'] };
for (const [lg, [sp, lc]] of Object.entries(L)) {
  const day = new Date(Date.now() + 86400e3).toISOString().slice(0, 10).replace(/-/g, '');
  const sb = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${sp}/${lc}/scoreboard?dates=${day}`)).json();
  const evs = (sb.events || []).filter((x) => x.status?.type?.state === 'pre').slice(0, 2);
  const by = {};
  for (const e of evs) for (let page = 1; page <= 4; page++) {
    const r = await fetch(`https://sports.core.api.espn.com/v2/sports/${sp}/leagues/${lc}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000&page=${page}`);
    if (!r.ok) break; const j = await r.json();
    for (const x of j.items || []) { const t = x.type?.name || '?'; (by[t] ||= { n: 0, priced: 0 }); by[t].n++; if (x.odds?.american?.value != null) by[t].priced++; }
    if (page >= (j.pageCount || 1)) break;
  }
  for (const [t, o] of Object.entries(by)) console.log('TYPE', lg, '|', t, '|', o.n, o.priced, '|', mapped[t] ? 'prop:' + mapped[t] : more[`${lg}|${t}`] ? 'more' : 'NOT SHOWN');
}
