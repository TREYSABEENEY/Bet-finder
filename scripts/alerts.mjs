// Phone alerts through ntfy (free push app, no account). Sends one short notification per data run at most.
// Set the GitHub variable NTFY_TOPIC to turn alerts on; without it this does nothing.
const APP = 'https://treysabeeney.github.io/Bet-finder/';
const NOT_MINE = new Set(['pinnacle', 'betrivers', 'espnbet']);
const BOOK = { draftkings: 'DraftKings', fanduel: 'FanDuel', betmgm: 'BetMGM', williamhill_us: 'Caesars', fanatics: 'Fanatics', hardrockbet: 'Hard Rock', bet365: 'bet365' };
const am = (a) => (a == null ? '' : a > 0 ? `+${a}` : `${a}`);

// Build the alert lines. store = { seen: { key: isoTime } }
export function buildAlerts({ odds, props, games, history, now, BE }) {
  const out = [];
  const startOf = new Map(games.map((g) => [g.id, g]));
  const soon = (start) => { const ms = new Date(start) - now; return ms > 10 * 60e3 && ms < 18 * 3600e3; };

  // 1) New +EV bets at your books (3%+), before the game.
  for (const x of odds?.evs || []) {
    if (x.ev < 0.03 || NOT_MINE.has(x.book) || !soon(x.start)) continue;
    const name = x.side === 'Draw' ? `${x.game} draw` : x.kind === 'prop' ? `${x.player} ${x.side} ${x.point} ${x.market}` : x.market === 'Total' ? `${x.game} ${x.side} ${x.point}` : `${x.side} ${x.market === 'Spread' ? (x.point > 0 ? '+' : '') + x.point : 'ML'}`;
    out.push({ key: `ev|${x.id}|${x.side}|${x.book}`, rank: x.ev, text: `+EV ${(x.ev * 100).toFixed(1)}%: ${name} ${am(x.price)} at ${BOOK[x.book] || x.book}` });
  }
  // 2) Strong PrizePicks picks (confirmed PrizePicks line, 5%+ over break-even).
  for (const p of props) {
    const g = startOf.get(p.gameId);
    if (!g || g.state !== 'pre' || !soon(g.start) || p.role !== 'key' || p.stale || !p.pp || p.fairOver == null) continue;
    if (p.injury && /out|doubtful|suspend/i.test(p.injury.status || '')) continue;
    if (p.goalie && !p.goalie.starter) continue;
    const side = p.fairOver >= 0.5 ? 'Over' : 'Under';
    const prob = (side === 'Over' ? p.fairOver : 1 - p.fairOver) + (p.learn?.[side.toLowerCase()]?.adj || 0); // same chance the app shows
    if (prob - BE < 0.05 || prob > 0.75) continue;
    out.push({ key: `pick|${p.gameId}|${p.athleteId}|${p.stat}|${side}|${p.line}`, rank: prob - BE, text: `Pick: ${p.player} ${side === 'Over' ? 'More' : 'Less'} ${p.line} ${p.statLabel} (${Math.round(prob * 100)}%)` });
  }
  // 3) Sharp line moves in the last hour (DraftKings), before the game.
  const hourAgo = (arr) => { const old = arr.filter((x) => now - new Date(x[0]) >= 45 * 60e3 && now - new Date(x[0]) <= 3 * 3600e3); return old.length ? old[old.length - 1] : null; };
  for (const p of props) {
    const g = startOf.get(p.gameId);
    if (!g || g.state !== 'pre' || !soon(g.start) || p.role !== 'key' || p.stale) continue;
    const arr = history[`DK|${p.league}|${p.athleteId}|${p.stat}`] || [];
    const then = hourAgo(arr); if (!then) continue;
    const [, lineThen, fairThen] = then;
    const dl = p.dk.line - lineThen;
    if (Math.abs(dl) >= Math.max(1, 0.1 * lineThen)) out.push({ key: `move|${p.gameId}|${p.athleteId}|${p.stat}|${p.dk.line}`, rank: 0.04, text: `Line move: ${p.player} ${p.statLabel} ${lineThen} → ${p.dk.line} at DraftKings (money on the ${dl > 0 ? 'Over' : 'Under'})` });
    else if (dl === 0 && fairThen != null && p.dk.fairOver != null && Math.abs(p.dk.fairOver - fairThen) >= 0.08) out.push({ key: `move|${p.gameId}|${p.athleteId}|${p.stat}|${p.dk.line}|${Math.round(p.dk.fairOver * 20)}`, rank: 0.035, text: `Odds move: ${p.player} ${p.statLabel} ${p.dk.line}, Over chance ${Math.round(fairThen * 100)}% → ${Math.round(p.dk.fairOver * 100)}%` });
  }
  for (const g of games) {
    if (g.state !== 'pre' || !soon(g.start) || !g.lines) continue;
    const then = hourAgo(history[`G|${g.id}`] || []); if (!then) continue;
    const [, spThen, totThen] = then;
    if (spThen != null && g.lines.spread != null && Math.abs(g.lines.spread - spThen) >= 1.5) out.push({ key: `gmove|${g.id}|sp|${g.lines.spread}`, rank: 0.03, text: `Spread move: ${g.away.abbr} @ ${g.home.abbr} ${g.home.abbr} ${spThen > 0 ? '+' : ''}${spThen} → ${g.lines.spread > 0 ? '+' : ''}${g.lines.spread}` });
    if (totThen != null && g.lines.total != null && Math.abs(g.lines.total - totThen) >= 2) out.push({ key: `gmove|${g.id}|tot|${g.lines.total}`, rank: 0.03, text: `Total move: ${g.away.abbr} @ ${g.home.abbr} ${totThen} → ${g.lines.total}` });
  }
  return out.sort((a, b) => b.rank - a.rank);
}

export async function sendAlerts(items, store, { topic, now }) {
  store.seen ||= {};
  for (const [k, t] of Object.entries(store.seen)) if (now - new Date(t) > 2 * 86400e3) delete store.seen[k];
  const fresh = items.filter((x) => !store.seen[x.key]);
  for (const x of fresh) store.seen[x.key] = now.toISOString();
  // First run ever: remember what's already out there instead of sending a flood.
  if (!store.started) { store.started = now.toISOString(); return { sent: 0, fresh: fresh.length, seeded: true }; }
  if (!topic || !fresh.length) return { sent: 0, fresh: fresh.length };
  const top = fresh.slice(0, 6);
  const body = top.map((x) => '• ' + x.text).join('\n') + (fresh.length > 6 ? `\n+${fresh.length - 6} more in the app` : '') + '\nAlways confirm the price in the app before betting.';
  const title = `Bet Finder: ${fresh.length} new alert${fresh.length > 1 ? 's' : ''}`;
  try {
    const r = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, { method: 'POST', body, headers: { Title: title, Tags: 'moneybag', Click: APP, Priority: fresh.some((x) => x.key.startsWith('ev|') || x.key.startsWith('pick|')) ? '4' : '3' } });
    return { sent: r.ok ? top.length : 0, fresh: fresh.length, status: r.status };
  } catch (e) { return { sent: 0, fresh: fresh.length, error: e.message }; }
}
