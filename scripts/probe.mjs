// Diagnostic: graded picks by day (Pacific), for the daily record pop-up.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now())).json();
const day = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const tally = (list) => { const m = {}; for (const k of list || []) { const d = day(k.start); (m[d] ||= { w: 0, l: 0, p: 0, lg: {} }); m[d][k.outcome === 'win' ? 'w' : k.outcome === 'loss' ? 'l' : 'p']++; m[d].lg[k.league] = (m[d].lg[k.league] || 0) + 1; } return Object.entries(m).sort().slice(-5); };
console.log('REC props', D.record?.recent?.length, JSON.stringify(tally(D.record?.recent)));
console.log('REC games', D.record?.games?.recent?.length, JSON.stringify(tally(D.record?.games?.recent)));
console.log('REC keys', Object.keys(D.record || {}).join(','), 'updated', D.updated);
