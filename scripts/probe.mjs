// Diagnostic: game picks tracked per sport.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?t=' + Date.now())).json();
const G = D.record?.games || {};
const by = {}; for (const k of Object.keys(G.allTime || {})) { const lg = k.split('|')[0]; by[lg] = (by[lg] || 0) + Object.values(G.allTime[k]).reduce((a, b) => a + b, 0); }
console.log('ALLTIME', JSON.stringify(by));
const rec = {}; for (const k of G.recent || []) rec[k.league] = (rec[k.league] || 0) + 1;
console.log('RECENT', JSON.stringify(rec), 'pending', G.pending);
const gp = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/game-picks.json?t=' + Date.now())).json();
const pend = {}; for (const k of Object.values(gp)) if (!k.result) pend[k.league] = (pend[k.league] || 0) + 1;
console.log('PENDING', JSON.stringify(pend));
