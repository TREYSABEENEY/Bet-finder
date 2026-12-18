const d = require('../site/data/latest.json'); const L = d.learn;
console.log(JSON.stringify({ calOn: L.calOn, sigOn: L.sigOn, weights: L.weights, propsAdjusted: L.propsAdjusted }));
console.log('weather games', JSON.stringify(d.games.filter((g) => g.wx || g.roof).map((g) => [g.league, g.venue, g.indoor, g.roof || '', g.wx && g.wx.impact])));
console.log('indoor/NBA/NHL games with weather impact (should be 0):', d.games.filter((g) => g.wx?.impact && (g.indoor !== false || g.roof || !['NFL', 'NCAAF'].includes(g.league))).length);
console.log('weather-signal props', d.props.filter((p) => p.learn && JSON.stringify(p.learn).includes('weather')).length);
