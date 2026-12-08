// Diagnostic: what soccer data is available (ESPN, DraftKings via ESPN, The Odds API, DK splits).
const KEY = process.env.ODDS_API_KEY;
const j = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : { _status: r.status }; } catch (e) { return { _err: e.message }; } };
for (const lg of ['eng.1', 'esp.1', 'uefa.champions']) {
  const sb = await j(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard`);
  const evs = sb.events || [];
  console.log(`\n== ${lg}: ${evs.length} events on scoreboard; day ${sb.day?.date}`);
  const cal = sb.leagues?.[0]?.calendar?.slice?.(0, 3);
  console.log('calendar sample', JSON.stringify(cal)?.slice(0, 200));
  const sbw = await j(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard?dates=20261208-20261216`);
  const wk = sbw.events || [];
  console.log(`next 8 days: ${wk.length} events`, wk.slice(0, 4).map((e) => `${e.shortName} ${e.date} ${e.status?.type?.state} odds:${JSON.stringify(e.competitions?.[0]?.odds?.[0] || {}).slice(0, 160)}`).join(' | '));
  const e = wk.find((x) => x.status?.type?.state === 'pre') || wk[0];
  if (!e) continue;
  const core = await j(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${lg}/events/${e.id}/competitions/${e.id}/odds`);
  console.log('core odds providers:', (core.items || []).map((i) => `${i.provider?.id}:${i.provider?.name}`).join(', '), core._status || '');
  const dk = (core.items || []).find((i) => String(i.provider?.id) === '100');
  if (dk) console.log('DK item keys', Object.keys(dk).join(','), 'details', dk.details, 'ou', dk.overUnder, 'spread', dk.spread, 'home', JSON.stringify(dk.homeTeamOdds).slice(0, 200), 'away', JSON.stringify(dk.awayTeamOdds).slice(0, 200), 'draw', JSON.stringify(dk.drawOdds).slice(0, 120));
  const pb = await j(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${lg}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=200`);
  console.log('propBets count', pb.count, pb._status || '', 'types:', [...new Set((pb.items || []).map((i) => i.type?.name))].slice(0, 30).join(' / '));
  const sum = await j(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/summary?event=${e.id}`);
  console.log('summary keys', Object.keys(sum).join(','), 'rosters', (sum.rosters || []).map((r) => `${r.team?.abbreviation}:${(r.roster || []).length}`).join(' '));
  const ath = (sum.rosters?.[0]?.roster || [])[0];
  if (ath) console.log('roster sample', JSON.stringify(ath).slice(0, 300));
}
// The Odds API (events endpoints cost nothing)
for (const sp of ['soccer_epl', 'soccer_spain_la_liga', 'soccer_uefa_champs_league']) {
  const ev = await j(`https://api.the-odds-api.com/v4/sports/${sp}/events?apiKey=${KEY}`);
  console.log(`\nOddsAPI ${sp}: ${Array.isArray(ev) ? ev.length : JSON.stringify(ev)} events; next: ${Array.isArray(ev) ? ev.slice(0, 3).map((x) => `${x.away_team} @ ${x.home_team} ${x.commence_time}`).join(' | ') : ''}`);
  if (Array.isArray(ev) && ev[0] && sp === 'soccer_epl') {
    const mk = await j(`https://api.the-odds-api.com/v4/sports/${sp}/events/${ev[0].id}/markets?apiKey=${KEY}&regions=us,us_dfs`);
    console.log('markets per book:', JSON.stringify((mk.bookmakers || []).map((b) => [b.key, b.markets.map((m) => m.key)])).slice(0, 1500));
  }
}
// DK splits page league ids for soccer: list the league options on the page
const html = await (await fetch('https://dknetwork.draftkings.com/draftkings-sportsbook-betting-splits/')).text();
const opts = [...html.matchAll(/tb_eg=(\d+)[^"']*["'][^>]*>([^<]{2,40})</g)].map((m) => `${m[1]}=${m[2].trim()}`);
console.log('\nDK splits league links:', [...new Set(opts)].slice(0, 60).join(' | '));
const sel = [...html.matchAll(/<option[^>]*value=["']?(\d{3,6})["']?[^>]*>([^<]{2,40})</g)].map((m) => `${m[1]}=${m[2].trim()}`);
console.log('DK splits options:', [...new Set(sel)].slice(0, 80).join(' | '));
