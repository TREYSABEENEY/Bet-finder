// Each function here pulls one free data source and returns clean, simple objects.
import { getJSON, getText, parseAmerican, devig, devigPower, normName, statCode, pool, sourceLog } from './lib.mjs';
const sourceLogPush = (name, ok, status) => sourceLog.push({ name, ok, status, at: new Date().toISOString() });

export const LEAGUES = {
  NBA: { espn: 'basketball/nba', pp: 7, dk: 42648, odds: 'basketball_nba' },
  NFL: { espn: 'football/nfl', pp: 9, dk: 88808, odds: 'americanfootball_nfl' },
  NHL: { espn: 'hockey/nhl', pp: 8, dk: 42133, odds: 'icehockey_nhl' },
  // Soccer: game lines (with the draw), lineups and live scores. No PrizePicks feed and no two-sided player props.
  EPL: { espn: 'soccer/eng.1', odds: 'soccer_epl', soccer: true, name: 'Premier League' },
  LALIGA: { espn: 'soccer/esp.1', odds: 'soccer_spain_la_liga', soccer: true, name: 'La Liga' },
  UCL: { espn: 'soccer/uefa.champions', odds: 'soccer_uefa_champs_league', soccer: true, name: 'Champions League' },
  NCAAB: { espn: 'basketball/mens-college-basketball', odds: 'basketball_ncaab', college: true, groups: 50, name: 'College Basketball' },
  NCAAF: { espn: 'football/college-football', odds: 'americanfootball_ncaaf', college: true, groups: 80, name: 'College Football' },
};
export const isSoccer = (lg) => !!LEAGUES[lg]?.soccer;
// College: game lines, team form and game picks. ESPN carries no DraftKings player props for college games.
export const isCollege = (lg) => !!LEAGUES[lg]?.college;

// ---------------- Team form: finished games this season (for last 10, head-to-head, home/away) ----------------
export async function espnTeamSchedule(league, teamId, season = null) {
  const L = LEAGUES[league];
  const j = await getJSON(`https://site.web.api.espn.com/apis/site/v2/sports/${L.espn}/teams/${teamId}/schedule${season ? `?season=${season}` : ''}`, { name: `ESPN ${league} team schedules` });
  if (!j) return null;
  const out = [];
  for (const e of j.events || []) {
    const c = e.competitions?.[0]; if (!c || !c.status?.type?.completed) continue;
    const me = (c.competitors || []).find((x) => String(x.id ?? x.team?.id) === String(teamId));
    const op = (c.competitors || []).find((x) => x !== me);
    if (!me || !op) continue;
    const sc = (x) => Number(x.score?.value ?? x.score?.displayValue ?? x.score);
    const pf = sc(me), pa = sc(op);
    if (!Number.isFinite(pf) || !Number.isFinite(pa)) continue;
    out.push({ id: e.id, date: e.date, home: me.homeAway === 'home', opp: op.team?.abbreviation, oppId: String(op.id ?? op.team?.id), pf, pa });
  }
  return out.sort((a, b) => new Date(b.date) - new Date(a.date));
}

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

// ---------------- ESPN: games, DraftKings game lines, weather ----------------
export async function espnGames(league, date) {
  const L = LEAGUES[league];
  const qs = [date ? `dates=${ymd(date)}` : '', L.groups ? `groups=${L.groups}&limit=400` : ''].filter(Boolean).join('&');
  const url = `https://site.api.espn.com/apis/site/v2/sports/${L.espn}/scoreboard` + (qs ? `?${qs}` : '');
  const j = await getJSON(url, { name: `ESPN ${league} games${date ? ' ' + ymd(date) : ''}` });
  if (!j) return [];
  return (j.events || []).map((ev) => {
    const c = ev.competitions?.[0] || {};
    const home = c.competitors?.find((t) => t.homeAway === 'home') || {};
    const away = c.competitors?.find((t) => t.homeAway === 'away') || {};
    const o = (c.odds || [])[0] || {};
    return {
      id: ev.id,
      league,
      start: ev.date,
      state: ev.status?.type?.state, // pre / in / post
      statusText: ev.status?.type?.shortDetail,
      home: teamInfo(home),
      away: teamInfo(away),
      venue: c.venue?.fullName, city: c.venue?.address ? [c.venue.address.city, c.venue.address.state].filter(Boolean).join(', ') : null,
      indoor: c.venue?.indoor,
      neutral: !!c.neutralSite,
      weather: ev.weather ? { text: ev.weather.displayValue, temp: ev.weather.temperature } : null,
      lines: o.provider
        ? {
            provider: o.provider?.name,
            details: o.details,
            total: o.overUnder ?? null,
            spread: o.spread ?? null,
            homeML: parseAmerican(o.homeTeamOdds?.moneyLine ?? o.moneyline?.home?.close?.odds),
            awayML: parseAmerican(o.awayTeamOdds?.moneyLine ?? o.moneyline?.away?.close?.odds),
            drawML: parseAmerican(o.drawOdds?.moneyLine ?? o.moneyline?.draw?.close?.odds),
          }
        : null,
    };
  });
}

