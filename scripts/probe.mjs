const O = 'https://treysabeeney.github.io';
const UAs = {
  headless: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Mobile Safari/604.1',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  none: undefined,
};
const urls = ['https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?_=5', 'https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?_=5', 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=401937079&_=5'];
for (const [k, ua] of Object.entries(UAs)) for (const u of urls) {
  const h = { Origin: O, Referer: O + '/Bet-finder/' }; if (ua) h['User-Agent'] = ua;
  try { const r = await fetch(u, { headers: h }); console.log(k, r.status, 'ACAO=', r.headers.get('access-control-allow-origin'), r.headers.get('server'), u.split('/apis')[0].slice(8), u.split('?')[0].split('/').pop()); } catch (e) { console.log(k, 'ERR', e.message); }
}
// Real headless browser from this runner
const { chromium } = await import('playwright').catch(() => ({}));
if (chromium) {
  const b = await chromium.launch(); const pg = await b.newPage();
  await pg.goto('https://treysabeeney.github.io/Bet-finder/');
  for (const u of urls) console.log('browser', await pg.evaluate(async (x) => { try { const r = await fetch(x); return r.status; } catch (e) { return 'ERR ' + e.message; } }, u), u.split('?')[0].split('/').pop());
  await b.close();
} else console.log('no playwright here');
