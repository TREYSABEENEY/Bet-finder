// Diagnostic: how much history the records hold.
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now())).json();
const R = D.record || {};
console.log('RECP since', R.since, 'all', JSON.stringify(R.all).slice(0, 300));
const G = R.games || {};
console.log('RECG since', G.since, 'graded', G.graded, 'pending', G.pending, 'allTime', JSON.stringify(G.allTime).slice(0, 600));
const at = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/game-picks-alltime.json?_=' + Date.now())).json().catch(() => null);
console.log('RECG file keys', at && Object.keys(at).join(','), 'counted', at?.counted ? Object.keys(at.counted).length : null);