// Team record, season averages and stat leaders straight from the scoreboard (no extra calls).
function teamInfo(c = {}) {
  const rec = (type) => (c.records || []).find((r) => r.type === type || r.name === type)?.summary || null;
  return {
    name: c.team?.displayName, abbr: c.team?.abbreviation, id: c.team?.id, score: c.score,
    logo: c.team?.logo || null, color: c.team?.color || null, altColor: c.team?.alternateColor || null,
    record: rec('total') || rec('overall') || (c.records || [])[0]?.summary || null,
    homeRecord: rec('home'), awayRecord: rec('road') || rec('away'),
    stats: (c.statistics || []).map((x) => ({ label: x.displayName || x.abbreviation || x.name, abbr: x.abbreviation, value: x.displayValue })).filter((x) => x.value != null).slice(0, 12),
    leaders: (c.leaders || []).map((l) => ({
      label: l.displayName || l.name,
      player: l.leaders?.[0]?.athlete?.displayName || l.leaders?.[0]?.athlete?.shortName,
      value: l.leaders?.[0]?.displayValue,
    })).filter((x) => x.player).slice(0, 6),
  };
}

// Fresher DraftKings game lines straight from ESPN's odds feed (the scoreboard copy can lag).
export async function espnLiveLines(league, gameId) {
  const j = await getJSON(`https://sports.core.api.espn.com/v2/sports/${SPORT_PATH[league]}/events/${gameId}/competitions/${gameId}/odds`,
    { name: `ESPN ${league} current game lines` });
  const o = (j?.items || []).find((x) => String(x.provider?.id) === '100');
  if (!o) return null;
  return {
    provider: 'DraftKings',
    details: o.details,
    total: o.overUnder ?? null,
    spread: o.spread ?? null,
    homeML: parseAmerican(o.homeTeamOdds?.moneyLine),
    awayML: parseAmerican(o.awayTeamOdds?.moneyLine),
    drawML: parseAmerican(o.drawOdds?.moneyLine),
    overOdds: parseAmerican(o.overOdds), underOdds: parseAmerican(o.underOdds),
    homeSpreadOdds: parseAmerican(o.homeTeamOdds?.spreadOdds), awaySpreadOdds: parseAmerican(o.awayTeamOdds?.spreadOdds),
  };
}

// Official NBA injury report (the league's own PDF, updated through the day). Used to double-check ESPN.
export async function nbaOfficialInjuries() {
  const idx = await getText('https://official.nba.com/nba-injury-report-2026-27-season/', { name: 'NBA official injury report' });
  const links = [...String(idx || '').matchAll(/https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_[^"']+\.pdf/g)].map((m) => m[0]);
  if (!links.length) return null;
  const url = links[links.length - 1];
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) { sourceLogPush('NBA official injury report PDF', false, r ? r.status : 'network'); return null; }
  sourceLogPush('NBA official injury report PDF', true, 200);
  const { inflateSync } = await import('node:zlib');
  const raw = Buffer.from(await r.arrayBuffer()).toString('latin1');
  let text = '';
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) { try { text += inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1') + '\n'; } catch { /* not compressed text */ } }
  const words = [...text.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj|\[([^\]]*)\]\s*TJ/g)]
    .map((m) => m[1] ?? (m[2].match(/\(((?:\\.|[^\\)])*)\)/g) || []).map((x) => x.slice(1, -1)).join(''))
    .map((w) => w.replace(/\\(.)/g, '$1'));
  const flat = words.join(' ').replace(/\s+/g, ' ');
  const out = {};
  // "McCollum, CJ Out" / "Jackson Jr., Jaren Questionable"
  for (const m of flat.matchAll(/([A-Z][A-Za-z'.\-]+(?: (?:Jr\.|Sr\.|II|III|IV))?), ([A-Z][A-Za-z'.\-]+(?: [A-Z][A-Za-z'.\-]+)?) (Out|Questionable|Doubtful|Probable|Available)\b/g)) {
    out[normName(`${m[2]} ${m[1]}`)] = { status: m[3], name: `${m[2]} ${m[1]}` };
  }
  return { url, at: (url.match(/Report_(.+)\.pdf/) || [])[1] || null, players: out };
}

// Soccer: confirmed starting lineups (ESPN posts them about an hour before kickoff).
export async function espnLineups(league, gameId) {
  const j = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[league].espn}/summary?event=${gameId}`, { name: `ESPN ${league} lineups` });
  const out = {};
  for (const r of j?.rosters || []) {
    const side = r.homeAway || null;
    const starters = (r.roster || []).filter((a) => a.starter).map((a) => a.athlete?.displayName).filter(Boolean);
    if (side) out[side] = { starters, bench: (r.roster || []).filter((a) => !a.starter).map((a) => a.athlete?.displayName).filter(Boolean), formation: r.formation || null };
  }
  out.confirmed = !!(out.home?.starters?.length >= 11 && out.away?.starters?.length >= 11);
  return out;
}

// Soccer: when each team last played (any competition), to flag tired legs and rotation risk.
export async function espnLastMatch(league, teamId, before) {
  const j = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[league].espn}/teams/${teamId}/schedule?fixture=false`, { name: `ESPN ${league} team schedule` });
  const past = (j?.events || []).map((e) => ({ date: e.date, comp: e.league?.abbreviation || e.season?.displayName || '' })).filter((e) => new Date(e.date) < new Date(before) - 3 * 3600e3);
  past.sort((a, b) => new Date(b.date) - new Date(a.date));
  return past[0] || null;
}

// ---------------- ESPN: injuries ----------------
export async function espnInjuries(league) {
  const L = LEAGUES[league];
  const j = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${L.espn}/injuries`, { name: `ESPN ${league} injuries` });
  if (!j) return [];
  const out = [];
  for (const team of j.injuries || []) {
    for (const inj of team.injuries || []) {
      if (/^active$/i.test(inj.status || '')) continue; // ESPN lists news notes for healthy players as "Active": not an injury
      out.push({
        league,
        team: team.displayName,
        player: inj.athlete?.displayName,
        key: normName(inj.athlete?.displayName),
        id: inj.athlete?.id || (JSON.stringify(inj.athlete?.links || []).match(/\/id\/(\d+)/) || [])[1] || null,
        pos: inj.athlete?.position?.abbreviation,
        status: inj.status, // Out, Questionable, Doubtful, Day-To-Day...
        note: inj.shortComment || inj.longComment || '',
        date: inj.date,
      });
    }
  }
  return out;
}

// ---------------- DraftKings player props, via ESPN (ESPN shows DraftKings odds, provider 100) ----------------
// Each prop comes as two items in a row: Over first, then Under (checked against The Odds API on 2026-12-07).
const SPORT_PATH = { NBA: 'basketball/leagues/nba', NFL: 'football/leagues/nfl', NHL: 'hockey/leagues/nhl', EPL: 'soccer/leagues/eng.1', LALIGA: 'soccer/leagues/esp.1', UCL: 'soccer/leagues/uefa.champions', NCAAB: 'basketball/leagues/mens-college-basketball', NCAAF: 'football/leagues/college-football' };
// DraftKings prop names -> our stat codes, shared with the app so it can read live props on the phone.
export const dkTypeMap = {};
export async function espnDraftKingsProps(league, gameIds) {
  const unknownStats = new Set();
  const props = [], extras = [];
  await pool(gameIds, 4, async (gid) => {
    const items = [];
    for (let page = 1; page <= 4; page++) {
      const j = await getJSON(`https://sports.core.api.espn.com/v2/sports/${SPORT_PATH[league]}/events/${gid}/competitions/${gid}/odds/100/propBets?limit=1000&page=${page}`,
        { name: `DraftKings props via ESPN ${league}` });
      if (!j) break;
      items.push(...(j.items || []));
      if (page >= (j.pageCount || 1)) break;
    }
    try { extras.push(...gameExtras(items, gid, league)); } catch { /* extras are optional */ }
    for (let i = 0; i + 1 < items.length; i++) {
      const o = items[i], u = items[i + 1];
      const tn = (o.type?.name || '').replace(/\s*\(incl\.? overtime\)/i, '');
      if (/milestone|double|first|1st|2nd|3rd|4th|half|quarter|team|overtime|moneyline|spread|scorer|longest/i.test(tn)) continue;
      const aid = o.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1];
      const uid = u.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1];
      const line = o.current?.target?.value ?? Number(o.odds?.total?.value);
      const uline = u.current?.target?.value ?? Number(u.odds?.total?.value);
      if (!aid || aid !== uid || u.type?.name !== o.type?.name || line !== uline) continue;
      i++; // consumed the pair
      const code = statCode(tn.replace(/^total /i, '').replace(/\bplus\b/gi, ' ').replace(/,/g, ' ').replace(/\band\b/gi, ' '), league);
      if (!code) { unknownStats.add(tn); continue; }
      dkTypeMap[o.type?.name] = code;
      const over = parseAmerican(o.odds?.american?.value), under = parseAmerican(u.odds?.american?.value);
      const overOpen = parseAmerican(o.odds?.american?.open), underOpen = parseAmerican(u.odds?.american?.open);
      props.push({
        league, gameId: String(gid), athleteId: aid, stat: code, line, over, under,
        fairOver: devig(over, under),
        openLine: o.open?.target?.value ?? Number(o.odds?.total?.open),
        openFairOver: devig(overOpen, underOpen),
        updated: o.lastUpdated,
      });
    }
  });
  return { props, unknownStats: [...unknownStats], extras };
}

