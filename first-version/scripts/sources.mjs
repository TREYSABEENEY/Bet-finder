// Each function here pulls one free data source and returns clean, simple objects.
import { getJSON, getText, parseAmerican, devig, normName, statCode, pool } from './lib.mjs';

export const LEAGUES = {
  NBA: { espn: 'basketball/nba', pp: 7, dk: 42648, odds: 'basketball_nba' },
  NFL: { espn: 'football/nfl', pp: 9, dk: 88808, odds: 'americanfootball_nfl' },
  NHL: { espn: 'hockey/nhl', pp: 8, dk: 42133, odds: 'icehockey_nhl' },
};

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

// ---------------- ESPN: games, DraftKings game lines, weather ----------------
export async function espnGames(league, date) {
  const L = LEAGUES[league];
  const url = `https://site.api.espn.com/apis/site/v2/sports/${L.espn}/scoreboard` + (date ? `?dates=${ymd(date)}` : '');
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
      home: { name: home.team?.displayName, abbr: home.team?.abbreviation, id: home.team?.id, score: home.score },
      away: { name: away.team?.displayName, abbr: away.team?.abbreviation, id: away.team?.id, score: away.score },
      venue: c.venue?.fullName,
      indoor: c.venue?.indoor,
      weather: ev.weather ? { text: ev.weather.displayValue, temp: ev.weather.temperature } : null,
      lines: o.provider
        ? {
            provider: o.provider?.name,
            details: o.details,
            total: o.overUnder ?? null,
            spread: o.spread ?? null,
            homeML: parseAmerican(o.homeTeamOdds?.moneyLine ?? o.moneyline?.home?.close?.odds),
            awayML: parseAmerican(o.awayTeamOdds?.moneyLine ?? o.moneyline?.away?.close?.odds),
          }
        : null,
    };
  });
}

// ---------------- ESPN: injuries ----------------
export async function espnInjuries(league) {
  const L = LEAGUES[league];
  const j = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${L.espn}/injuries`, { name: `ESPN ${league} injuries` });
  if (!j) return [];
  const out = [];
  for (const team of j.injuries || []) {
    for (const inj of team.injuries || []) {
      out.push({
        league,
        team: team.displayName,
        player: inj.athlete?.displayName,
        key: normName(inj.athlete?.displayName),
        pos: inj.athlete?.position?.abbreviation,
        status: inj.status, // Out, Questionable, Doubtful, Day-To-Day...
        note: inj.shortComment || inj.longComment || '',
        date: inj.date,
      });
    }
  }
  return out;
}

// ---------------- PrizePicks board (unofficial public feed) ----------------
export async function prizePicks(league) {
  const L = LEAGUES[league];
  const url = `https://api.prizepicks.com/projections?league_id=${L.pp}&per_page=1000&single_stat=true&game_mode=pickem`;
  const j = await getJSON(url, {
    name: `PrizePicks ${league}`,
    headers: { Referer: 'https://app.prizepicks.com/', Origin: 'https://app.prizepicks.com' },
  });
  if (!j) return { props: [], unknownStats: [] };
  const players = new Map();
  for (const inc of j.included || []) {
    if (inc.type === 'new_player') players.set(inc.id, inc.attributes || {});
  }
  const unknownStats = new Set();
  const props = [];
  for (const d of j.data || []) {
    const a = d.attributes || {};
    const pid = d.relationships?.new_player?.data?.id;
    const p = players.get(pid) || {};
    const code = statCode(a.stat_type, league);
    if (!code) { unknownStats.add(a.stat_type); continue; }
    const name = p.display_name || p.name;
    props.push({
      source: 'PP',
      league,
      player: name,
      key: normName(name),
      team: p.team,
      pos: p.position,
      opp: a.description,
      stat: code,
      statRaw: a.stat_type,
      line: Number(a.line_score),
      type: a.odds_type || 'standard', // standard, goblin, demon
      start: a.start_time,
      isLive: !!a.is_live,
    });
  }
  return { props, unknownStats: [...unknownStats] };
}

// ---------------- DraftKings player props (public sportsbook feed) ----------------
const DK_BASE = 'https://sportsbook-nash.draftkings.com/api/sportscontent/dkusoh/v1/leagues';
const PROP_CAT = /player|passing|rushing|receiving|td scorer|goalie|shots|points|rebounds|assists|threes|combos|defense/i;

function dkSelections(j) {
  // Turn the feed's events/markets/selections into over/under pairs.
  const events = new Map((j.events || []).map((e) => [String(e.id), e]));
  const markets = new Map((j.markets || []).map((m) => [String(m.id), m]));
  const pairs = new Map();
  for (const s of j.selections || []) {
    const label = String(s.label || s.outcomeType || '').toLowerCase();
    if (label !== 'over' && label !== 'under') continue;
    const m = markets.get(String(s.marketId));
    if (!m) continue;
    const player = (s.participants || []).find((p) => (p.type || '').toLowerCase() === 'player')?.name
      || (s.participants || [])[0]?.name;
    if (!player || s.points == null) continue;
    const k = `${m.id}|${s.points}`;
    const row = pairs.get(k) || { market: m, player, line: Number(s.points), event: events.get(String(m.eventId)) };
    row[label] = parseAmerican(s.displayOdds?.american ?? s.odds?.american ?? s.americanOdds);
    pairs.set(k, row);
  }
  return [...pairs.values()];
}

