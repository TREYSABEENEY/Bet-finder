// Diagnostic: raw ESPN DraftKings prop items for the next NFL game (are prices attached?).
const nf = await (await fetch('https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard')).json();
const ne = nf.events[0];
const pb = await (await fetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${ne.id}/competitions/${ne.id}/odds/100/propBets?limit=1000`)).json();
console.log('NFL', ne.shortName, 'count', pb.count, 'pages', pb.pageCount);
let withOdds = 0; const types = {};
for (const it of pb.items || []) { if (it.odds?.american?.value != null) withOdds++; types[it.type?.name] = (types[it.type?.name] || 0) + 1; }
console.log('items with american odds', withOdds, 'of', (pb.items || []).length);
console.log('types', JSON.stringify(types).slice(0, 800));
const ex = (pb.items || []).find((i) => /yards/i.test(i.type?.name || ''));
if (ex) { const { competition, provider, ...rest } = ex; console.log('ITEM', JSON.stringify(rest).slice(0, 1200)); }
const last = (pb.items || []).map((i) => i.lastUpdated).sort().slice(-3); console.log('lastUpdated', last);
