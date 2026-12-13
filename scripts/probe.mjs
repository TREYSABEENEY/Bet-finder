// Diagnostic: why NFL player props on ESPN have lines but no DraftKings prices.
const sb = await (await fetch('https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')).json();
const evs = (sb.events || []).filter((e) => e.status?.type?.state === 'pre');
console.log('NFL pre games', evs.length, evs.map((e) => e.shortName + ' ' + e.date).join(' | '));
const base = (id) => `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${id}/competitions/${id}`;
for (const e of evs.slice(0, 3)) {
  const id = e.id;
  const od = await (await fetch(base(id) + '/odds')).json();
  console.log('PROVIDERS', e.shortName, JSON.stringify((od.items || []).map((x) => [x.provider?.id, x.provider?.name, !!x.propBets])));
  for (const pid of [...new Set([100, ...(od.items || []).map((x) => x.provider?.id)])]) {
    const r = await fetch(base(id) + `/odds/${pid}/propBets?limit=1000`);
    if (!r.ok) { console.log('PROPS', e.shortName, pid, r.status); continue; }
    const j = await r.json(); const items = j.items || [];
    const priced = items.filter((x) => x.odds?.american?.value != null).length;
    const curPriced = items.filter((x) => x.current?.over?.american != null || x.current?.under?.american != null).length;
    const keys = {}; for (const x of items) for (const k of Object.keys(x)) keys[k] = (keys[k] || 0) + 1;
    const oddsKeys = {}; for (const x of items) for (const k of Object.keys(x.odds || {})) oddsKeys[k] = (oddsKeys[k] || 0) + 1;
    console.log('PROPS', e.shortName, pid, 'count', j.count, 'pages', j.pageCount, 'items', items.length, 'priced', priced, 'curPriced', curPriced, 'keys', JSON.stringify(keys), 'oddsKeys', JSON.stringify(oddsKeys));
    const sample = items.find((x) => /passing yards/i.test(x.type?.name || '')) || items[0];
    if (sample) console.log('SAMPLE', pid, JSON.stringify(sample).slice(0, 1500));
    const types = {}; for (const x of items) types[x.type?.name] = (types[x.type?.name] || 0) + (x.odds?.american?.value != null ? 1000 : 1);
    console.log('TYPES', pid, JSON.stringify(types).slice(0, 1200));
  }
  // The game summary page sometimes carries odds blocks too.
  const sm = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${id}`)).json();
  console.log('SUMMARY keys', Object.keys(sm).join(','), 'pickcenter', (sm.pickcenter || []).length, 'odds', (sm.odds || []).length);
}
