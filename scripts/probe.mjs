// Diagnostic: which free injury / goalie sources exist for NFL, NHL and soccer?
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; BetFinder/1.0)' };
const get = async (u) => { try { const r = await fetch(u, { headers: UA }); return { s: r.status, t: await r.text() }; } catch (e) { return { s: 'ERR ' + e.message, t: '' }; } };
const show = (label, r, n = 400) => console.log(`\n== ${label}: ${r.s} len ${r.t.length}\n${r.t.slice(0, n).replace(/\s+/g, ' ')}`);

// robots.txt for the sites we might read
for (const host of ['www.nfl.com', 'www.dailyfaceoff.com', 'www.premierleague.com']) {
  const r = await get(`https://${host}/robots.txt`);
  const lines = r.t.split('\n');
  const start = lines.findIndex((l) => /^user-agent:\s*\*/i.test(l));
  console.log(`\n== robots ${host}: ${r.s}\n` + (start >= 0 ? lines.slice(start, start + 25).join('\n') : r.t.slice(0, 600)));
}

// NFL official injury report page
const nfl = await get('https://www.nfl.com/injuries/');
show('nfl injuries page', nfl, 300);
const rows = [...nfl.t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].slice(0, 6).map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
console.log('nfl rows', [...nfl.t.matchAll(/<tr/g)].length, JSON.stringify(rows));
console.log('nfl headings', JSON.stringify([...nfl.t.matchAll(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/g)].slice(0, 12).map((m) => m[1].replace(/<[^>]+>/g, '').trim())));

// ESPN NFL summary injuries + ESPN injuries endpoint for soccer
const sbN = JSON.parse((await get('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')).t || '{}');
const nEv = sbN.events?.[0];
if (nEv) { const s = JSON.parse((await get(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${nEv.id}`)).t || '{}'); console.log('\nnfl summary injuries', JSON.stringify(s.injuries || null).slice(0, 600)); }
for (const lg of ['soccer/eng.1', 'soccer/esp.1', 'soccer/uefa.champions', 'hockey/nhl']) {
  const r = await get(`https://site.api.espn.com/apis/site/v2/sports/${lg}/injuries`);
  show(`espn injuries ${lg}`, r, 300);
}

// NHL: ESPN probable goalies?
const sbH = JSON.parse((await get('https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard')).t || '{}');
const hEv = (sbH.events || []).find((e) => e.status?.type?.state === 'pre') || sbH.events?.[0];
if (hEv) {
  const c = hEv.competitions[0];
  console.log('\nnhl scoreboard probables', JSON.stringify(c.competitors.map((x) => x.probables || null)).slice(0, 500));
  const s = JSON.parse((await get(`https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/summary?event=${hEv.id}`)).t || '{}');
  console.log('nhl summary keys', Object.keys(s).join(','));
  for (const k of ['probables', 'goalies', 'rosters', 'injuries']) if (s[k]) console.log('nhl summary', k, JSON.stringify(s[k]).slice(0, 500));
}
// NHL official API: gamecenter landing (has goalie comparison before game)
const sched = JSON.parse((await get('https://api-web.nhle.com/v1/schedule/now')).t || '{}');
const g = sched.gameWeek?.flatMap((d) => d.games || []).find((x) => x.gameState === 'FUT' || x.gameState === 'PRE');
if (g) {
  const l = JSON.parse((await get(`https://api-web.nhle.com/v1/gamecenter/${g.id}/landing`)).t || '{}');
  console.log('\nnhl landing keys', Object.keys(l).join(','), 'matchup keys', Object.keys(l.matchup || {}).join(','));
  console.log('nhl goalieComparison', JSON.stringify(l.matchup?.goalieComparison || null).slice(0, 700));
}

// Daily Faceoff starting goalies
const df = await get('https://www.dailyfaceoff.com/starting-goalies');
show('dailyfaceoff starting goalies', df, 200);
const nd = df.t.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
if (nd) { const j = JSON.parse(nd[1]); const p = j.props?.pageProps || {}; console.log('df pageProps keys', Object.keys(p).join(',')); const d = p.data || p.games || p; console.log('df sample', JSON.stringify(Array.isArray(d) ? d[0] : d).slice(0, 1200)); }
