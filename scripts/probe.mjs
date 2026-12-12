// Diagnostic: college basketball / college football data on ESPN.
const L = { NCAAB: ['basketball', 'mens-college-basketball'], NCAAF: ['football', 'college-football'] };
for (const [lg, [sp, lc]] of Object.entries(L)) {
  for (const q of ['', '?groups=50&limit=400', '?groups=80&limit=400']) {
    const r = await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${sp}/${lc}/scoreboard${q}`); const j = r.ok ? await r.json() : null;
    const evs = j?.events || [];
    console.log('COL', lg, q || '(default)', r.status, evs.length, 'games', evs.slice(0, 3).map((e) => e.shortName + ' ' + e.date).join(' | '), 'withOdds', evs.filter((e) => e.competitions?.[0]?.odds?.length).length);
    if (!q || !evs.length) continue;
    let withProps = 0, priced = 0, checked = 0; const types = {};
    for (const e of evs.filter((e) => e.status?.type?.state === 'pre').slice(0, 25)) {
      checked++;
      const pr = await fetch(`https://sports.core.api.espn.com/v2/sports/${sp}/leagues/${lc}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000`);
      if (!pr.ok) continue; const pj = await pr.json(); if (!pj.count) continue;
      withProps++; for (const it of pj.items || []) { types[it.type?.name] = (types[it.type?.name] || 0) + 1; if (it.odds?.american?.value != null) priced++; }
    }
    console.log('COLPROPS', lg, q, 'checked', checked, 'games with props', withProps, 'priced items', priced, JSON.stringify(types).slice(0, 500));
  }
  const inj = await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${sp}/${lc}/injuries`); console.log('COLINJ', lg, inj.status, (await inj.text()).slice(0, 150));
}