// ---------------- Every other DraftKings market on the same ESPN feed ----------------
// Two-sided game markets (team totals, half/quarter/period totals, spreads and moneylines) get a fair chance with the
// cut removed. One-sided player markets (anytime goal scorer, double-double, first basket...) only have one price,
// so their fair chance is an estimate (price minus a typical one-way cut), like soccer props.
const ONE_WAY = { 'Anytime Goalscorer': 'goal', 'Anytime Touchdown Scorer': 'td', 'To Record a Double Double': 'dd', 'To Record a Triple Double': 'td3',
  'First Goalscorer': 'first', 'First Basket': 'first', 'First Touchdown Scorer': 'first', '1st Team FG Scorer': 'firstTeam', 'First Team Goalscorer': 'firstTeam',
  'To Score 2+ Goals': 'goal2', 'Player to score 2 or more touchdowns': 'td2', 'To Score 3+ Goals': 'goal3', 'Player to score 3 or more touchdowns': 'td3plus',
  'Last Goalscorer': 'last', 'Last Touchdown Scorer': 'last', 'First Team Touchdown Scorer': 'firstTeam', '1st Half Touchdown Scorer': 'td1h', '1st Quarter Touchdown Scorer': 'td1q' };
export function gameExtras(items, gid, league) {
  const out = [];
  const tid = (x) => x.team?.$ref?.match(/teams\/(\d+)/)?.[1] || null;
  const am = (x) => parseAmerican(x.odds?.american?.value);
  const by = new Map();
  for (const x of items) { const t = x.type?.name || ''; if (!by.has(t)) by.set(t, []); by.get(t).push(x); }
  for (const [type, list] of by) {
    const name = type.replace(/\s*\(incl\.? overtime\)/i, '');
    if (ONE_WAY[type]) {
      for (const x of list) {
        const aid = x.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1]; const price = am(x);
        if (aid && price != null) out.push({ gameId: String(gid), league, kind: 'oneway', code: ONE_WAY[type], market: name, athleteId: aid, price });
      }
      continue;
    }
    // Player milestones ("Points Milestones": 20+, 25+, 30+...): DraftKings prices only the Yes side, so these are
    // one-way estimates like the scorer markets. Full-game only.
    if (/milestones?$/i.test(name) && list.some((x) => x.athlete)) {
      const code = statCode(name.replace(/\s*milestones?$/i, '').replace(/\(.*\)/, '').replace(/\bplus\b/gi, ' ').replace(/\+/g, ' '), league);
      if (code) for (const x of list) {
        const aid = x.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1]; const price = am(x);
        const need = parseFloat(String(x.current?.target?.displayValue || x.current?.target?.value || '').replace('+', ''));
        if (aid && price != null && Number.isFinite(need)) out.push({ gameId: String(gid), league, kind: 'oneway', code: `ms:${code}:${need}`, market: name.replace(/\s*\(.*\)/, ''), athleteId: aid, price, need });
      }
      continue;
    }
    if (list.some((x) => x.athlete)) continue; // player markets are handled as props
    // Hockey yes/no markets. Yes is listed first; overtime often has only the Yes price.
    if (league === 'NHL' && /^(both teams to score|will there be overtime\??)$/i.test(name)) {
      const yes = am(list[0]), no = list.length === 2 ? am(list[1]) : null;
      if (yes != null && list.length <= 2) out.push({ gameId: String(gid), league, kind: 'yesno', market: name, yes, no, fairYes: no != null ? devig(yes, no) : null });
      continue;
    }
    if (/milestone|overtime|both teams|first team to score|exact|race/i.test(name)) continue;
    if (list.some((x) => /\+$/.test(x.current?.target?.displayValue || ''))) continue; // "7+" ladders
    if (/moneyline/i.test(name)) {
      const teams = list.filter((x) => tid(x) && am(x) != null);
      if (teams.length === 2 && list.length === 2) out.push({ gameId: String(gid), league, kind: 'ml', market: name, teamA: tid(teams[0]), teamB: tid(teams[1]), a: am(teams[0]), b: am(teams[1]), fairA: devig(am(teams[0]), am(teams[1])) });
      else if (list.length === 3) { // period moneyline with a draw (hockey periods)
        const t = list.filter((x) => tid(x)), d = list.find((x) => !tid(x));
        if (t.length === 2 && d && [...t, d].every((x) => am(x) != null)) {
          const f = devigPower([am(t[0]), am(t[1]), am(d)]);
          if (f) out.push({ gameId: String(gid), league, kind: 'ml3', market: name, teamA: tid(t[0]), teamB: tid(t[1]), a: am(t[0]), b: am(t[1]), c: am(d), fairA: f[0], fairB: f[1], fairC: f[2] });
        }
      }
      continue;
    }
    if (/spread/i.test(name)) {
      if (list.length === 2 && list.every((x) => tid(x) && am(x) != null && x.current?.target?.value != null))
        out.push({ gameId: String(gid), league, kind: 'spread', market: name, teamA: tid(list[0]), teamB: tid(list[1]), pointA: list[0].current.target.value, a: am(list[0]), b: am(list[1]), fairA: devig(am(list[0]), am(list[1])) });
      continue;
    }
    if (/total/i.test(name)) {
      // Over and Under share a team and a line, Over first. Most markets list them back to back, but hockey team totals
      // list every Over (1.5, 2.5, 3.5...) and then every Under, so pair them by team and line. A line with one side is skipped.
      const pairs = new Map();
      for (const x of list) { const v = x.current?.target?.value; if (v == null) continue; const k = `${tid(x)}|${v}`; if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push(x); }
      for (const [o, u, extra] of pairs.values()) {
        if (!u || extra || am(o) == null || am(u) == null) continue;
        const line = o.current.target.value;
        out.push({ gameId: String(gid), league, kind: tid(o) ? 'teamTotal' : 'total', market: name, team: tid(o), line, over: am(o), under: am(u), fairOver: devig(am(o), am(u)) });
      }
    }
  }
  return out;
}

