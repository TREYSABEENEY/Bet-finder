const J = async (u) => { const r = await fetch(u); if (!r.ok) { console.log('HTTP', r.status, u); return null; } return r.json(); };
const D = await J('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now());
console.log('updated', D.updated, 'unknown', JSON.stringify(D.unknownStats || D.unknown || null));
const sc = {}; for (const p of D.props.filter((p) => p.league === 'NHL')) { const k = p.stat; (sc[k] ||= { n: 0, rank: {} }).n++; sc[k].rank[p.tier || p.rank || '?'] = (sc[k].rank[p.tier || p.rank || '?'] || 0) + 1; }
console.log('NHL PROPS', JSON.stringify(sc));
const g0 = D.games.filter((g) => g.league === 'NHL'); for (const g of g0) console.log('GAME', g.id, g.away.abbr, g.home.abbr, g.start, g.state, 'TT', JSON.stringify(g.more?.teamTotals || []), 'form', JSON.stringify(g.form?.home?.last10 || null));
const mk = {}; for (const g of g0) for (const x of [...(g.more?.oneway || []), ...(g.more?.periods || [])]) mk[x.market] = (mk[x.market] || 0) + 1; console.log('MORE', JSON.stringify(mk));
for (const p of D.props.filter((p) => p.league === 'NHL' && p.stat === 'saves').slice(0, 2)) console.log('SAVES', JSON.stringify(p));
const evs = [];
for (const d of [0, 1]) { const day = new Date(Date.now() - 6 * 3600e3 + d * 86400e3).toISOString().slice(0, 10).replace(/-/g, ''); const sb = await J(`https://site.web.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=${day}`); evs.push(...(sb?.events || []).filter((x) => x.status.type.state === 'pre').slice(0, 3)); }
for (const e of evs) { const by = {}; const ids = {};
  for (let page = 1; page <= 4; page++) { const j = await J(`https://sports.core.api.espn.com/v2/sports/hockey/leagues/nhl/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000&page=${page}`); if (!j) break;
    for (const x of j.items || []) { const t = x.type?.name || '?'; (by[t] ||= []).push(x); } if (page >= (j.pageCount || 1)) break; }
  console.log('== EVENT', e.shortName, e.date, e.id);
  for (const [t, l] of Object.entries(by)) console.log('TYPE', t, '| n', l.length, '| priced', l.filter((x) => x.odds?.american?.value != null).length, '| athletes', new Set(l.map((x) => x.athlete?.$ref).filter(Boolean)).size, '|', l.slice(0, 4).map((x) => `${x.athlete ? 'P' + x.athlete.$ref.match(/athletes\/(\d+)/)?.[1] : x.team ? 'T' : '-'} ${x.current?.target?.displayValue ?? x.odds?.total?.value} ${x.odds?.american?.value}`).join('; '));
}
for (const [n, id] of [['skater McDavid', 3895074], ['goalie Hellebuyck', 3020225]]) { const j = await J(`https://site.web.api.espn.com/apis/common/v3/sports/hockey/nhl/athletes/${id}/gamelog`); console.log('LOG', n, JSON.stringify(j?.names), JSON.stringify(j?.seasonTypes?.[0]?.categories?.[0]?.events?.[0])); }
const y = new Date(Date.now() - 30 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ''); const sb = await J(`https://site.web.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=${y}`);
const f = (sb?.events || []).find((x) => x.status.type.state === 'post'); if (f) { const s = await J(`https://site.web.api.espn.com/apis/site/v2/sports/hockey/nhl/summary?event=${f.id}`); for (const t of s?.boxscore?.players || []) for (const c of t.statistics || []) console.log('BOX', t.team.abbreviation, c.name, JSON.stringify(c.keys || c.names), JSON.stringify(c.athletes?.[0]?.stats)); }
