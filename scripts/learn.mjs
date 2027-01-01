// Self-learning: the app grades its own picks and slowly adjusts how much it trusts each signal.
//
// How it works, in plain terms:
// 1. Every pick is saved with the signals that were true when it was made (hot form, good matchup,
//    teammate out, questionable tag, bad weather, other books agree, ...) and the chance the market gave it.
// 2. After the game, the pick is graded (win/loss) and compared with the closing line (CLV).
// 3. Calibration: if picks the app called 55% only win 50%, future chances are pulled down (and vice versa).
//    On the graded record this matters most for thin edges: picks the market put at 54-55% won under 50%.
// 4. Signal weights: a ridge regression on the graded history finds how many points each signal is
//    really worth on top of the market price. Results (noisy) and closing-line value (fast, steady) are both used.
// 5. Research head start: injury and weather signals start from small, published-research values (PRIORS)
//    instead of zero, so they count from day one. The graded results then pull them up or down.
// Guards against fooling itself on small samples:
//  - nothing learned turns on before MIN_GRADED graded picks; a signal needs MIN_SIGNAL picks of its own;
//  - every estimate is shrunk toward its research value or "no effect" (ridge penalty = that many pseudo-picks);
//  - each signal is capped at ±3 points and the total adjustment at ±5 points;
//  - day-by-day replay test: for each recent day it learns only from the days before and scores that day.
//    Calibration stays on only if it is at least as accurate as the market AND the picks it keeps beat the
//    picks it drops. Signal weights stay on only if they beat calibration alone. Otherwise each switches off
//    by itself (research values for injury and weather still apply, they're tiny and capped);
//  - the fit is redone once a day from scratch.

export const MIN_GRADED = 150;
export const MIN_SIGNAL = 40;
const RIDGE_OUTCOME = 250; // pseudo-picks of "no effect" for win/loss (very noisy)
const RIDGE_CLV = 60; // CLV is much less noisy, so it needs less shrinkage
const CAP_SIGNAL = 0.03;
const CAP_TOTAL = 0.05;

export const SIGNALS = {
  formFor: 'Hot form (hit 7+ of last 10)',
  formAgainst: 'Cold form (hit 3 or fewer of last 10)',
  matchupFor: 'Good matchup history (3+ games)',
  matchupAgainst: 'Bad matchup history (3+ games)',
  teammateOut: 'Teammate out boost',
  booksAgree: '2+ other books agree',
  dkOnly: 'Only DraftKings priced',
  highHold: 'High book cut (over 8%)',
  moveFor: 'Line moved toward the pick',
  moveAgainst: 'Line moved against the pick',
  b2b: 'Team on a back-to-back',
  home: 'Home game',
  over: 'Over picks',
  under: 'Under picks',
  bigProb: 'Big favorite (60%+)',
  pp: 'PrizePicks line',
  questionable: 'Player listed questionable (More picks)',
  weatherOver: 'Bad weather, More pick (passing, catching, kicking)',
  weatherUnder: 'Bad weather, Less pick (passing, catching, kicking)',
};

// Research head start (chance points; 0.01 = 1 point). Sources and reasoning: docs/injury-weather-research.md.
// - questionable: NBA "questionable" players play only about half the time (48-56%), and when they play some are
//   on limited minutes. A sit is usually a void, a limited game sinks a More pick. Books only "split the difference".
// - weather: outdoor NFL games with 10+ mph wind or rain lose about 5-15% of passing yards; unders hit 55-59% against
//   the CLOSING total over 2,700+ games, so the market under-adjusts, and props move later than totals.
export const PRIORS = { questionable: -0.01, weatherOver: -0.015, weatherUnder: 0.01 };
const WEATHER_STATS = /pass|rec|kick|fg|xp/;