// ---------------- Soccer player props (DraftKings via ESPN) ----------------
// DraftKings only prices soccer props one way: "2+ shots" at +120, "Anytime goalscorer" at +340, with no "under" price.
// For each player and stat we take the rung closest to a coin flip (like the lines PrizePicks posts) and call it
// Over (N - 0.5). Without the other side the book's cut can't be removed exactly, so the fair chance is an
// ESTIMATE: the price's chance minus a typical one-way DraftKings cut. These are marked est and never ranked as STRONG.
export const SOCCER_PROP_TYPES = { 'Shots Milestones': 'shots', 'Shots on Target Milestones': 'sot', 'Assists Milestones': 'soc_ast', 'Anytime Goalscorer': 'goals', 'Goalkeeper Saves Milestones': 'saves' };
export const ONE_WAY_CUT = 0.07;
export async function espnDraftKingsSoccerProps(league, gameIds) {
  const props = [];
  await pool(gameIds, 4, async (gid) => {
    const items = [];
    for (let page = 1; page <= 4; page++) {
      const j = await getJSON(`https://sports.core.api.espn.com/v2/sports/${SPORT_PATH[league]}/events/${gid}/competitions/${gid}/odds/100/propBets?limit=1000&page=${page}`,
        { name: `DraftKings props via ESPN ${league}` });
      if (!j) break;
      items.push(...(j.items || []));
      if (page >= (j.pageCount || 1)) break;
    }
    const groups = new Map();
    for (const it of items) {
      const code = SOCCER_PROP_TYPES[it.type?.name];
      const aid = it.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1];
      const price = parseAmerican(it.current?.over?.american ?? it.current?.over?.alternateDisplayValue);
      if (!code || !aid || price == null) continue;
      const n = code === 'goals' ? 1 : Number(it.current?.target?.value);
      if (!Number.isFinite(n) || n < 1) continue;
      const k = `${aid}|${code}`;
      (groups.get(k) || groups.set(k, []).get(k)).push({ n, price, updated: it.lastUpdated });
    }
    const impl = (o) => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
    for (const [k, rungs] of groups) {
      const [aid, code] = k.split('|');
      const best = rungs.reduce((a, b) => (Math.abs(impl(b.price) - 0.5) < Math.abs(impl(a.price) - 0.5) ? b : a));
      // Long shots and near-locks (e.g. a +5000 goalscorer) aren't useful props and the estimate is weakest there.
      if (impl(best.price) < 0.12 || impl(best.price) > 0.88) continue;
      const fair = impl(best.price) * (1 - ONE_WAY_CUT);
      props.push({ league, gameId: String(gid), athleteId: aid, stat: code, line: best.n - 0.5, over: best.price, under: null,
        fairOver: fair, openLine: null, openFairOver: null, updated: best.updated, est: true,
        ladder: rungs.sort((a, b) => a.n - b.n).map((r) => ({ n: r.n, odds: r.price })) });
    }
  });
  return { props };
}

