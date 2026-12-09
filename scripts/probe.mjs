// Diagnostic: shapes of ESPN soccer milestone / goalscorer prop items.
const code = 'eng.1';
const sb = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=20261213`)).json();
const e = sb.events[0];
const all = [];
for (let page = 1; page <= 3; page++) {
  const j = await (await fetch(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${code}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000&page=${page}`)).json();
  all.push(...(j.items || [])); if (page >= (j.pageCount || 1)) break;
}
console.log('SH', e.shortName, all.length);
const seen = {};
for (const it of all) {
  const t = it.type?.name; seen[t] = (seen[t] || 0) + 1;
  if (/Shots on Target Milestones|Shots Milestones|Anytime Goalscorer|Assists Milestones|Goalkeeper Saves|Saves/.test(t) && seen[t] <= 4) { const { competition, provider, ...rest } = it; console.log('SHITEM', JSON.stringify(rest).slice(0, 600)); }
}
console.log('SHTYPES', JSON.stringify(seen));
const a = await (await fetch('https://sports.core.api.espn.com/v2/sports/soccer/leagues/eng.1/seasons/2026/athletes/72487')).json();
console.log('SHATH', a.displayName, a.team?.$ref, a.position?.abbreviation);
const gl = await (await fetch('https://site.web.api.espn.com/apis/common/v3/sports/soccer/eng.1/athletes/72487/gamelog')).json();
console.log('SHGL', JSON.stringify(gl.names || gl.labels), JSON.stringify(Object.keys(gl)), JSON.stringify(gl.seasonTypes?.[0]?.categories?.[0]?.events?.slice?.(0, 2) || '').slice(0, 500));
console.log('SHGLEV', JSON.stringify(Object.values(gl.events || {})[0] || '').slice(0, 400));
