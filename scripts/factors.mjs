// Game factors for totals: stadium weather (NFL outdoor games) and referee tendencies (NBA and NFL).
// Context only: shown next to the total, never used to rank picks.
import path from 'node:path';
import { getJSON, getText, pool } from './lib.mjs';

const ESPN = { NBA: 'basketball/nba', NFL: 'football/nfl' };

// ---------- Weather: Open-Meteo (free, no key) ----------
// Weather only matters outdoors. ESPN's indoor flag is the main check; these lists catch venues it gets wrong.
// Fixed domes are always indoor. Retractable roofs get closed when it's cold, windy or wet (the home team decides
// before kickoff), and they're only opened in nice weather, so weather never changes a pick there either way.
const DOMES = /Ford Field|U\.?S\.? Bank Stadium|Caesars Superdome|Allegiant Stadium|SoFi Stadium|JMA Wireless Dome|Carrier Dome|Alamodome|Kibbie Dome|Holt Arena|DakotaDome|Superior Dome|Walkup Skydome|Tropicana Field/i;
const RETRACTABLE = /AT&T Stadium|NRG Stadium|Lucas Oil Stadium|State Farm Stadium|Mercedes-Benz Stadium/i;
export function markRoofs(games) {
  for (const g of games) {
    if (g.league !== 'NFL' && g.league !== 'NCAAF') continue;
    if (DOMES.test(g.venue || '')) g.indoor = true;
    else if (RETRACTABLE.test(g.venue || '')) g.roof = 'retractable';
  }
}
export async function addWeather(games, cache) {
  markRoofs(games);
  const out = games.filter((g) => (g.league === 'NFL' || g.league === 'NCAAF') && g.state === 'pre' && g.indoor === false && !g.roof && g.city && new Date(g.start) - Date.now() < 6 * 86400e3);
  cache.wx ||= {};
  for (const [id, v] of Object.entries(cache.wx)) if (Date.now() - Date.parse(v.at) > 12 * 3600e3) delete cache.wx[id];
  await pool(out, 4, async (g) => {
    // If this run's forecast call fails, keep the last good forecast (up to 12 hours old) instead of dropping it.
    if (cache.wx[g.id]) g.wx = cache.wx[g.id];
    const [city, state] = g.city.split(', ');
    let loc = cache.geo[g.city];
    if (!loc) {
      const r = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&country_code=US`, { name: 'Open-Meteo geocoding' });
      const hit = (r?.results || []).find((x) => !state || (x.admin1 || '').length === 0 || stateMatch(x.admin1, state)) || r?.results?.[0];
      if (!hit) return;
      loc = cache.geo[g.city] = { lat: hit.latitude, lon: hit.longitude };
    }
    const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&hourly=wind_speed_10m,wind_gusts_10m,precipitation_probability,precipitation,snowfall,temperature_2m&wind_speed_unit=mph&temperature_unit=fahrenheit&precipitation_unit=inch&forecast_days=7&timezone=UTC`, { name: 'Open-Meteo forecast' });
    if (!w?.hourly) return;
    const k = new Date(g.start); k.setUTCMinutes(0, 0, 0);
    const i0 = w.hourly.time.indexOf(k.toISOString().slice(0, 13) + ':00');
    if (i0 < 0) return;
    const span = [i0, i0 + 1, i0 + 2, i0 + 3].filter((i) => i < w.hourly.time.length); // the ~3 hours of the game
    const avg = (key) => Math.round(span.reduce((s, i) => s + (w.hourly[key][i] ?? 0), 0) / span.length * 10) / 10;
    const max = (key) => Math.max(...span.map((i) => w.hourly[key][i] ?? 0));
    const wx = { wind: avg('wind_speed_10m'), gust: max('wind_gusts_10m'), rainChance: max('precipitation_probability'), rain: Math.round(span.reduce((s, i) => s + (w.hourly.precipitation[i] ?? 0), 0) * 100) / 100, snow: Math.round(span.reduce((s, i) => s + (w.hourly.snowfall[i] ?? 0), 0) * 10) / 10, temp: Math.round(avg('temperature_2m')), at: new Date().toISOString() };
    // Research: sustained wind of 15+ mph cuts passing and kicking and pushes totals under; 20+ is a strong effect.
    const notes = [];
    if (wx.wind >= 20) notes.push(`Strong wind (${wx.wind} mph): passing, kicking and game totals lean under`);
    else if (wx.wind >= 15) notes.push(`Windy (${wx.wind} mph): passing and kicking lean under`);
    if (wx.snow >= 0.5) notes.push('Snow expected: scoring and passing usually drop');
    else if (wx.rain >= 0.1 && wx.rainChance >= 60) notes.push('Rain expected: ball security and passing take a hit');
    if (wx.temp <= 20) notes.push(`Very cold (${wx.temp}°F)`);
    wx.notes = notes;
    wx.impact = wx.wind >= 15 || wx.snow >= 0.5 || (wx.rain >= 0.1 && wx.rainChance >= 60);
    g.wx = wx; cache.wx[g.id] = wx;
  });
}
const STATES = { AL: 'Alabama', AZ: 'Arizona', CA: 'California', CO: 'Colorado', FL: 'Florida', GA: 'Georgia', IL: 'Illinois', IN: 'Indiana', LA: 'Louisiana', MA: 'Massachusetts', MD: 'Maryland', MI: 'Michigan', MN: 'Minnesota', MO: 'Missouri', NC: 'North Carolina', NJ: 'New Jersey', NV: 'Nevada', NY: 'New York', OH: 'Ohio', PA: 'Pennsylvania', TN: 'Tennessee', TX: 'Texas', WA: 'Washington', WI: 'Wisconsin' };
const stateMatch = (admin1, st) => admin1 === st || admin1 === STATES[st];

