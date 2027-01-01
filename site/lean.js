// The app's game picks (total, spread, winner). Shared by the app (loaded before app.js) and the data job
// (scripts/fetch.mjs runs this same file), so the picks the app shows are exactly the picks that get graded.
const LEAN_SOCCER = new Set(['EPL', 'LALIGA', 'UCL']);
function leanImpl(a) { return a == null ? null : a < 0 ? -a / (-a + 100) : 100 / (a + 100); }
function leanDevigN(arr) { // power method, same as the data job
  const q = arr.map((a) => leanImpl(a)); if (q.some((x) => x == null)) return null;
  const sum = (k) => q.reduce((t, x) => t + x ** k, 0);
  if (sum(1) <= 1) { const t = sum(1); return q.map((x) => x / t); }
  let lo = 1, hi = 3; for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; if (sum(k) > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2, t = sum(k); return q.map((x) => x ** k / t);
}
// ---------- The app's read on a game: total, spread, winner ----------
// Starts from the market (DraftKings' no-vig price; game lines are very sharp) and nudges it with the signals the
// app tracks: sharp money vs public bets, reverse line moves, line movement since the morning, NFL weather,
// referee tendencies, back-to-backs and better prices at other books. Each signal is worth 1 to 1.5 percentage points and
// the total is capped, because no public signal beats a closing line by much. Labels say how little or how much to trust it.
function gameLeanCore(g, screen) {
  const L = g.lines; if (!L || g.state === 'post') return null;
  const soccer = LEAN_SOCCER.has(g.league);
  const nick = (t) => (t.name || '').split(' ').slice(-1)[0].toLowerCase();
  const isTeam = (side, t) => { const s = String(side || '').toLowerCase(); return s.includes(nick(t)) || s.split(/\s+/)[0] === String(t.abbr || '').toLowerCase(); };
  const sigsFor = (market, match) => (g.splits || []).filter((r) => r.market === market && match(r.side));
  const money = (market, match) => {
    const out = [];
    for (const r of sigsFor(market, match)) {
      const diff = r.handlePct - r.betsPct;
      if (diff >= 10) out.push([1.5, `Sharp money: ${r.handlePct}% of the money on ${r.betsPct}% of bets`]);
      if (r.open != null && r.odds != null && r.betsPct <= 40 && r.odds < r.open) out.push([1.5, `Reverse line move: price moved toward it with only ${r.betsPct}% of bets`]);
      if (r.betsPct >= 75) out.push([-0.5, `${r.betsPct}% of the public is on it (books shade these)`]);
    }
    return out;
  };
  const evFor = (market, sideIdx, point) => {
    const m = (screen || []).find((x) => x.gameId === g.id && x.market === market && (point == null || x.point == null || Math.abs(Math.abs(x.point) - Math.abs(point)) < 0.01));
    if (!m || m.fairA == null) return null;
    return sideIdx === 0 ? m.fairA : 1 - m.fairA;
  };
  const label = (pts) => (pts >= 2.5 ? 'Lean' : pts >= 1 ? 'Slight lean' : 'Coin flip');
  const pick = (name, a, b) => {
    // a, b: { side, base (no-vig chance), reasons: [[pts, text]] }
    const sc = (x) => x.reasons.reduce((s, r) => s + r[0], 0);
    const pa = Math.min(4, Math.max(-4, sc(a))), pb = Math.min(4, Math.max(-4, sc(b)));
    const probA = (a.base ?? 0.5) + (pa - pb) / 100;
    const win = probA >= 0.5 ? a : b, lose = win === a ? b : a;
    const prob = Math.min(0.6, Math.max(0.4, win === a ? probA : 1 - probA));
    const edgePts = Math.abs(sc(win) - sc(lose));
    return { name, side: win.side, key: win.key, otherKey: lose.key, prob, label: label(edgePts), reasons: [...win.reasons.filter((r) => r[0] > 0), ...lose.reasons.filter((r) => r[0] < 0)].map((r) => r[1]),
      against: [...win.reasons.filter((r) => r[0] < 0), ...lose.reasons.filter((r) => r[0] > 0)].map((r) => r[1]), ctx: [] };
  };
  const out = [];
  const F = g.form, H = F?.home?.last10, Aw = F?.away?.last10;
  const formOk = H?.n >= 5 && Aw?.n >= 5 && H.pf != null && Aw.pf != null;
  const thr = { NBA: { tot: 4, sp: 3, hfa: 2 }, NFL: { tot: 3, sp: 2.5, hfa: 1.5 }, NHL: { tot: 0.4, sp: 0.5, hfa: 0.2 }, NCAAB: { tot: 5, sp: 4, hfa: 3 }, NCAAF: { tot: 6, sp: 5, hfa: 2.5 } }[g.league];
  const rec = (s) => (s?.n ? `${s.w}-${s.l}` : '–');
  // Total
  if (L.total != null) {
    const nv = L.overOdds != null && L.underOdds != null ? leanDevigN([L.overOdds, L.underOdds]) : null;
    const o = { key: 'over', side: `Over ${L.total}`, base: nv ? nv[0] : 0.5, reasons: money('Total', (s) => /^over/i.test(s)) };
    const u = { key: 'under', side: `Under ${L.total}`, base: nv ? nv[1] : 0.5, reasons: money('Total', (s) => /^under/i.test(s)) };
    let projTot = null;
    if (formOk && thr) {
      projTot = Math.round(((H.pf + Aw.pa) / 2 + (Aw.pf + H.pa) / 2) * 10) / 10;
      const d = projTot - L.total;
      if (Math.abs(d) >= thr.tot) (d > 0 ? o : u).reasons.push([1, `Last 10 games point to about ${projTot} total (${d > 0 ? '+' : ''}${Math.round(d * 10) / 10} vs the line)`]);
    }
    if (g.open?.total != null && L.total !== g.open.total) (L.total > g.open.total ? o : u).reasons.push([1, `Total moved ${g.open.total} → ${L.total} today`]);
    if (g.wx?.impact) u.reasons.push([1.5, `Weather: ${(g.wx.notes || []).join(', ') || 'wind or rain'} usually lowers scoring`]);
    const c = g.refInfo?.crew;
    if (c && c.n >= 15 && Math.abs(c.vsLine) >= 3) (c.vsLine > 0 ? o : u).reasons.push([1, `Referees: their games finish ${c.vsLine > 0 ? '+' : ''}${c.vsLine} pts vs the total (${c.over}-${c.under}, ${c.n} games)`]);
    const fo = evFor('Total', 0, L.total);
    if (fo != null && nv) { const d = fo - nv[0]; if (Math.abs(d) >= 0.02) (d > 0 ? o : u).reasons.push([1, `Sharper books price the ${d > 0 ? 'over' : 'under'} ${Math.round(Math.abs(d) * 100)} pts better than DraftKings`]); }
    const tp = pick('Total', o, u);
    if (formOk) tp.ctx.push(`Last 10: ${g.home.abbr} scores ${H.pf}, allows ${H.pa} · ${g.away.abbr} scores ${Aw.pf}, allows ${Aw.pa}${projTot != null ? ` · projects ${projTot}` : ''}`);
    out.push(tp);
  }
  // Spread (not soccer)
  if (!soccer && L.spread != null) {
    const favAbbr = (L.details || '').split(' ')[0];
    const sp = Math.abs(L.spread);
    const line = (t) => (sp === 0 ? 'PK' : t.abbr === favAbbr ? `-${sp}` : `+${sp}`);
    const nv = L.homeSpreadOdds != null && L.awaySpreadOdds != null ? leanDevigN([L.awaySpreadOdds, L.homeSpreadOdds]) : null;
    const a = { key: 'away', side: `${g.away.abbr} ${line(g.away)}`, base: nv ? nv[0] : 0.5, reasons: money('Spread', (s) => isTeam(s, g.away)) };
    const h = { key: 'home', side: `${g.home.abbr} ${line(g.home)}`, base: nv ? nv[1] : 0.5, reasons: money('Spread', (s) => isTeam(s, g.home)) };
    let projMargin = null;
    if (formOk && thr) {
      // Home team's expected margin from last-10 point differentials plus home advantage; compare with the spread.
      projMargin = Math.round((((H.pf - H.pa) - (Aw.pf - Aw.pa)) / 2 + (g.neutral ? 0 : thr.hfa)) * 10) / 10;
      const homeLine = sp === 0 ? 0 : g.home.abbr === favAbbr ? -sp : sp;
      const cover = projMargin + homeLine;
      if (Math.abs(cover) >= thr.sp) (cover > 0 ? h : a).reasons.push([1, `Last 10 games project ${projMargin >= 0 ? g.home.abbr : g.away.abbr} by ${Math.abs(projMargin)}, ${cover > 0 ? g.home.abbr : g.away.abbr} covers by about ${Math.round(Math.abs(cover) * 10) / 10}`]);
    }
    if (g.open?.spread != null && Math.abs(L.spread) !== Math.abs(g.open.spread) && favAbbr) {
      // The favorite's number grew = money on the favorite; it shrank = money on the underdog.
      const favSide = g.away.abbr === favAbbr ? a : h, dogSide = favSide === a ? h : a;
      (Math.abs(L.spread) > Math.abs(g.open.spread) ? favSide : dogSide).reasons.push([1, `Spread moved ${Math.abs(g.open.spread)} → ${sp} today`]);
    }
    if (g.awayB2B && !g.homeB2B) h.reasons.push([1, `${g.away.abbr} played yesterday (back-to-back)`]);
    if (g.homeB2B && !g.awayB2B) a.reasons.push([1, `${g.home.abbr} played yesterday (back-to-back)`]);
    const spk = pick('Spread', a, h);
    if (formOk) spk.ctx.push(`Last 10: ${g.away.abbr} ${rec(Aw)} (${Aw.pf >= Aw.pa ? '+' : ''}${Math.round((Aw.pf - Aw.pa) * 10) / 10}/game) · ${g.home.abbr} ${rec(H)} (${H.pf >= H.pa ? '+' : ''}${Math.round((H.pf - H.pa) * 10) / 10}/game)${projMargin != null ? ` · projects ${projMargin >= 0 ? g.home.abbr : g.away.abbr} by ${Math.abs(projMargin)}` : ''}`);
    if (F?.away?.onRoad?.n && F?.home?.atHome?.n) spk.ctx.push(`${g.away.abbr} on the road ${rec(F.away.onRoad)} · ${g.home.abbr} at home ${rec(F.home.atHome)} (last 10 each)`);
    out.push(spk);
  }
  // Winner
  if (L.homeML != null && L.awayML != null) {
    const nv = soccer && L.drawML != null ? leanDevigN([L.awayML, L.homeML, L.drawML]) : leanDevigN([L.awayML, L.homeML]);
    if (nv) {
      const a = { key: 'away', side: `${g.away.abbr} to win`, base: nv[0], reasons: money('Moneyline', (s) => isTeam(s, g.away)) };
      const h = { key: 'home', side: `${g.home.abbr} to win`, base: nv[1], reasons: money('Moneyline', (s) => isTeam(s, g.home)) };
      if (formOk && Math.abs(H.w - Aw.w) >= 3) (H.w > Aw.w ? h : a).reasons.push([0.5, `Better last 10: ${g.home.abbr} ${rec(H)} vs ${g.away.abbr} ${rec(Aw)}`]);
      const hh = F?.h2h || [];
      const hw = hh.filter((x) => x.pf > x.pa).length, aw = hh.filter((x) => x.pf < x.pa).length;
      if (hh.length >= 2 && (hw === hh.length || aw === hh.length)) (hw ? h : a).reasons.push([0.5, `${hw ? g.home.abbr : g.away.abbr} won all ${hh.length} meetings this season`]);
      const sc = (x) => x.reasons.reduce((s, r) => s + r[0], 0);
      const winA = nv[0] + (sc(a) - sc(h)) / 100 > nv[1];
      const w = winA ? a : h, pw = Math.min(0.92, Math.max(0.05, (winA ? nv[0] : nv[1]) + ((winA ? 1 : -1) * (sc(a) - sc(h))) / 100));
      const draw = soccer && nv[2] != null ? nv[2] : null;
      const ctx = [];
      if (hh.length) ctx.push(`This season: ${g.home.abbr} ${hw}-${aw} vs ${g.away.abbr} (${hh.map((x) => `${x.pf}-${x.pa}`).join(', ')})`);
      else if (F) ctx.push(`No meetings yet this season`);
      out.push({ name: 'Winner', side: w.side, key: w.key, otherKey: w === a ? 'home' : 'away', ctx, prob: pw, draw, label: pw >= 0.65 ? 'Strong favorite' : pw >= 0.55 ? 'Favored' : 'Toss-up',
        reasons: [`Market says ${Math.round(pw * 100)}%${draw != null ? ` (draw ${Math.round(draw * 100)}%)` : ''}`, ...w.reasons.filter((r) => r[0] > 0).map((r) => r[1])],
        against: [...w.reasons.filter((r) => r[0] < 0), ...(w === a ? h : a).reasons.filter((r) => r[0] > 0)].map((r) => r[1]) });
    }
  }
  return out.length ? out : null;
}

// Team totals (hockey and NBA): one pick per team on the main line (closest to a coin flip). Starts from DraftKings' price with its
// cut removed; recent scoring that disagrees with the price is worth 1 point, the same as on the game total.
// Basketball (NBA): the full-game team total, overtime included; recent scoring 4+ points off the line is the lean.
function teamTotalLeans(g) {
  const mk = { NHL: /^Team Total Goals/, NBA: /^Team Total Points$/ }[g.league];
  if (!mk) return [];
  return (g.more?.teamTotals || []).filter((x) => x.main && mk.test(x.market)).map((x) => {
    const pOver = x.fairOver + (x.lean === 'Over' ? 0.01 : x.lean === 'Under' ? -0.01 : 0);
    const over = pOver >= 0.5, dir = over ? 'Over' : 'Under';
    return { name: 'Team Total', team: x.team, teamSide: x.team === g.home.abbr ? 'home' : 'away', side: `${x.team} ${dir} ${x.line}`, key: dir.toLowerCase(), line: x.line,
      prob: over ? pOver : 1 - pOver, label: x.lean === dir ? 'Slight lean' : 'Coin flip', x };
  });
}
