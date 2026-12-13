// Diagnostic: NFL props as published vs ESPN's current DraftKings lines; injury flags.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).json();
console.log('UPDATED', D.updated);
const nfl = D.props.filter((p) => p.league === 'NFL');
const priced = nfl.filter((p) => p.dk.over != null);
console.log('NFL props', nfl.length, 'priced', priced.length, 'stats', JSON.stringify(priced.reduce((o, p) => ((o[p.stat] = (o[p.stat] || 0) + 1), o), {})));
const inj = nfl.filter((p) => p.injury); const byStatus = {}; for (const p of inj) byStatus[p.injury.status] = (byStatus[p.injury.status] || 0) + 1;
console.log('INJ flagged props', inj.length, JSON.stringify(byStatus));
const seen = new Set();
for (const p of inj) { if (seen.has(p.player)) continue; seen.add(p.player); if (seen.size > 25) break; console.log('INJ', p.player, p.team, '|', p.injury.status, '|', (p.injury.note || '').slice(0, 80), '| official', p.injury.official); }
// ESPN current lines for the priced props
const byGame = {};
for (const p of priced) (byGame[p.gameId] ||= []).push(p);
let same = 0, diff = 0; const diffs = [];
for (const [gid, ps] of Object.entries(byGame)) {
  const items = [];
  for (let page = 1; page <= 3; page++) {
    const j = await (await fetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${gid}/competitions/${gid}/odds/100/propBets?limit=1000&page=${page}`)).json();
    items.push(...(j.items || [])); if (page >= (j.pageCount || 1)) break;
  }
  const map = { rec_yds: /Receiving Yards/, pass_yds: /Total Passing Yards/ };
  for (const p of ps) {
    const re = map[p.stat]; if (!re) continue;
    const it = items.find((x) => re.test(x.type?.name || '') && !/Longest/.test(x.type?.name) && (x.athlete?.$ref || '').includes(`/athletes/${p.athleteId}?`));
    const cur = it?.current?.target?.value;
    if (cur == null) continue;
    if (cur === p.dk.line) same++; else { diff++; if (diffs.length < 25) diffs.push(`${p.player} ${p.stat} app ${p.dk.line} (updated ${p.dk.updated}) vs ESPN now ${cur}`); }
  }
}
console.log('LINES same', same, 'different', diff); for (const d of diffs) console.log('DIFF', d);
const top = priced.map((p) => ({ p, side: p.fairOver >= 0.5 ? 'Over' : 'Under', prob: Math.max(p.fairOver, 1 - p.fairOver) })).sort((a, b) => b.prob - a.prob).slice(0, 15);
for (const t of top) console.log('TOP', t.p.player, t.p.stat, 'line', t.p.line, 'dk', t.p.dk.line, t.p.dk.over, t.p.dk.under, 'fair', t.p.fairOver, 'pp', JSON.stringify(t.p.pp), 'role', t.p.role, 'books', (t.p.market?.books || []).map((b) => b.book + ':' + b.line + ':' + b.fair).join(','));
const g = D.games.filter((x) => x.league === 'NFL' && x.state === 'pre').slice(0, 3).map((x) => `${x.away.abbr}@${x.home.abbr} ${x.lines?.details} ou ${x.lines?.total}`);
console.log('GAMES', g.join(' | '));