// ---------- Referees ----------
// History: every finished game this season, from ESPN box scores (officials + closing total + final score).
export async function updateRefHistory(league, cache, { maxNew = 120 } = {}) {
  const H = (cache.games[league] ||= {});
  const seasonStart = league === 'NFL' ? new Date(Date.UTC(new Date().getUTCFullYear() - (new Date().getUTCMonth() < 6 ? 1 : 0), 8, 1)) : new Date(Date.UTC(new Date().getUTCFullYear() - (new Date().getUTCMonth() < 6 ? 1 : 0), 9, 18));
  const days = cache.days[league] ||= {};
  const todo = [];
  for (let d = new Date(seasonStart); d < Date.now() - 86400e3 * 0.5; d = new Date(d.getTime() + 86400e3)) {
    const key = d.toISOString().slice(0, 10).replace(/-/g, '');
    if (days[key] === 'done') continue;
    todo.push(key);
  }
  // Day lists (one scoreboard call per day; NFL days without games are cheap too)
  await pool(todo.slice(0, 200), 6, async (key) => {
    const sb = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${ESPN[league]}/scoreboard?dates=${key}`, { name: `ESPN ${league} scoreboards (referee history)` });
    if (!sb) return;
    const evs = (sb.events || []).filter((e) => e.status?.type?.completed);
    for (const e of evs) if (!H[e.id]) H[e.id] = null;
    if ((sb.events || []).every((e) => e.status?.type?.completed) || !(sb.events || []).length) days[key] = 'done';
  });
  const need = Object.keys(H).filter((id) => H[id] == null).slice(0, maxNew);
  await pool(need, 6, async (id) => {
    const s = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${ESPN[league]}/summary?event=${id}`, { name: `ESPN ${league} box scores (referee history)` });
    if (!s) return;
    const refs = (s.gameInfo?.officials || []).map((o) => ({ name: o.displayName || o.fullName, pos: o.position?.name || '' }));
    const comps = s.header?.competitions?.[0]?.competitors || [];
    const pts = comps.reduce((t, c) => t + Number(c.score || 0), 0);
    const line = (s.pickcenter || []).find((p) => p.overUnder != null)?.overUnder ?? null;
    const fouls = league === 'NBA' ? (s.boxscore?.teams || []).reduce((t, tm) => t + Number((tm.statistics || []).find((x) => x.name === 'fouls' || x.name === 'totalFouls')?.displayValue || 0), 0) : null;
    H[id] = { refs: league === 'NFL' ? refs.filter((r) => /^referee$/i.test(r.pos)).map((r) => r.name) : refs.map((r) => r.name), pts, line, fouls: fouls || null };
  });
  return { known: Object.values(H).filter(Boolean).length, pending: Object.values(H).filter((x) => x == null).length };
}

