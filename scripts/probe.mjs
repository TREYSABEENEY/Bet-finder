// Diagnostic: shows which games the DraftKings betting splits page covers. Run by hand from the Actions tab.
import { draftKingsSplits } from './sources.mjs';
async function get(url) { const r = await fetch(url, { headers: { 'User-Agent': 'bet-finder diagnostic' } }); return r.text(); }
const s = await draftKingsSplits();
const games = {};
for (const r of s.rows) games[`${r.league} | ${r.game}`] = (games[`${r.league} | ${r.game}`] || 0) + 1;
console.log('rows', s.rows.length); console.log(JSON.stringify(games, null, 1));
for (const [lg, eg] of [['NBA', 42648], ['NHL', 42133]]) {
  const html = await get(`https://dknetwork.draftkings.com/draftkings-sportsbook-betting-splits/?tb_eg=${eg}&tb_edate=today&tb_emt=0&tb_page=1`);
  const body = html.slice(html.indexOf('<main'));
  const text = body.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<svg[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean);
  const i = text.findIndex((l) => /^\d{1,3}%$/.test(l));
  console.log(`=== ${lg} text lines`, text.length, 'first % at', i);
  console.log(text.slice(Math.max(0, i - 60), i + 40).join(' | '));
  const links = [...new Set([...html.matchAll(/tb_eg=(\d+)[^"']*itm_content=([A-Za-z]+)/g)].map((m) => m[1] + ':' + m[2]))];
  console.log('league links', links.join(', '));
  const dates = [...new Set([...html.matchAll(/tb_edate=([a-z0-9]+)/g)].map((m) => m[1]))];
  console.log('date options', dates.join(', '));
}
