// +EV, arbitrage and line-shopping math. Pure functions, no network.
// Fair odds come from the sharpest book we have (Pinnacle), else from the whole market's devigged average.
import { americanToProb, devig, overProbAtLine } from './lib.mjs';

export const BOOK_NAME = {
  draftkings: 'DraftKings', fanduel: 'FanDuel', betmgm: 'BetMGM', williamhill_us: 'Caesars', espnbet: 'theScore',
  betrivers: 'BetRivers', fanatics: 'Fanatics', hardrockbet: 'Hard Rock', bet365: 'bet365', pinnacle: 'Pinnacle', prizepicks: 'PrizePicks',
};
export const SHARP = 'pinnacle';
export const decimal = (a) => (a == null ? null : a > 0 ? 1 + a / 100 : 1 + 100 / -a);
export const toAmerican = (p) => (p == null || p <= 0 || p >= 1 ? null : p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);

// Two-way market at one point: rows = [{ book, a: price side A, b: price side B }]
// Returns fair chance of side A, and where it came from.
export function fairTwoWay(rows) {
  const sharp = rows.find((r) => r.book === SHARP && r.a != null && r.b != null);
  if (sharp) return { pA: devig(sharp.a, sharp.b), src: 'Pinnacle', n: 1 };
  const ok = rows.filter((r) => r.a != null && r.b != null);
  if (ok.length < 3) return null; // too thin to trust a market average
  const ps = ok.map((r) => devig(r.a, r.b)).filter((x) => x != null).sort((x, y) => x - y);
  // Trimmed mean: drop the highest and lowest when we have 5+ books.
  const use = ps.length >= 5 ? ps.slice(1, -1) : ps;
  return { pA: use.reduce((s, x) => s + x, 0) / use.length, src: `${ok.length}-book average`, n: ok.length };
}

// One sportsbook price vs a fair chance. EV per $1 staked.
export const evOf = (fairP, price) => fairP * decimal(price) - 1;
// Quarter-Kelly stake as a share of bankroll.
export function quarterKelly(fairP, price) {
  const b = decimal(price) - 1;
  const f = (fairP * b - (1 - fairP)) / b;
  return f > 0 ? r3(f / 4) : 0;
}

// Normalise The Odds API game odds into markets: { key, label, point, sides: [A, B], rows }
export function gameMarkets(ev) {
  const out = [];
  const books = ev.bookmakers || [];
  const get = (b, key) => b.markets?.find((m) => m.key === key)?.outcomes || [];
  // Moneyline
  out.push({ market: 'Moneyline', point: null, sides: [ev.away_team, ev.home_team],
    rows: books.map((b) => { const o = get(b, 'h2h'); return { book: b.key, a: o.find((x) => x.name === ev.away_team)?.price ?? null, b: o.find((x) => x.name === ev.home_team)?.price ?? null, at: b.last_update }; }) });
  // Spreads and totals: group by point (books can hang different numbers)
  const byPoint = (key, nameA, nameB, label) => {
    const pts = new Map();
    for (const b of books) {
      const o = get(b, key);
      const A = o.find((x) => x.name === nameA), B = o.find((x) => x.name === nameB);
      if (!A || !B) continue;
      const k = A.point;
      (pts.get(k) || pts.set(k, []).get(k)).push({ book: b.key, a: A.price, b: B.price, at: b.last_update });
    }
    for (const [pt, rows] of pts) out.push({ market: label, point: pt, sides: key === 'totals' ? ['Over', 'Under'] : [nameA, nameB], rows });
  };
  byPoint('spreads', ev.away_team, ev.home_team, 'Spread');
  byPoint('totals', 'Over', 'Under', 'Total');
  return out;
}

