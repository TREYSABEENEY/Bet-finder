// Diagnostic: what the Odds page has to show right now (reads the published data).
const D = await (await fetch('https://treysabeeney.github.io/Bet-finder/data/latest.json?_=' + Date.now())).json();
const O = D.odds || {}; const now = Date.now();
console.log('ODDS at', JSON.stringify(O.at), 'propsAt', JSON.stringify(O.propsAt), 'plan', JSON.stringify(O.plan));
for (const k of ['evs', 'arbs', 'screen']) { const l = O[k] || []; console.log('ODDS', k, l.length, 'notStarted', l.filter((x) => new Date(x.start) > now).length, JSON.stringify([...new Set(l.map((x) => x.league))]), 'books', JSON.stringify([...new Set(l.map((x) => x.book))])); }
const pp = (D.props || []).filter((p) => p.pp && !p.live); console.log('ODDS pp', pp.length, JSON.stringify([...new Set(pp.map((p) => p.league))]));
console.log('ODDS keys', Object.keys(O).join(','));
