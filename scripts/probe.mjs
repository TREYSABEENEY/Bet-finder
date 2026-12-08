// Diagnostic: soccer data in detail (today's Champions League games + upcoming EPL / La Liga).
const KEY = process.env.ODDS_API_KEY;
const j = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : { _status: r.status }; } catch (e) { return { _err: e.message }; } };
const day = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
for (const [lg, dt] of [['uefa.champions', new Date()], ['eng.1', new Date('2026-12-12T12:00:00Z')], ['esp.1', new Date('2026-12-12T12:00:00Z')]]) {
  const sb = await j(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard?dates=${day(dt)}`);
  const evs = sb.events || [];
  console.log(`\n== ${lg} ${day(dt)}: ${evs.length} events`);
  const e = evs[0];
  if (!e) continue;
  const c = e.competitions[0];
  console.log('event', e.shortName, e.date, e.status?.type?.state, 'competitors', c.competitors.map((t) => `${t.homeAway}:${t.team.abbreviation}/${t.team.displayName} rec ${t.records?.[0]?.summary} form ${t.form}`).join(' ; '));
  console.log('scoreboard odds', JSON.stringify(c.odds || []).slice(0, 600));
  const core = await j(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${lg}/events/${e.id}/competitions/${e.id}/odds`);
  console.log('core odds providers:', (core.items || []).map((i) => `${i.provider?.id}:${i.provider?.name}`).join(', '), core._status || '');
  for (const it of (core.items || []).slice(0, 2)) console.log('  provider', it.provider?.name, 'details', it.details, 'ou', it.overUnder, 'spread', it.spread, 'home', JSON.stringify(it.homeTeamOdds?.moneyLine ?? it.homeTeamOdds?.current?.moneyLine), 'away', JSON.stringify(it.awayTeamOdds?.moneyLine ?? it.awayTeamOdds?.current?.moneyLine), 'draw', JSON.stringify(it.drawOdds).slice(0, 150));
  const pb = await j(`https://sports.core.api.espn.com/v2/sports/soccer/leagues/${lg}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000`);
  const types = {};
  for (const i of pb.items || []) types[i.type?.name] = (types[i.type?.name] || 0) + 1;
  console.log('propBets count', pb.count, pb._status || '', 'types:', JSON.stringify(types).slice(0, 900));
  const s1 = (pb.items || [])[0];
  if (s1) console.log('prop sample', JSON.stringify(s1).slice(0, 500));
  const sum = await j(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/summary?event=${e.id}`);
  console.log('summary keys', Object.keys(sum).join(','));
  console.log('rosters', (sum.rosters || []).map((r) => `${r.team?.abbreviation}:${(r.roster || []).length} starters ${(r.roster || []).filter((a) => a.starter).length}`).join(' '));
  console.log('pickcenter', JSON.stringify(sum.pickcenter || []).slice(0, 400));
  const tid = c.competitors[0].team.id;
  const sch = await j(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/teams/${tid}/schedule`);
  console.log('team schedule events', (sch.events || []).length, (sch.events || []).slice(-3).map((x) => x.date).join(','));
  const pid = (sum.rosters?.[0]?.roster || [])[0]?.athlete?.id || s1?.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1];
  if (pid) {
    const gl = await j(`https://site.web.api.espn.com/apis/common/v3/sports/soccer/${lg}/athletes/${pid}/gamelog`);
    console.log('gamelog', pid, gl._status || '', 'names', JSON.stringify(gl.names || gl.labels || []).slice(0, 300), 'events', Object.keys(gl.events || {}).length);
  }
}
for (const sp of ['soccer_epl', 'soccer_uefa_champs_league']) {
  const ev = await j(`https://api.the-odds-api.com/v4/sports/${sp}/events?apiKey=${KEY}`);
  if (!Array.isArray(ev) || !ev[0]) continue;
  const mk = await j(`https://api.the-odds-api.com/v4/sports/${sp}/events/${ev[0].id}/markets?apiKey=${KEY}&regions=us,us_dfs,eu`);
  console.log(`\n${sp} books:`, (mk.bookmakers || []).map((b) => b.key).join(','));
  for (const b of mk.bookmakers || []) if (['prizepicks', 'underdog', 'draftkings', 'pinnacle', 'fanduel'].includes(b.key)) console.log(' ', b.key, b.markets.map((m) => m.key).join(','));
}