// Find +EV bets, arbitrage and best prices in a list of markets.
// Each market: { id, league, game, start, market, point, sides, rows, kind: 'game'|'prop', player? }
export function scan(markets, { minEv = 0.005 } = {}) {
  const evs = [], arbs = [], best = [];
  for (const m of markets) {
    const rows = m.rows.filter((r) => r.a != null || r.b != null);
    if (!rows.length) continue;
    // Best price each side (line shopping)
    const bettable = rows.filter((r) => r.book !== SHARP); // Pinnacle isn't legal in most US states
    const bestA = bettable.filter((r) => r.a != null).sort((x, y) => decimal(y.a) - decimal(x.a))[0];
    const bestB = bettable.filter((r) => r.b != null).sort((x, y) => decimal(y.b) - decimal(x.b))[0];
    const fair = fairTwoWay(rows);
    best.push({ ...pick(m), bestA: bestA && { book: bestA.book, price: bestA.a }, bestB: bestB && { book: bestB.book, price: bestB.b }, fairA: r3(fair?.pA), fairSrc: fair?.src || null, books: rows.filter((r) => !r.synthetic).length, prices: rows.filter((r) => !r.synthetic).map((r) => ({ book: r.book, a: r.a, b: r.b })) });
    // Arbitrage: best A + best B at different books pay more than they cost
    if (bestA && bestB && bestA.book !== bestB.book) {
      const inv = 1 / decimal(bestA.a) + 1 / decimal(bestB.b);
      if (inv < 1) {
        const stakeA = (1 / decimal(bestA.a)) / inv;
        arbs.push({ ...pick(m), profit: r3(1 / inv - 1), a: { book: bestA.book, price: bestA.a, stake: r3(stakeA) }, b: { book: bestB.book, price: bestB.b, stake: r3(1 - stakeA) } });
      }
    }
    if (!fair) continue;
    for (const r of rows) {
      if (r.book === SHARP) continue; // Pinnacle is the yardstick, not a place most US bettors can bet
      for (const [side, price, p] of [[0, r.a, fair.pA], [1, r.b, 1 - fair.pA]]) {
        if (price == null) continue;
        const ev = evOf(p, price);
        if (ev >= minEv && ev < 0.25) { // >25% is almost always a stale or bad price
          evs.push({ ...pick(m), side: m.sides[side], book: r.book, price, fairP: r3(p), fairOdds: toAmerican(p), ev: r3(ev), kelly: quarterKelly(p, price), fairSrc: fair.src, at: r.at || null });
        }
      }
    }
  }
  evs.sort((x, y) => y.ev - x.ev);
  arbs.sort((x, y) => y.profit - x.profit);
  return { evs, arbs, best };
}
const pick = (m) => ({ id: m.id, league: m.league, game: m.game, gameId: m.gameId || null, start: m.start, kind: m.kind, market: m.market, point: m.point, sides: m.sides, player: m.player || null, athleteId: m.athleteId || null });

// Player props from several books (each book may hang a different line).
// rows: [{ book, line, over, under }] for one player + stat. Fair is measured at each book's own line.
export function propMarkets(list) {
  // Group by player+stat, then by line, so same-line prices compare directly.
  const out = [];
  for (const g of list) {
    const byLine = new Map();
    for (const r of g.rows) (byLine.get(r.line) || byLine.set(r.line, []).get(r.line)).push({ book: r.book, a: r.over, b: r.under, at: r.at });
    // Pinnacle at another line still helps: shift its fair chance to this line.
    const pin = g.rows.find((r) => r.book === SHARP);
    for (const [line, rows] of byLine) {
      const m = { ...g.meta, market: g.meta.statLabel, point: line, sides: ['Over', 'Under'], rows, kind: 'prop' };
      if (pin && pin.line !== line && !rows.some((r) => r.book === SHARP)) {
        const pO = overProbAtLine(devig(pin.over, pin.under), pin.line, line, g.meta.stat || '');
        // Put a synthetic Pinnacle row at this line so fairTwoWay uses it.
        if (pO != null) rows.push({ book: SHARP, a: probToPrice(pO), b: probToPrice(1 - pO), synthetic: true });
      }
      out.push(m);
    }
  }
  return out;
}
const probToPrice = (p) => toAmerican(Math.min(0.99, Math.max(0.01, p)));
export { americanToProb };