export async function espnAthleteName(league, id) {
  const j = await getJSON(`https://sports.core.api.espn.com/v2/sports/${SPORT_PATH[league]}/athletes/${id}`);
  return j ? { name: j.displayName, team: null, teamId: j.team?.$ref?.match(/teams\/(\d+)/)?.[1] || null } : null;
}

// ---------------- PrizePicks lines, via The Odds API (official API, costs 1 credit per game per market) ----------------
export const PP_MARKETS = {
  NBA: ['player_points'],
  NFL: ['player_pass_yds', 'player_reception_yds'],
  NHL: [],
};
// Other sportsbooks priced in the same request (up to 10 books cost the same as 1). Used as a second opinion on DraftKings.
// 9 books + PrizePicks = 10, so the PrizePicks request still costs 1 credit per market (every 10 books count as one region).
export const CONSENSUS_BOOKS = ['fanduel', 'betmgm', 'williamhill_us', 'hardrockbet', 'pinnacle', 'betrivers', 'espnbet', 'draftkings', 'underdog'];
const ODDS_MARKET_STAT = {
  player_points: 'pts', player_rebounds: 'reb', player_assists: 'ast', player_threes: 'threes', player_points_rebounds_assists: 'pra',
  player_pass_yds: 'pass_yds', player_reception_yds: 'rec_yds', player_rush_yds: 'rush_yds', player_receptions: 'rec',
  player_shots_on_goal: 'sog', player_goals: 'goals',
  player_pass_attempts: 'pass_att', player_pass_completions: 'pass_cmp', player_pass_tds: 'pass_td', player_pass_interceptions: 'ints',
  player_rush_attempts: 'rush_att', player_rush_reception_yds: 'rush_rec_yds', player_pass_rush_yds: 'pass_rush_yds',
};

