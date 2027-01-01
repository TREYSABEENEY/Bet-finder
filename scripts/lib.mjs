// Shared helpers for the data job. No outside packages needed.

export const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// Every source we try gets a line in the "sources" report the app shows,
// so you can always see what worked and what failed on the last run.
export const sourceLog = [];

export async function getText(url, { name, headers = {}, timeout = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json, text/html;q=0.9, */*;q=0.8', ...headers },
      signal: ctrl.signal,
    });
    const text = await r.text();
    if (name) sourceLog.push({ name, ok: r.ok, status: r.status, at: new Date().toISOString() });
    if (!r.ok) return null;
    return text;
  } catch (e) {
    if (name) sourceLog.push({ name, ok: false, status: String(e.message || e), at: new Date().toISOString() });
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function getJSON(url, opts) {
  const text = await getText(url, opts);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    if (opts?.name) {
      const last = sourceLog[sourceLog.length - 1];
      if (last) { last.ok = false; last.status = 'not JSON'; }
    }
    return null;
  }
}

// Run async jobs with a limit on how many go at once (be polite to free sources).
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx], idx); } catch { out[idx] = null; }
    }
  });
  await Promise.all(workers);
  return out;
}

// "Luka Dončić Jr." -> "luka doncic"
export function normName(s = '') {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- Odds math ----------

export function americanToProb(a) {
  a = Number(a);
  if (!Number.isFinite(a) || a === 0) return null;
  return a > 0 ? 100 / (a + 100) : -a / (-a + 100);
}

export function parseAmerican(s) {
  if (s == null) return null;
  const n = Number(String(s).replace('−', '-').replace('+', ''));
  return Number.isFinite(n) ? n : null;
}

// Remove the sportsbook's cut from a two-sided market. Returns fair chance of side A.
export function devig(oddsA, oddsB) {
  const a = americanToProb(oddsA);
  const b = americanToProb(oddsB);
  if (a == null || b == null) return null;
  // Power method: find k so a^k + b^k = 1. Books shade the longshot side more than the favorite,
  // and this removes the cut the way the research found fits real results best. Near-even lines come out the same.
  if (a + b <= 1) return a / (a + b);
  let lo = 1, hi = 3;
  for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (a ** k + b ** k > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2;
  return a ** k / (a ** k + b ** k);
}

// Standard normal helpers, used to estimate a fair chance at a slightly different line.
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
export function normInv(p) {
  // Acklam's approximation
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const pl = 0.02425;
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  let q, r;
  if (p < pl) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5;
  r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// Fair chance of going OVER `target`, given the book's fair over chance at `bookLine`.
// Uses a rough spread for the stat (bigger numbers swing more).
// Move a fair Over chance from the book's line to another line.
// Small count stats (line 4.5 or less): Poisson, with whole-number pushes removed. Yardage: right-skewed
// (normal on the square-root scale). Everything else: normal. The research found these shapes fit real results better.
function poisOver(lam, L) {
  // P(X > L) given no push: for a whole-number L, a result of exactly L is a push.
  let pmf = Math.exp(-lam), cdf = 0;
  const k0 = Math.floor(L);
  for (let k = 0; k <= k0; k++) { if (k > 0) pmf *= lam / k; cdf += pmf; }
  const pEq = Number.isInteger(L) ? pmf : 0;
  const over = 1 - cdf;
  return over / (1 - pEq);
}
function shiftLine(pOver, L, T, stat = '') {
  if (pOver == null) return null;
  if (L === T) return pOver;
  if (!stat.includes('yds') && L <= 4.5 && T <= 6.5 && T >= 0) {
    let lo = 0.01, hi = 40;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (poisOver(m, L) < pOver) lo = m; else hi = m; }
    return poisOver((lo + hi) / 2, T);
  }
  if (stat.includes('yds') && L > 0 && T >= 0) {
    const sd = 0.28 * L + 5;
    const sdS = sd / (2 * Math.sqrt(L));
    const mu = Math.sqrt(L) - sdS * normInv(1 - pOver);
    return 1 - normCdf((Math.sqrt(T) - mu) / sdS);
  }
  const sd = Math.max(0.7, 1.25 * Math.sqrt(Math.max(L, 0.5)));
  const mu = L - sd * normInv(1 - pOver);
  return 1 - normCdf((T - mu) / sd);
}
export function overProbAtLine(pOverAtBook, bookLine, target, code = '') {
  return shiftLine(pOverAtBook, bookLine, target, code);
}

// ---------- Stat names ----------
// Every source spells stats differently. We turn them all into one short code.
const STAT_ALIASES = {
  pts: ['points', 'player points', 'pts'],
  reb: ['rebounds', 'player rebounds', 'rebs', 'reb', 'total rebounds'],
  ast: ['assists', 'player assists', 'asts', 'ast'],
  pra: ['pts rebs asts', 'points rebounds assists', 'pts reb ast', 'pra', 'points rebounds and assists', 'points + rebounds + assists'],
  pr: ['pts rebs', 'points rebounds', 'points + rebounds'],
  pa: ['pts asts', 'points assists', 'points + assists', 'assists points'],
  ra: ['rebs asts', 'rebounds assists', 'rebounds + assists', 'assists rebounds'],
  threes: ['3 point field goals', '3 pointers', '3 pt made', '3pt made', 'threes', 'three pointers made', '3 pointers made', 'threes made', '3 point field goals made'],
  stl: ['steals'],
  blk: ['blocked shots nba', 'blocks'],
  stocks: ['blks stls', 'steals blocks', 'blocks steals', 'steals blocks', 'steals + blocks', 'blocks + steals'],
  tov: ['turnovers'],
  pass_yds: ['pass yards', 'passing yards'],
  pass_td: ['pass tds', 'passing touchdowns', 'passing tds'],
  pass_att: ['pass attempts', 'passing attempts'],
  pass_cmp: ['pass completions', 'passing completions', 'completions'],
  ints: ['int thrown', 'interceptions thrown', 'interceptions', 'passing interceptions'],
  tackles: ['tackles plus assists', 'tackles assists'], solo_tkl: ['tackles'], sacks: ['sacks'],
  kick_pts: ['kicking points'], xp: ['extra points made'], fg: ['field goals made'],
  rush_yds: ['rush yards', 'rushing yards'],
  rush_att: ['rush attempts', 'rushing attempts', 'carries'],
  rec_yds: ['receiving yards', 'rec yards', 'reception yards'],
  rec: ['receptions'],
  pass_rush_yds: ['passing rushing yards'],
  rush_rec_yds: ['rushing receiving yards', 'rushing and receiving yards', 'rush rec yds', 'rushing receiving yards', 'rush + rec yards', 'rushing + receiving yards'],
  sog: ['shots on goal', 'shots', 'player shots on goal', 'shots on goal sog'],
  saves: ['goalie saves', 'saves', 'goalkeeper saves'],
  ppp: ['powerplay points', 'power play points'],
  goals: ['goals', 'player goals'],
  hits: ['hits'],
  nhl_blk: ['blocked shots'],
};
const ALIAS_LOOKUP = new Map();
for (const [code, list] of Object.entries(STAT_ALIASES)) for (const a of list) ALIAS_LOOKUP.set(a, code);

export function statCode(raw, league) {
  if (!raw) return null;
  let s = String(raw).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[+\-_/]/g, ' ').replace(/o\/u|over\/under/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (league === 'NBA' && s === 'blocked shots') return 'blk';
  if (ALIAS_LOOKUP.has(s)) return ALIAS_LOOKUP.get(s);
  // Try again without a leading "player"
  s = s.replace(/^player /, '');
  if (ALIAS_LOOKUP.has(s)) return ALIAS_LOOKUP.get(s);
  return null;
}

export const STAT_LABEL = {
  pts: 'Points', reb: 'Rebounds', ast: 'Assists', pra: 'Pts+Rebs+Asts', pr: 'Pts+Rebs', pa: 'Pts+Asts', ra: 'Rebs+Asts',
  threes: '3-PT Made', stl: 'Steals', blk: 'Blocks', stocks: 'Blks+Stls', tov: 'Turnovers',
  pass_yds: 'Pass Yards', pass_td: 'Pass TDs', pass_att: 'Pass Attempts', pass_cmp: 'Completions', ints: 'INTs',
  rush_yds: 'Rush Yards', pass_rush_yds: 'Pass+Rush Yards', rush_att: 'Rush Attempts', rec_yds: 'Receiving Yards', rec: 'Receptions', rush_rec_yds: 'Rush+Rec Yards',
  sog: 'Shots on Goal', kick_pts: 'Kicking Points', tackles: 'Tackles+Assists', solo_tkl: 'Tackles', sacks: 'Sacks', xp: 'Extra Points', fg: 'Field Goals', saves: 'Goalie Saves', ppp: 'Power Play Points', goals: 'Goals', shots: 'Shots', sot: 'Shots on Target', soc_ast: 'Assists', hits: 'Hits', nhl_blk: 'Blocked Shots',
};

// Is The Odds API event (home, away, start) the same game as an ESPN game? Kickoff within 3 hours and both
// teams match by name: exact, or sharing a distinctive word (4+ letters, not a generic club word).
const GENERIC = new Set(['club', 'city', 'united', 'real', 'sporting', 'athletic', 'football', 'calcio', 'deportivo', 'atletico', 'saint', 'state']);
const words = (s) => normName(s).split(' ').filter((w) => w.length >= 4 && !GENERIC.has(w));
export function teamMatches(a, b) {
  const na = normName(a), nb = normName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const wb = new Set(words(b));
  return words(a).some((w) => wb.has(w));
}
export function sameGame(g, home, away, start) {
  const dt = start && g.start ? Math.abs(new Date(start) - new Date(g.start)) : 0;
  if (dt > 3 * 3600e3) return false;
  const h = teamMatches(g.home.name, home), a = teamMatches(g.away.name, away);
  if (h && a) return true;
  // One team is clearly the same club (same name, or one name inside the other) and kickoff is the same:
  // covers "Inter Milan" / "Internazionale" without pairing "Atletico Madrid" with "Real Madrid".
  const strong = (x, y) => { const p = normName(x), q = normName(y); return !!p && !!q && (p === q || p.includes(q) || q.includes(p)); };
  return (strong(g.home.name, home) || strong(g.away.name, away)) && !!start && dt <= 30 * 60e3;
}

// Power devig for any number of outcomes (soccer win/draw/win): find k so the shares raised to k sum to 1.
export function devigPower(odds) {
  const q = odds.map((x) => americanToProb(x));
  if (q.some((x) => x == null)) return null;
  const sum = (k) => q.reduce((t, x) => t + x ** k, 0);
  if (sum(1) <= 1) { const t = sum(1); return q.map((x) => x / t); }
  let lo = 1, hi = 3;
  for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; if (sum(k) > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2, t = sum(k);
  return q.map((x) => x ** k / t);
}

// Expected count (goals) that a fair Over chance at a line implies, if scoring is Poisson.
export function impliedMean(pOver, line) {
  let lo = 0.01, hi = 40;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (poisOver(m, line) < pOver) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
