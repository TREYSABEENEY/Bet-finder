// Diagnostic: dump the graded history (compressed) so it can be studied offline.
import zlib from 'node:zlib';
const B = 'https://treysabeeney.github.io/Bet-finder/data/';
const get = async (f) => { try { const r = await fetch(B + f + '?_=' + Date.now()); return r.ok ? await r.json() : null; } catch { return null; } };
const latest = await get('latest.json');
const out = { archive: await get('learn-archive.json'), gamePicks: await get('game-picks.json'), gameAll: await get('game-picks-alltime.json'), propsAll: await get('props-alltime.json'),
  learn: latest?.learn, record: latest?.record ? { ...latest.record, games: { ...latest.record.games, recent: undefined } } : null, keys: latest && Object.keys(latest) };
const s = zlib.gzipSync(JSON.stringify(out)).toString('base64');
console.log('DUMPLEN', s.length);
for (let i = 0; i < s.length; i += 20000) console.log('DUMP', s.slice(i, i + 20000));