// ---------------- DraftKings prices when ESPN shows the lines but not the prices ----------------
// ESPN sometimes carries DraftKings' prop lines hours before it carries the prices (seen for a Thursday NFL game:
// 1,700 lines, 0 prices, while DraftKings itself had them). Then we read DraftKings' prices for that one game from
// The Odds API (1 credit per market). The other books come along at no extra cost and feed the consensus.
// NFL game day: ESPN carries DraftKings' NFL prop lines without prices, so these are bought for every game a few hours
// before kickoff (1 credit per market per game). The most-bet props only, to stay inside the free monthly credits.
// Off (empty) until trey picks how many credits to spend; the recommended set is
// ['player_pass_yds', 'player_rush_yds', 'player_reception_yds', 'player_receptions'].
export const NFL_GAMEDAY_MARKETS = [];
export const BACKFILL_MARKETS = {
  NFL: ['player_pass_yds', 'player_pass_attempts', 'player_pass_completions', 'player_pass_tds', 'player_pass_interceptions', 'player_rush_yds', 'player_rush_attempts', 'player_reception_yds', 'player_receptions'],
  NBA: ['player_points', 'player_rebounds', 'player_assists', 'player_threes', 'player_points_rebounds_assists'],
  NHL: ['player_shots_on_goal'],
};
export async function oddsApiEvents(league, apiKey) {
  const L = LEAGUES[league];
  const evs = await getJSON(`https://api.the-odds-api.com/v4/sports/${L.odds}/events?apiKey=${encodeURIComponent(apiKey)}`, { name: `The Odds API ${league} events` });
  return Array.isArray(evs) ? evs : [];
}
export async function oddsApiEventProps(league, apiKey, eventId, markets = BACKFILL_MARKETS[league] || []) {
  const L = LEAGUES[league];
  const url = `https://api.the-odds-api.com/v4/sports/${L.odds}/events/${eventId}/odds?apiKey=${encodeURIComponent(apiKey)}&markets=${markets.join(',')}&bookmakers=${CONSENSUS_BOOKS.join(',')}&oddsFormat=american`;
  const r = await fetch(url).catch(() => null);
  sourceLogPush(`DraftKings prices via The Odds API ${league} (ESPN had lines only)`, !!r?.ok, r ? r.status : 'network');
  if (!r || !r.ok) return null;
  const remaining = Number(r.headers.get('x-requests-remaining'));
  const j = await r.json();
  const books = [];
  for (const b of j.bookmakers || []) for (const m of b.markets || []) {
    const stat = ODDS_MARKET_STAT[m.key]; if (!stat) continue;
    const by = {};
    for (const o of m.outcomes || []) (by[`${o.description}|${o.point}`] ||= {})[o.name] = o;
    for (const x of Object.values(by)) {
      if (!x.Over || !x.Under) continue;
      books.push({ league, book: b.key, key: normName(x.Over.description), stat, line: x.Over.point, over: x.Over.price, under: x.Under.price, at: m.last_update || b.last_update });
    }
  }
  return { books, remaining: Number.isFinite(remaining) ? remaining : null };
}
export async function oddsApiPrizePicks(league, apiKey, maxCredits, skipIds = []) {
  const markets = PP_MARKETS[league] || [];
  if (!apiKey || !markets.length) return { lines: [], books: [], spent: 0, remaining: null };
  const L = LEAGUES[league];
  const evs = await getJSON(`https://api.the-odds-api.com/v4/sports/${L.odds}/events?apiKey=${encodeURIComponent(apiKey)}`, { name: `The Odds API ${league} events` });
  if (!Array.isArray(evs)) return { lines: [], books: [], spent: 0, remaining: null };
  const soon = evs.filter((e) => new Date(e.commence_time) - Date.now() < 30 * 3600e3 && new Date(e.commence_time) > Date.now())
    .filter((e) => !skipIds.includes(e.id));
  const lines = [], books = [], udLines = [], events = [];
  let spent = 0, remaining = null;
  for (const e of soon) {
    if (spent + markets.length > maxCredits) break;
    const url = `https://api.the-odds-api.com/v4/sports/${L.odds}/events/${e.id}/odds?apiKey=${encodeURIComponent(apiKey)}&markets=${markets.join(',')}&bookmakers=${['prizepicks', ...CONSENSUS_BOOKS].join(',')}&oddsFormat=american`;
    const r = await fetch(url).catch(() => null);
    if (!r || !r.ok) { sourceLogPush(`PrizePicks via The Odds API ${league}`, false, r ? r.status : 'network'); continue; }
    remaining = Number(r.headers.get('x-requests-remaining'));
    spent += Number(r.headers.get('x-requests-last') || markets.length);
    events.push(e.id);
    const j = await r.json();
    sourceLogPush(`PrizePicks via The Odds API ${league}`, true, 200);
    for (const b of j.bookmakers || []) for (const m of b.markets || []) {
      if (b.key === 'prizepicks' || b.key === 'underdog') {
        for (const o of m.outcomes || []) {
          if (o.name !== 'Over') continue;
          (b.key === 'prizepicks' ? lines : udLines).push({ league, player: o.description, key: normName(o.description), stat: ODDS_MARKET_STAT[m.key], line: o.point, home: e.home_team, away: e.away_team });
        }
        continue;
      }
      // Sportsbook prices: pair each player's Over and Under at the same line.
      const by = {};
      for (const o of m.outcomes || []) (by[`${o.description}|${o.point}`] ||= {})[o.name] = o;
      for (const x of Object.values(by)) {
        if (!x.Over || !x.Under) continue;
        books.push({ league, book: b.key, key: normName(x.Over.description), stat: ODDS_MARKET_STAT[m.key], line: x.Over.point, over: x.Over.price, under: x.Under.price, at: m.last_update || b.last_update });
      }
    }
  }
  return { lines, books, udLines, spent, remaining, events, slate: soon.length + skipIds.length };
}