// Which signals are on for this prop if bet on `side`. Uses only what was known before the game.
export function signalsOf(p, side, g, breakeven = 0.542) {
  const s = [];
  const over = side === 'Over';
  const agree = (r) => (over ? r >= 0.7 : r <= 0.3);
  const against = (r) => (over ? r <= 0.3 : r >= 0.7);
  const h = p.hits;
  if (h?.l10 != null && (h.last10 || []).length >= 8) { if (agree(h.l10)) s.push('formFor'); else if (against(h.l10)) s.push('formAgainst'); }
  if (h?.vsOppN >= 3 && h.vsOpp != null) { if (agree(h.vsOpp)) s.push('matchupFor'); else if (against(h.vsOpp)) s.push('matchupAgainst'); }
  if ((p.without || []).some((w) => w.wo?.n >= 3 && agree(w.wo.hit / w.wo.n))) s.push('teammateOut');
  const bks = p.market?.books || [];
  if (!bks.length) s.push('dkOnly');
  else if (bks.filter((b) => (over ? b.fair : 1 - b.fair) >= breakeven).length >= 2) s.push('booksAgree');
  const impl = (o) => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
  if (p.dk?.over != null && p.dk?.under != null && impl(p.dk.over) + impl(p.dk.under) - 1 > 0.08) s.push('highHold');
  if (p.dk?.openFairOver != null && p.dk?.openLine === p.dk?.line && p.dk.fairOver != null) {
    const mv = (p.dk.fairOver - p.dk.openFairOver) * (over ? 1 : -1);
    if (mv >= 0.02) s.push('moveFor'); else if (mv <= -0.02) s.push('moveAgainst');
  }
  if (g && p.team) {
    const home = g.home?.abbr === p.team;
    if (home) s.push('home');
    if ((home && g.homeB2B) || (!home && g.awayB2B)) s.push('b2b');
  }
  if (over && /questionable|day-to-day|game.time|gtd/i.test(p.injury?.status || '')) s.push('questionable');
  // Outdoor football only: never domes, retractable roofs, basketball or hockey.
  if (g?.wx?.impact && /^(NFL|NCAAF)$/.test(g.league || '') && g.indoor === false && !g.roof && WEATHER_STATS.test(p.stat || '')) s.push(over ? 'weatherOver' : 'weatherUnder');
  s.push(over ? 'over' : 'under');
  const prob = over ? p.fairOver : 1 - p.fairOver;
  if (prob >= 0.6) s.push('bigProb');
  if (p.pp) s.push('pp');
  return s;
}

const logit = (p) => Math.log(p / (1 - p));
const sigm = (x) => 1 / (1 + Math.exp(-x));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// logit(true) = a * logit(said) + b, fitted by Newton steps with a ridge pull toward a=1, b=0.
function fitCalibration(rows) {
  let a = 1, b = 0;
  const lam = RIDGE_OUTCOME;
  for (let it = 0; it < 25; it++) {
    let ga = lam * (a - 1), gb = lam * b, haa = lam, hab = 0, hbb = lam;
    for (const r of rows) {
      const x = logit(clamp(r.p, 0.02, 0.98));
      const q = sigm(a * x + b), w = q * (1 - q), e = q - r.y;
      ga += e * x; gb += e; haa += w * x * x; hab += w * x; hbb += w;
    }
    const det = haa * hbb - hab * hab;
    if (!det) break;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a -= da; b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-7) break;
  }
  return { a: clamp(a, 0.5, 1.5), b: clamp(b, -0.3, 0.3) };
}
const calibrate = (cal, p) => (cal ? sigm(cal.a * logit(clamp(p, 0.02, 0.98)) + cal.b) : p);

// Ridge regression of target on 0/1 signal columns: (X'X + λI) w = X't. Handles overlapping signals.
function ridge(rows, keys, target, lam) {
  const k = keys.length, A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? lam : 0))), v = new Array(k).fill(0);
  const idx = Object.fromEntries(keys.map((x, i) => [x, i]));
  for (const r of rows) {
    const t = target(r); if (t == null) continue;
    const on = r.sig.map((x) => idx[x]).filter((i) => i != null);
    for (const i of on) { v[i] += t; for (const j of on) A[i][j] += 1; }
  }
  // Gaussian elimination (matrix is small and positive definite).
  for (let c = 0; c < k; c++) {
    const piv = A[c][c];
    for (let r = c + 1; r < k; r++) { const f = A[r][c] / piv; if (!f) continue; for (let j = c; j < k; j++) A[r][j] -= f * A[c][j]; v[r] -= f * v[c]; }
  }
  const w = new Array(k).fill(0);
  for (let r = k - 1; r >= 0; r--) { let s = v[r]; for (let j = r + 1; j < k; j++) s -= A[r][j] * w[j]; w[r] = s / A[r][r]; }
  return Object.fromEntries(keys.map((x, i) => [x, w[i]]));
}

