// Diagnostic: why are NBA props not picks today? Reads the published data only.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now())).json();
const BE = 0.542;
const weak = new Set((D.record?.weak || []).map((w) => w.cat));
console.log('weak cats:', JSON.stringify(D.record?.weak || []));
const lgs = ['NBA', 'NCAAB'];
for (const lg of lgs) {
  const ps = D.props.filter((p) => p.league === lg);
  const r = { total: ps.length, priced: 0, stale: 0, snap: 0, weak: 0, lopsided: 0, belowBE: 0, edge: 0, withPP: 0, games: new Set(ps.map((p) => p.gameId)).size };
  for (const p of ps) {
    if (p.pp) r.withPP++;
    if (p.dk?.fairOver == null) continue; r.priced++;
    if (p.stale) { r.stale++; continue; }
    if (p.dk.snapLine != null) { r.snap++; continue; }
    if (weak.has(`${p.league}|${p.stat}|${p.pp ? 'PrizePicks' : 'DraftKings'}`)) { r.weak++; continue; }
    const fo = p.dk.fairOver; const raw = Math.max(fo, 1 - fo);
    if (raw > 0.62 && !p.pp) { r.lopsided++; continue; }
    const adj = p.learn?.[fo >= 0.5 ? 'over' : 'under']?.adj || 0;
    if (raw + adj <= BE) { r.belowBE++; continue; }
    r.edge++;
  }
  console.log(lg, JSON.stringify(r));
}
const nbaG = D.games.filter((g) => g.league === 'NBA' && g.state === 'pre');
console.log('NBA pre games', nbaG.length, nbaG.map((g) => `${g.away.abbr}@${g.home.abbr} ${g.start} props:${D.props.filter((p) => p.gameId === g.id).length}`).join(' | '));
console.log('breakeven setting in data', D.breakeven, 'learn active', D.learn?.active);