function refRecord(league, name, cache) {
  const games = Object.values(cache.games[league] || {}).filter((g) => g && g.refs.includes(name) && g.line != null);
  if (!games.length) return null;
  const over = games.filter((g) => g.pts > g.line).length, under = games.filter((g) => g.pts < g.line).length;
  const diff = games.reduce((s, g) => s + (g.pts - g.line), 0) / games.length;
  const fouls = games.filter((g) => g.fouls).map((g) => g.fouls);
  return { name, n: games.length, over, under, vsLine: Math.round(diff * 10) / 10, fouls: fouls.length ? Math.round(fouls.reduce((a, b) => a + b, 0) / fouls.length * 10) / 10 : null };
}
function leagueAvgFouls(cache) {
  const f = Object.values(cache.games.NBA || {}).filter((g) => g?.fouls).map((g) => g.fouls);
  return f.length ? Math.round(f.reduce((a, b) => a + b, 0) / f.length * 10) / 10 : null;
}

// Today's assignments. NBA: the league's official page (posted ~9 AM ET). NFL: ESPN once the crew is listed.
export async function addRefs(games, cache) {
  const nba = games.filter((g) => g.league === 'NBA' && g.state === 'pre');
  if (nba.length) {
    const html = await getText('https://official.nba.com/referee-assignments/', { name: 'NBA official referee assignments' }).catch(() => null);
    const tbl = html ? html.slice(html.indexOf('<table'), html.indexOf('</table>')) : '';
    for (const row of tbl.split(/<tr[^>]*>/).slice(1)) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (cells.length < 3) continue;
      const [away, home] = cells[0].split(' @ ').map((x) => x.trim().toLowerCase());
      const g = nba.find((x) => x.home.name.toLowerCase().includes(home) && x.away.name.toLowerCase().includes(away));
      if (!g) continue;
      g.refs = cells.slice(1, 4).map((c) => c.replace(/\s*\(#\d+\)/, '').trim()).filter(Boolean);
    }
  }
  const nfl = games.filter((g) => g.league === 'NFL' && g.state === 'pre' && new Date(g.start) - Date.now() < 5 * 86400e3);
  await pool(nfl, 4, async (g) => {
    const s = await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${ESPN.NFL}/summary?event=${g.id}`, { name: 'ESPN NFL officials' });
    const r = (s?.gameInfo?.officials || []).find((o) => /^referee$/i.test(o.position?.name || ''));
    if (r) g.refs = [r.displayName || r.fullName];
  });
  const avgF = leagueAvgFouls(cache);
  for (const g of games) {
    if (!g.refs?.length) continue;
    const recs = g.refs.map((n) => refRecord(g.league, n, cache)).filter(Boolean);
    // Crew view: the games these refs worked this season (a game counts once even if two of them were on it).
    const crewGames = Object.values(cache.games[g.league] || {}).filter((x) => x && x.line != null && g.refs.some((n) => x.refs.includes(n)));
    const crew = crewGames.length ? { n: crewGames.length, over: crewGames.filter((x) => x.pts > x.line).length, under: crewGames.filter((x) => x.pts < x.line).length, vsLine: Math.round(crewGames.reduce((s, x) => s + (x.pts - x.line), 0) / crewGames.length * 10) / 10 } : null;
    g.refInfo = { names: g.refs, refs: recs, crew, leagueFouls: g.league === 'NBA' ? avgF : null };
  }
}