export async function draftKingsProps(league) {
  const L = LEAGUES[league];
  const root = await getJSON(`${DK_BASE}/${L.dk}`, { name: `DraftKings ${league} menu` });
  if (!root) return { props: [], unknownStats: [] };
  const subs = (root.subcategories || []).filter((s) => {
    const cat = (root.categories || []).find((c) => c.id === s.categoryId);
    return PROP_CAT.test(cat?.name || '') && /o\/u|over|under|yards|points|rebounds|assists|threes|shots|saves|receptions/i.test(s.name || '');
  });
  const unknownStats = new Set();
  const props = [];
  const results = await pool(subs.slice(0, 40), 4, (s) =>
    getJSON(`${DK_BASE}/${L.dk}/categories/${s.categoryId}/subcategories/${s.id}`, { name: `DraftKings ${league} ${s.name}` }));
  for (const j of results) {
    if (!j) continue;
    for (const row of dkSelections(j)) {
      if (row.over == null || row.under == null) continue;
      const rawStat = row.market.marketType?.name || row.market.name?.replace(row.player, '') || '';
      const code = statCode(rawStat.replace(/o\/u/i, ''), league);
      if (!code) { unknownStats.add(rawStat); continue; }
      props.push({
        source: 'DK',
        league,
        player: row.player,
        key: normName(row.player),
        stat: code,
        line: row.line,
        over: row.over,
        under: row.under,
        fairOver: devig(row.over, row.under),
        event: row.event?.name,
        start: row.event?.startEventDate,
      });
    }
  }
  // Keep only the main line per player+stat (the one closest to even odds).
  const best = new Map();
  for (const p of props) {
    const k = `${p.key}|${p.stat}`;
    const cur = best.get(k);
    if (!cur || Math.abs(p.fairOver - 0.5) < Math.abs(cur.fairOver - 0.5)) best.set(k, p);
  }
  return { props: [...best.values()], unknownStats: [...unknownStats] };
}

// ---------------- DraftKings public betting splits ----------------
// DraftKings publishes % of bets and % of money (handle) per game. We read the page text.
export async function draftKingsSplits() {
  const html = await getText('https://dknetwork.draftkings.com/draftkings-sportsbook-betting-splits/', { name: 'DraftKings betting splits' });
  if (!html) return { rows: [], raw: null };
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#8722;|&minus;/g, '-')
    .split('\n').map((s) => s.trim()).filter(Boolean);
  // Pattern on the page: <selection> <odds> <handle%> <bets%>, grouped under a game title "AWAY @ HOME"
  const rows = [];
  let game = null, market = null;
  for (let i = 0; i < text.length; i++) {
    const t = text[i];
    if (/ @ /.test(t) && t.length < 80) { game = t; continue; }
    if (/^(Moneyline|Spread|Total)$/i.test(t)) { market = t; continue; }
    const h = text[i + 2], b = text[i + 3];
    if (game && market && /^[+\-−]?\d{3,4}$/.test(text[i + 1] || '') && /^\d{1,3}%$/.test(h || '') && /^\d{1,3}%$/.test(b || '')) {
      rows.push({ game, market, side: t, odds: parseAmerican(text[i + 1]), handlePct: parseInt(h), betsPct: parseInt(b) });
      i += 3;
    }
  }
  return { rows, raw: html.length > 400000 ? html.slice(0, 400000) : html };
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

// ---------------- ESPN rosters + game logs (for hit rates) ----------------
export async function espnRosterIndex(league) {
  const L = LEAGUES[league];
  const teams = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${L.espn}/teams`, { name: `ESPN ${league} teams` });
  const list = teams?.sports?.[0]?.leagues?.[0]?.teams?.map((t) => t.team) || [];
  const index = {};
  await pool(list, 6, async (t) => {
    const r = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${L.espn}/teams/${t.id}/roster`);
    const athletes = (r?.athletes || []).flatMap((a) => (a.items ? a.items : [a]));
    for (const a of athletes) index[normName(a.displayName || a.fullName)] = { id: a.id, team: t.abbreviation, pos: a.position?.abbreviation };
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
  sog: [['shotsTotal', 'shots', 'shotsOnGoal']], saves: [['saves']], goals: [['goals']], hits: [['hits']], nhl_blk: [['blockedShots']],
};

export async function espnGameLog(league, athleteId) {
  const L = LEAGUES[league];
  const j = await getJSON(`https://site.web.api.espn.com/apis/common/v3/sports/${L.espn}/athletes/${athleteId}/gamelog`);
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
  const out = { names, games: games.slice(0, 20).map((g) => {
    const row = { date: g.date, opp: g.opp };
    for (const [code, parts] of Object.entries(LOG_COLS)) {
      let sum = 0, ok = true;
      for (const opts of parts) { const v = val(g, opts); if (v == null) { ok = false; break; } sum += v; }
      if (ok) row[code] = sum;
    }
    return row;
  }) };
  return out;
}