const r3 = (x) => Math.round(x * 1000) / 1000;
const r4 = (x) => Math.round(x * 10000) / 10000;
const brier = (rows, f) => rows.reduce((s, r) => s + (f(r) - r.y) ** 2, 0) / rows.length;
const winPct = (l) => (l.length ? r3(l.reduce((s, r) => s + r.y, 0) / l.length) : null);
const KEYS = Object.keys(SIGNALS);
const priorSum = (sig) => sig.reduce((s, k) => s + (PRIORS[k] || 0), 0);

// Learn calibration and signal weights from these rows. Weights start at the research value (or 0) and
// only move away from it as far as the graded picks push them.
function core(all) {
  const cal = fitCalibration(all);
  const rs = all.filter((r) => !r.partial);
  const cnt = Object.fromEntries(KEYS.map((k) => [k, rs.filter((r) => r.sig.includes(k)).length]));
  const weights = {};
  if (rs.length >= 100) {
    const dO = ridge(rs, KEYS, (r) => r.y - calibrate(cal, r.p) - priorSum(r.sig), RIDGE_OUTCOME);
    const clvRows = rs.filter((r) => r.clv != null);
    // CLV is centered: the overall level is the calibration's job, here we only want which signals beat the close more.
    const clvMean = clvRows.length ? clvRows.reduce((a, r) => a + r.clv, 0) / clvRows.length : 0;
    const dC = clvRows.length >= MIN_GRADED ? ridge(clvRows, KEYS, (r) => r.clv - clvMean, RIDGE_CLV) : null;
    for (const k of KEYS) if (cnt[k] >= MIN_SIGNAL) weights[k] = r3(clamp((PRIORS[k] || 0) + (dC ? 0.5 * dO[k] + 0.5 * dC[k] : dO[k]), -CAP_SIGNAL, CAP_SIGNAL));
  }
  // Too few picks of its own yet: a research signal keeps its research value.
  for (const k of Object.keys(PRIORS)) if (weights[k] == null) weights[k] = PRIORS[k];
  return { cal, weights };
}

// Day-by-day replay: for each recent day, learn only from earlier days and score that day's picks.
// This is the honest test of whether learning helps, because every score is on picks it hadn't seen.
function replay(rows, be, maxDays = 14) {
  const day = (r) => String(r.start).slice(0, 10);
  const days = [...new Set(rows.map(day))].sort();
  const test = [], tested = [];
  for (const d of days.slice(-maxDays)) {
    const train = rows.filter((r) => day(r) < d);
    if (train.length < MIN_GRADED) continue;
    const m = core(train);
    for (const r of rows.filter((x) => day(x) === d)) {
      test.push({ ...r, qc: calibrate(m.cal, r.p), qf: adjusted({ calOn: true, cal: m.cal, weights: m.weights }, r.p, r.sig) });
    }
    tested.push(d);
  }
  if (!test.length) return null;
  const keptC = test.filter((r) => r.qc >= be), dropC = test.filter((r) => r.qc < be);
  const keptF = test.filter((r) => r.qf >= be), dropF = test.filter((r) => r.qf < be);
  return {
    tested: test.length, days: tested.length, from: tested[0], to: tested[tested.length - 1],
    brierMarket: r4(brier(test, (r) => r.p)), brierCal: r4(brier(test, (r) => r.qc)), brierLearned: r4(brier(test, (r) => r.qf)),
    winAll: winPct(test),
    cal: { kept: keptC.length, keptWin: winPct(keptC), dropped: dropC.length, droppedWin: winPct(dropC) },
    full: { kept: keptF.length, keptWin: winPct(keptF), dropped: dropF.length, droppedWin: winPct(dropF) },
  };
}

