// Accuracy check: compares what the app shows with independent sources. Run by hand from the Actions tab.
// Uses about 11 of The Odds API's free credits per run.
import { espnDraftKingsProps, espnGames } from './sources.mjs';
import { normName, devig, sameGame } from './lib.mjs';

const KEY = process.env.ODDS_API_KEY;
const SITE = 'https://treysabeeney.github.io/Bet-finder/data/latest.json';
const j = (u) => fetch(u, { headers: { 'User-Agent': 'bet-finder accuracy check' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const out = (...a) => console.log(...a);
const pctMatch = (n, d) => (d ? `${n}/${d} (${Math.round((n / d) * 100)}%)` : '0/0');

// ---------- 1. The published app data ----------
const D = await j(SITE + '?t=' + Date.now());
out('\n## 1. Published app data');
if (!D) out('FAIL could not load the published data');
else {
  const age = Math.round((Date.now() - new Date(D.updated)) / 60000);
  out(`Updated ${age} min ago | games ${D.games.length} | props ${D.props.length}`);
  const gm = new Map(D.games.map((g) => [g.id, g]));
  const bad = {
    fairOutOfRange: D.props.filter((p) => p.fairOver != null && (p.fairOver < 0.02 || p.fairOver > 0.98)).length,
    noTeam: D.props.filter((p) => !p.team).length,
    lowercase: D.props.filter((p) => p.player === p.player.toLowerCase()).length,
    placeholder: D.props.filter((p) => /^Player \d/.test(p.player)).length,
    finishedGame: D.props.filter((p) => gm.get(p.gameId)?.state === 'post').length,
    noGame: D.props.filter((p) => !gm.get(p.gameId)).length,
    // Only games in the next 36 hours: DraftKings posts lines for later games (e.g. Sunday NFL) before it posts prices.
    // Not counted: soccer estimates (one-way prices) and games DraftKings hasn't priced at all yet (lines first, prices later).
    oddsMissing: D.props.filter((p) => !p.est && !p.alt && D.props.some((q) => q.gameId === p.gameId && (q.dk?.over != null || q.alt)) && (p.dk.over == null || p.dk.under == null) && new Date((D.games.find((g) => g.id === p.gameId) || {}).start) - Date.now() < 36 * 3600e3).length,
  };
  const dupKeys = new Set(); let dups = 0;
  for (const p of D.props) { const k = `${p.league}|${p.athleteId}|${p.stat}|${p.gameId}`; if (dupKeys.has(k)) dups++; dupKeys.add(k); }
  bad.duplicates = dups;
  out('Problems found:', JSON.stringify(bad));
  const roles = D.props.reduce((a, p) => ((a[`${p.league} ${p.role}`] = (a[`${p.league} ${p.role}`] || 0) + 1), a), {});
  out('Roles:', JSON.stringify(roles));
  // Vig check: DK two-way markets should carry roughly 4-10% hold.
  const holds = D.props.filter((p) => !p.est && p.dk.over != null && p.dk.under != null).map((p) => { const a = (o) => (o > 0 ? 100 / (o + 100) : -o / (-o + 100)); return a(p.dk.over) + a(p.dk.under) - 1; });
  const weird = holds.filter((h) => h < 0 || h > 0.15).length;
  out(`DraftKings hold per prop: median ${(holds.sort((a, b) => a - b)[Math.floor(holds.length / 2)] * 100).toFixed(1)}%, outside 0-15%: ${weird}`);
}

// ---------- 2. DraftKings props via ESPN vs The Odds API's DraftKings feed ----------
out('\n## 2. DraftKings props: ESPN vs The Odds API (DraftKings)');
const MARKETS = { NBA: ['player_points', 'player_rebounds', 'player_assists'], NHL: ['player_shots_on_goal'] };
const STAT = { player_points: 'pts', player_rebounds: 'reb', player_assists: 'ast', player_shots_on_goal: 'sog' };
const SPORT = { NBA: 'basketball_nba', NHL: 'icehockey_nhl' };
let creditsLeft = null;
for (const lg of ['NBA', 'NHL']) {
  const games = (await espnGames(lg, new Date(Date.now() - 8 * 3600e3))).filter((g) => g.state === 'pre');
  if (!games.length) { out(`${lg}: no upcoming games to check`); continue; }
  const g = games[0];
  const { props } = await espnDraftKingsProps(lg, [g.id]);
  const evs = await j(`https://api.the-odds-api.com/v4/sports/${SPORT[lg]}/events?apiKey=${KEY}`);
  const ev = evs?.find((e) => sameGame(g, e.home_team, e.away_team, e.commence_time));
  if (!ev) { out(`${lg}: could not find ${g.away.name} @ ${g.home.name} on The Odds API`); continue; }
  const r = await fetch(`https://api.the-odds-api.com/v4/sports/${SPORT[lg]}/events/${ev.id}/odds?apiKey=${KEY}&markets=${MARKETS[lg].join(',')}&bookmakers=draftkings&oddsFormat=american`);
  creditsLeft = r.headers.get('x-requests-remaining');
  const o = await r.json();
  // Map athlete ids to names through ESPN athlete lookups for this game's props
  const names = {};
  await Promise.all([...new Set(props.map((p) => p.athleteId))].map(async (id) => {
    const a = await j(`https://sports.core.api.espn.com/v2/sports/${lg === 'NBA' ? 'basketball/leagues/nba' : 'hockey/leagues/nhl'}/athletes/${id}`);
    if (a) names[id] = normName(a.displayName);
  }));
  let compared = 0, lineSame = 0, oddsClose = 0, sideSwapped = 0, onlyOdds = 0, fresh = 0, freshClose = 0, staleN = 0;
  const isStale = (p) => { const ms = Date.parse(p.updated || ''); return Number.isFinite(ms) && Date.now() - ms > 180 * 60000; };
  const mism = [];
  for (const m of o.bookmakers?.[0]?.markets || []) {
    const byPlayer = {};
    for (const x of m.outcomes) (byPlayer[x.description] ||= {})[x.name] = x;
    for (const [pl, sides] of Object.entries(byPlayer)) {
      if (!sides.Over || !sides.Under) continue;
      const mine = props.find((p) => names[p.athleteId] === normName(pl) && p.stat === STAT[m.key]);
      if (!mine) { onlyOdds++; continue; }
      compared++;
      if (mine.line === sides.Over.point) {
        lineSame++;
        const d1 = Math.abs(mine.over - sides.Over.price), d2 = Math.abs(mine.under - sides.Under.price);
        const s1 = Math.abs(mine.over - sides.Under.price), s2 = Math.abs(mine.under - sides.Over.price);
        if (isStale(mine)) staleN++; else { fresh++; if (d1 <= 6 && d2 <= 6) freshClose++; }
        if (d1 <= 6 && d2 <= 6) oddsClose++;
        else if (s1 <= 6 && s2 <= 6) sideSwapped++;
        else mism.push(`${pl} ${m.key} ${mine.line}: ESPN ${mine.over}/${mine.under} vs OddsAPI ${sides.Over.price}/${sides.Under.price}`);
      } else mism.push(`${pl} ${m.key}: ESPN line ${mine.line} vs OddsAPI ${sides.Over.point}`);
    }
  }
  out(`${lg} ${g.away.abbr} @ ${g.home.abbr}: compared ${compared} | same line ${pctMatch(lineSame, compared)} | odds within 6 cents ${pctMatch(oddsClose, lineSame)} | over/under swapped ${sideSwapped} | on Odds API only ${onlyOdds}`);
  out(`  fresh odds (updated in last 3h, the only ones the app ranks): ${pctMatch(freshClose, fresh)} within 6 cents | flagged stale ${staleN}`);
  for (const x of mism.slice(0, 8)) out('  differs:', x);
}

// ---------- 3. Game lines: ESPN vs The Odds API ----------
out('\n## 3. Game lines: ESPN (DraftKings) vs The Odds API (DraftKings)');
{
  const games = (D?.games || []).filter((g) => g.league === 'NBA' && g.state === 'pre' && g.lines);
  const r = await fetch(`https://api.the-odds-api.com/v4/sports/basketball_nba/odds?apiKey=${KEY}&regions=us&markets=h2h,spreads,totals&bookmakers=draftkings&oddsFormat=american`);
  creditsLeft = r.headers.get('x-requests-remaining');
  const arr = (await r.json()) || [];
  let n = 0, spreadSame = 0, totalSame = 0, mlClose = 0;
  for (const g of games) {
    const e = arr.find((x) => sameGame(g, x.home_team, x.away_team, x.commence_time));
    const mk = (k) => e?.bookmakers?.[0]?.markets?.find((m) => m.key === k)?.outcomes || [];
    if (!e || !mk('spreads').length) continue;
    n++;
    const sp = mk('spreads').find((x) => x.name === e.home_team)?.point;
    const tot = mk('totals').find((x) => x.name === 'Over')?.point;
    const hml = mk('h2h').find((x) => x.name === e.home_team)?.price;
    if (sp === g.lines.spread) spreadSame++; else out(`  spread differs ${g.away.abbr}@${g.home.abbr}: ESPN ${g.lines.spread} vs ${sp}`);
    if (tot === g.lines.total) totalSame++; else out(`  total differs ${g.away.abbr}@${g.home.abbr}: ESPN ${g.lines.total} vs ${tot}`);
    if (g.lines.homeML != null && Math.abs(g.lines.homeML - hml) <= 10) mlClose++; else out(`  moneyline differs ${g.away.abbr}@${g.home.abbr}: ESPN ${g.lines.homeML} vs ${hml}`);
  }
  out(`NBA games compared ${n} | spread same ${pctMatch(spreadSame, n)} | total same ${pctMatch(totalSame, n)} | home moneyline within 10 ${pctMatch(mlClose, n)}`);
}

// ---------- 4. Hit rates: game logs vs box scores ----------
out('\n## 4. Game logs vs ESPN box scores');
if (D) {
  const picks = D.props.filter((p) => p.league === 'NBA' && p.stat === 'pts' && p.hits?.last10?.length).slice(0, 6);
  let ok = 0, n = 0;
  for (const p of picks) {
    const log = await j(`https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${p.athleteId}/gamelog`);
    const evId = log && Object.entries(log.events || {}).sort((a, b) => new Date(b[1].gameDate) - new Date(a[1].gameDate))[0]?.[0];
    if (!evId) continue;
    const box = await j(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${evId}`);
    let pts = null;
    for (const t of box?.boxscore?.players || []) for (const s of t.statistics || []) {
      const i = (s.names || s.labels || []).findIndex((x) => /^(PTS|points)$/i.test(x));
      const a = (s.athletes || []).find((x) => String(x.athlete?.id) === String(p.athleteId));
      if (a && i >= 0) pts = Number(a.stats[i]);
    }
    n++;
    if (pts === p.hits.last10[0]) ok++; else out(`  ${p.player}: app says ${p.hits.last10[0]} last game, box score says ${pts}`);
  }
  out(`Last-game points match: ${pctMatch(ok, n)}`);
}

// ---------- 5. Betting splits matched to the right game ----------
out('\n## 5. Betting splits vs game lines');
if (D) {
  let n = 0, ok = 0;
  for (const g of D.games.filter((x) => x.splits?.length && x.lines)) {
    const home = g.splits.find((r) => r.market === 'Moneyline' && r.side.includes(g.home.name.split(' ').slice(-1)[0]));
    if (!home || g.lines.homeML == null) continue;
    n++;
    if (Math.abs(home.odds - g.lines.homeML) <= 25) ok++; else out(`  ${g.away.abbr}@${g.home.abbr}: splits page ML ${home.odds} vs ESPN ${g.lines.homeML}`);
  }
  out(`Games with splits whose moneyline agrees with ESPN (within 25): ${pctMatch(ok, n)}`);
  const pre = D.games.filter((g) => g.state === 'pre');
  out(`Upcoming games with splits: ${pctMatch(pre.filter((g) => g.splits?.length).length, pre.length)} | by league: ${['NBA', 'NFL', 'NHL'].map((l) => `${l} ${pre.filter((g) => g.league === l && g.splits?.length).length}/${pre.filter((g) => g.league === l).length}`).join(', ')}`);
}
// ---------- 6. Soccer: published DraftKings 3-way lines vs The Odds API's DraftKings feed ----------
out('\n## 6. Soccer lines: app (ESPN DraftKings) vs The Odds API (DraftKings)');
for (const [lg, sport] of [['EPL', 'soccer_epl'], ['LALIGA', 'soccer_spain_la_liga'], ['UCL', 'soccer_uefa_champs_league']]) {
  const games = (D?.games || []).filter((g) => g.league === lg && g.state === 'pre' && g.lines && new Date(g.start) - Date.now() < 4 * 86400e3);
  if (!games.length) { out(`${lg}: no upcoming games with lines`); continue; }
  const r = await fetch(`https://api.the-odds-api.com/v4/sports/${sport}/odds?apiKey=${KEY}&markets=h2h&bookmakers=draftkings&oddsFormat=american`);
  creditsLeft = r.headers.get('x-requests-remaining');
  const arr = r.ok ? await r.json() : [];
  let n = 0, ok = 0; const diffs = [];
  for (const g of games) {
    const e = arr.find((x) => sameGame(g, x.home_team, x.away_team, x.commence_time));
    const o = e?.bookmakers?.[0]?.markets?.[0]?.outcomes;
    if (!o) continue;
    n++;
    const H = o.find((x) => x.name === e.home_team)?.price, A = o.find((x) => x.name === e.away_team)?.price, Dr = o.find((x) => x.name === 'Draw')?.price;
    const close = (a, b) => a != null && b != null && Math.abs(a - b) <= 15;
    if (close(H, g.lines.homeML) && close(A, g.lines.awayML) && close(Dr, g.lines.drawML)) ok++;
    else diffs.push(`${g.away.abbr} @ ${g.home.abbr}: app ${g.lines.homeML}/${g.lines.drawML}/${g.lines.awayML} vs ${H}/${Dr}/${A}`);
  }
  out(`${lg}: compared ${n} | home/draw/away all within 15 cents ${pctMatch(ok, n)}`);
  for (const d of diffs.slice(0, 5)) out('  differs:', d);
}
const soc = (D?.games || []).filter((g) => ['EPL', 'LALIGA', 'UCL'].includes(g.league));
out(`Soccer games published: ${soc.length} | with lines ${soc.filter((g) => g.lines?.homeML != null && g.lines?.drawML != null).length} | rest days known ${soc.filter((g) => g.home.restDays != null).length}`);

out(`\nThe Odds API credits left: ${creditsLeft}`);