// ---------------- DraftKings public betting splits ----------------
// DraftKings publishes % of bets and % of money (handle) per game. We read the page text.
export async function draftKingsSplits() {
  const pages = [
    ['NBA', 42648, 'today'], ['NBA', 42648, 'tomorrow'], ['NHL', 42133, 'today'], ['NHL', 42133, 'tomorrow'], ['NFL', 88808, 'n7days'],
  ];
  const rows = [];
  let raw = null, sample = null;
  for (const [lg, eg, date] of pages) {
    for (let page = 1; page <= 3; page++) {
      const html = await getText(`https://dknetwork.draftkings.com/draftkings-sportsbook-betting-splits/?tb_eg=${eg}&tb_edate=${date}&tb_emt=0&tb_page=${page}`, { name: 'DraftKings betting splits page' });
      if (!html) break;
      raw ||= html;
      const lines = htmlToLines(html);
      if (!sample) {
        const i = lines.findIndex((l) => /^\d{1,3}%$/.test(l));
        sample = lines.slice(Math.max(0, i - 40), i + 60);
      }
      const got = parseSplitLines(lines, lg);
      rows.push(...got);
      if (!got.length || !html.includes(`tb_page=${page + 1}`)) break;
    }
  }
  // de-duplicate
  const seen = new Set();
  const uniq = rows.filter((r) => { const k = `${r.game}|${r.market}|${r.side}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { rows: uniq, raw, sample };
}

function htmlToLines(html) {
  const body = html.slice(Math.max(0, html.indexOf('<main')));
  return body
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#8722;|&minus;|−/g, '-').replace(/&#43;/g, '+').replace(/&#0?39;/g, "'")
    .split('\n').map((x) => x.trim()).filter(Boolean);
}

// Reads the table text. Each game block has a title with "@" and rows of: market, selection, odds, handle %, bets %.
function parseSplitLines(lines, league) {
  const rows = [];
  let game = null, market = null;
  for (let i = 0; i < lines.length; i++) {
    const x = lines[i];
    // Title is "AWAY @ HOME", sometimes split as "AWAY @" + "HOME"
    if (/\s@$/.test(x) && lines[i + 1] && lines[i + 1].length < 40) { game = `${x} ${lines[i + 1]}`; market = null; i++; continue; }
    if (/\s@\s/.test(x) && x.length < 90) { game = x; market = null; continue; }
    if (/^(moneyline|spread|total|puck line|run line)$/i.test(x)) { market = /line$/i.test(x) && !/^money/i.test(x) ? 'Spread' : x[0].toUpperCase() + x.slice(1).toLowerCase(); continue; }
    // selection, odds, then two percentages (possibly with labels in between)
    const odd = lines[i + 1];
    if (!game || !market || !/^[+-]?\d{3,5}$/.test(odd || '')) continue;
    const pcts = [];
    for (let j = i + 2; j < Math.min(lines.length, i + 8) && pcts.length < 2; j++) {
      const m = lines[j].match(/^(\d{1,3})%$/);
      if (m) pcts.push(Number(m[1]));
    }
    if (pcts.length < 2) continue;
    rows.push({ league, game, market, side: x, odds: parseAmerican(odd), handlePct: pcts[0], betsPct: pcts[1] });
  }
  return rows;
}

// ---------------- The Odds API (backup DraftKings game lines, uses free credits) ----------------
export async function oddsApiGameLines(league, apiKey) {
  if (!apiKey) return null;
  const L = LEAGUES[league];
  const url = `https://api.the-odds-api.com/v4/sports/${L.odds}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=us&markets=h2h,spreads,totals&bookmakers=draftkings&oddsFormat=american`;
  const j = await getJSON(url, { name: `The Odds API ${league}` });
  if (!Array.isArray(j)) return null;
  return j.map((ev) => {
    const bk = (ev.bookmakers || [])[0];
    const mk = (key) => bk?.markets?.find((m) => m.key === key)?.outcomes || [];
    const h2h = mk('h2h'), sp = mk('spreads'), tot = mk('totals');
    return {
      home: ev.home_team, away: ev.away_team, start: ev.commence_time,
      homeML: h2h.find((o) => o.name === ev.home_team)?.price ?? null,
      awayML: h2h.find((o) => o.name === ev.away_team)?.price ?? null,
      spread: sp.find((o) => o.name === ev.home_team)?.point ?? null,
      total: tot.find((o) => o.name === 'Over')?.point ?? null,
    };
  });
}

// ---------------- Odds screen: game lines at many sportsbooks (The Odds API) ----------------
// Cost: 1 credit per market per 10 books, so moneyline + spread + total at up to 10 books = 3 credits per sport.
export const BOARD_BOOKS = ['draftkings', 'fanduel', 'betmgm', 'williamhill_us', 'espnbet', 'betrivers', 'fanatics', 'hardrockbet', 'bet365', 'pinnacle'];
export async function oddsApiBoard(league, apiKey) {
  if (!apiKey) return null;
  const L = LEAGUES[league];
  const url = `https://api.the-odds-api.com/v4/sports/${L.odds}/odds?apiKey=${encodeURIComponent(apiKey)}&markets=h2h,spreads,totals&bookmakers=${BOARD_BOOKS.join(',')}&oddsFormat=american`;
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) { sourceLogPush(`The Odds API odds screen ${league}`, false, r ? r.status : 'network'); return null; }
  sourceLogPush(`The Odds API odds screen ${league}`, true, 200);
  const remaining = Number(r.headers.get('x-requests-remaining'));
  const spent = Number(r.headers.get('x-requests-last') || 3);
  const events = await r.json().catch(() => null);
  return Array.isArray(events) ? { events, remaining: Number.isFinite(remaining) ? remaining : null, spent } : null;
}

// ---------------- ESPN rosters + game logs (for hit rates) ----------------
export async function espnRosterIndex(league) {
  const L = LEAGUES[league];
  const teams = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${L.espn}/teams`, { name: `ESPN ${league} teams` });
  const list = teams?.sports?.[0]?.leagues?.[0]?.teams?.map((t) => t.team) || [];
  const index = {};
  await pool(list, 6, async (t) => {
    const r = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${L.espn}/teams/${t.id}/roster`);
    const athletes = (r?.athletes || []).flatMap((a) => (a.items ? a.items : [a]));
    for (const a of athletes) index[normName(a.displayName || a.fullName)] = { id: a.id, name: a.displayName || a.fullName, team: t.abbreviation, pos: a.position?.abbreviation };
  });
  return index;
}