// archive: [{ t, start, league, stat, side, p, sig, y (1 win / 0 loss), clv (close.prob - p, or null) }]
export function fit(archive, now = new Date(), be = 0.542) {
  // Picks graded before signals were saved still count for calibration (are 58% picks really 58%?), not for signal weights.
  const rows = archive.filter((r) => r.y === 0 || r.y === 1).map((r) => (Array.isArray(r.sig) ? r : { ...r, sig: [], partial: true }));
  const n = rows.length;
  const withSignals = rows.filter((r) => !r.partial).length;
  const out = { at: now.toISOString(), graded: n, withSignals, minGraded: MIN_GRADED, minSignal: MIN_SIGNAL, active: false, calOn: false, sigOn: false,
    cal: null, weights: { ...PRIORS }, learned: {}, priors: PRIORS, signals: [], buckets: [] };
  // Calibration table (always shown, even before learning turns on).
  for (const [lo, hi] of [[0.5, 0.55], [0.55, 0.58], [0.58, 0.62], [0.62, 1]]) {
    const b = rows.filter((r) => r.p >= lo && r.p < hi);
    if (b.length) out.buckets.push({ range: hi === 1 ? `${Math.round(lo * 100)}%+` : `${Math.round(lo * 100)}–${Math.round(hi * 100)}%`, n: b.length, said: r3(b.reduce((s, r) => s + r.p, 0) / b.length), hit: r3(b.reduce((s, r) => s + r.y, 0) / b.length) });
  }
  if (n >= MIN_GRADED) {
    const m = core(rows);
    out.cal = m.cal; out.learned = m.weights;
    const c = replay(rows, be);
    out.check = c;
    if (!c || c.tested < 300) out.offReason = 'not enough days graded yet to test it fairly';
    else {
      // Calibration: no less accurate than the market, and the picks it keeps must win clearly more than the ones it drops.
      out.calOn = c.brierCal <= c.brierMarket + 0.0003 && c.cal.dropped >= 30 && c.cal.keptWin - c.cal.droppedWin >= 0.02 && c.cal.keptWin >= c.winAll;
      // Signal weights: must be more accurate than calibration alone on the same unseen picks.
      out.sigOn = out.calOn && c.brierLearned < c.brierCal - 0.0002;
      if (!out.calOn) out.offReason = 'on recent days, learned chances were not more accurate than the market yet';
      else if (!out.sigOn) out.sigOffReason = 'signal weights didn\'t beat calibration alone on unseen days, so only research values are used';
    }
    out.active = out.calOn;
    if (out.sigOn) out.weights = m.weights;
    else for (const k of Object.keys(PRIORS)) out.weights[k] = PRIORS[k];
  }
  for (const k of KEYS) {
    const list = rows.filter((r) => r.sig.includes(k));
    if (!list.length && PRIORS[k] == null) continue;
    const clv = list.filter((r) => r.clv != null);
    out.signals.push({ key: k, label: SIGNALS[k], n: list.length, winPct: winPct(list),
      said: list.length ? r3(list.reduce((s, r) => s + r.p, 0) / list.length) : null, clv: clv.length ? r3(clv.reduce((s, r) => s + r.clv, 0) / clv.length) : null,
      weight: out.weights[k] ?? null, learned: out.learned[k] ?? null, prior: PRIORS[k] ?? null });
  }
  out.signals.sort((a, b) => b.n - a.n);
  return out;
}

// Learned chance for a pick with market chance p and the given signals.
export function adjusted(model, p, sig) {
  if (!model) return p;
  let add = 0;
  for (const k of sig || []) add += model.weights?.[k] || 0;
  const base = model.calOn && model.cal ? calibrate(model.cal, p) : p;
  return clamp(base + clamp(add, -CAP_TOTAL, CAP_TOTAL), Math.min(p, base) - CAP_TOTAL, Math.max(p, base) + CAP_TOTAL);
}

// Points to add to each side's chance for this prop (null when nothing applies).
export function learnFor(model, p, g, breakeven) {
  if (!model || p.fairOver == null) return null;
  const res = {};
  for (const side of ['Over', 'Under']) {
    const prob = side === 'Over' ? p.fairOver : 1 - p.fairOver;
    const sig = signalsOf(p, side, g, breakeven);
    const adj = adjusted(model, prob, sig) - prob;
    const top = sig.filter((k) => model.weights[k]).sort((a, b) => Math.abs(model.weights[b]) - Math.abs(model.weights[a])).slice(0, 2)
      .map((k) => `${SIGNALS[k]} ${model.weights[k] > 0 ? '+' : ''}${(model.weights[k] * 100).toFixed(1)}`);
    if (model.calOn && model.cal && Math.abs(calibrate(model.cal, prob) - prob) >= 0.002) top.unshift(`past picks at this price ${calibrate(model.cal, prob) > prob ? '+' : ''}${((calibrate(model.cal, prob) - prob) * 100).toFixed(1)}`);
    res[side.toLowerCase()] = { adj: r3(adj), why: top.slice(0, 3) };
  }
  return Math.abs(res.over.adj) < 0.002 && Math.abs(res.under.adj) < 0.002 ? null : res;
}
