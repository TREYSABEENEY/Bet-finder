// Diagnostic: prints what the public data sources return, so layouts can be checked. Run by hand from the Actions tab.
async function show(label, url, n = 1500) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'bet-finder diagnostic' } });
    const t = await r.text();
    console.log(`\n=== ${label} ${r.status} len=${t.length}`);
    if (n) console.log(t.slice(0, n));
    return { r, t };
  } catch (e) { console.log(`\n=== ${label} ERR ${e.message}`); return {}; }
}
const { t: html } = await show('DK splits page', 'https://dknetwork.draftkings.com/draftkings-sportsbook-betting-splits/', 0);
if (html) {
  const i = html.indexOf('Handle');
  console.log('--- splits page around "Handle" ---');
  console.log(html.slice(Math.max(0, i - 2500), i + 4000));
  const links = [...html.matchAll(/href="([^"]*betting-splits[^"]*)"/g)].map((m) => m[1]);
  console.log('--- splits links ---', [...new Set(links)].slice(0, 30));
}
const sb = await show('ESPN NBA scoreboard', 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard', 0);
let ev;
try { ev = JSON.parse(sb.t).events[0]; console.log('odds sample', JSON.stringify(ev.competitions[0].odds).slice(0, 1500)); } catch {}
if (ev) {
  const base = `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${ev.id}/competitions/${ev.id}/odds`;
  const { t } = await show('ESPN odds providers', base, 2000);
  try {
    for (const it of JSON.parse(t).items || []) {
      const id = it.provider?.id;
      console.log('provider', id, it.provider?.name);
      await show(`ESPN propBets provider ${id}`, `${base}/${id}/propBets?limit=5`, 2500);
    }
  } catch {}
}
const key = process.env.ODDS_API_KEY;
if (key) {
  const { r } = await show('The Odds API NBA events (free call)', `https://api.the-odds-api.com/v4/sports/basketball_nba/events?apiKey=${key}`, 300);
  console.log('credits remaining', r?.headers.get('x-requests-remaining'), 'used', r?.headers.get('x-requests-used'));
}