// Which ESPN game-log column(s) make up each stat code.
const LOG_COLS = {
  pts: [['points']], reb: [['totalRebounds', 'rebounds']], ast: [['assists']],
  pra: [['points'], ['totalRebounds', 'rebounds'], ['assists']], pr: [['points'], ['totalRebounds', 'rebounds']],
  pa: [['points'], ['assists']], ra: [['totalRebounds', 'rebounds'], ['assists']],
  threes: [['threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'threePointFieldGoalsMade']],
  stl: [['steals']], blk: [['blocks']], stocks: [['blocks'], ['steals']], tov: [['turnovers']],
  pass_yds: [['passingYards']], pass_td: [['passingTouchdowns']], pass_att: [['passingAttempts', 'completions/passingAttempts']],
  pass_cmp: [['completions', 'completions/passingAttempts']], ints: [['interceptions']],
  rush_yds: [['rushingYards']], rush_att: [['rushingAttempts']], rec_yds: [['receivingYards']], rec: [['receptions']],
  rush_rec_yds: [['rushingYards'], ['receivingYards']],
  min: [['minutes']], toi: [['timeOnIce', 'avgTimeOnIce', 'toi', 'timeOnIcePerGame']],
  sog: [['shotsTotal', 'shots', 'shotsOnGoal']], saves: [['saves', 'goalkeeperSaves']], goals: [['goals', 'totalGoals']],
  shots: [['totalShots']], sot: [['shotsOnTarget']], soc_ast: [['goalAssists']], hits: [['hits']], ppp: [['powerPlayGoals'], ['powerPlayAssists']], nhl_blk: [['blockedShots']],
};

export async function espnGameLog(league, athleteId, { season = null, max = 20 } = {}) {
  const L = LEAGUES[league];
  const j = await getJSON(`https://site.web.api.espn.com/apis/common/v3/sports/${L.espn}/athletes/${athleteId}/gamelog${season ? `?season=${season}` : ''}`);
  if (!j) return null;
  const names = j.names || [];
  const games = [];
  for (const st of j.seasonTypes || []) {
    if (/preseason/i.test(st.displayName || '')) continue;
    for (const cat of st.categories || []) {
      for (const e of cat.events || []) {
        const meta = j.events?.[e.eventId] || {};
        games.push({ id: e.eventId, date: meta.gameDate, opp: meta.opponent?.abbreviation, stats: e.stats });
      }
    }
  }
  games.sort((a, b) => new Date(b.date) - new Date(a.date));
  const val = (g, opts) => {
    for (const n of opts) {
      const i = names.indexOf(n);
      if (i >= 0) {
        let v = String(g.stats[i] ?? '');
        if (n.includes('-') || n.includes('/')) v = v.split(/[-/]/)[n.startsWith('completions/') && opts[0] !== n ? 1 : 0];
        const x = parseFloat(v);
        if (Number.isFinite(x)) return x;
      }
    }
    return null;
  };
  const out = { names, games: games.slice(0, max).map((g) => {
    const row = { id: g.id, date: g.date, opp: g.opp };
    for (const [code, parts] of Object.entries(LOG_COLS)) {
      let sum = 0, ok = true;
      for (const opts of parts) { const v = val(g, opts); if (v == null) { ok = false; break; } sum += v; }
      if (ok) row[code] = sum;
    }
    return row;
  }) };
  return out;
}

// ---------------- NFL official injury report (NFL.com, public page) ----------------
// Teams file it Wed-Sat; game status is Out / Doubtful / Questionable. Returns null when
// the page is last week's report (every game on it has already been played).
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
export async function nflOfficialInjuries() {
  const html = await getText('https://www.nfl.com/injuries/', { name: 'NFL official injury report' });
  const week = (html.match(/Injuries - WEEK (\d+)/i) || [])[1] || '?';
  const now = new Date();
  const dates = [...html.matchAll(/(?:MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY), ([A-Z]+) (\d+)(?:ST|ND|RD|TH)/g)].map((m) => {
    const mo = MONTHS.indexOf(m[1]);
    let y = now.getUTCFullYear();
    if (mo === 0 && now.getUTCMonth() === 11) y += 1; else if (mo === 11 && now.getUTCMonth() === 0) y -= 1;
    return Date.UTC(y, mo, +m[2], 12);
  }).filter((d) => !Number.isNaN(d));
  // Game day (noon UTC) + 1 day: anything older means this is last week's report.
  if (!dates.length || Math.max(...dates) + 86400000 * 1.5 < now.getTime()) return { week, stale: true, players: {} };
  const players = {};
  for (const m of html.matchAll(/<tr>\s*<td[^>]*>\s*<a[^>]*>\s*([^<]+?)\s*<\/a>\s*<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>/g)) {
    const [, name, pos, injury, practice, game] = m.map((x) => (x || '').trim());
    if (!game && !/Did Not/i.test(practice)) continue;
    players[normName(name)] = { name, pos, status: game || 'Questionable', practice, injury, note: [injury, practice].filter(Boolean).join(', ') };
  }
  return { week, stale: false, at: `Week ${week}`, players };
}

// ---------------- NHL starting goalies: ESPN + Daily Faceoff (public page) ----------------
// Returns { byTeam: { ABBR: { name, key, espn, df, sources } } } for today's games.
export async function nhlStartingGoalies() {
  const byTeam = {};
  const sb = await getJSON('https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard', { name: 'ESPN NHL probable goalies' }).catch(() => null);
  for (const e of sb?.events || []) for (const c of e.competitions?.[0]?.competitors || []) {
    const p = (c.probables || []).find((x) => x.name === 'probableStartingGoalie') || c.probables?.[0];
    if (p?.athlete) byTeam[c.team.abbreviation] = { name: p.athlete.displayName, key: normName(p.athlete.displayName), espn: p.status?.name || 'Expected', teamName: c.team.displayName };
  }
  let dfOk = false;
  try {
    const html = await getText('https://www.dailyfaceoff.com/starting-goalies', { name: 'Daily Faceoff starting goalies' });
    const j = JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)[1]);
    for (const g of j.props?.pageProps?.data || []) for (const side of ['home', 'away']) {
      const name = g[`${side}GoalieName`]; if (!name) continue;
      const teamName = g[`${side}TeamName`];
      const ab = Object.keys(byTeam).find((a) => byTeam[a].teamName === teamName) || g[`${side}TeamAbbreviation`];
      const df = g[`${side}NewsStrengthName`] || 'Unconfirmed';
      const cur = byTeam[ab];
      if (cur && cur.key !== normName(name)) cur.conflict = { name, df };
      else byTeam[ab] = { ...(cur || { name, key: normName(name), teamName }), df };
    }
    dfOk = true;
  } catch { /* Daily Faceoff unavailable: ESPN alone */ }
  return { byTeam, dfOk };
}
