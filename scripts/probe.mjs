// Diagnostic: dump graded history (compressed) for offline study.
import zlib from 'node:zlib';
const B = 'https://treysabeeney.github.io/Bet-finder/data/';
const get = async (f) => { try { const r = await fetch(B + f + '?_=' + Date.now()); return r.ok ? await r.json() : null; } catch { return null; } };
const latest = await get('latest.json');
const out = { archive: await get('learn-archive.json'), locks: await get('locks.json'), learn: latest?.learn, record: latest?.record, updated: latest?.updated,
  props: (latest?.props || []).filter((p) => p.league === 'NBA').map((p) => ({ player: p.player, stat: p.stat, line: p.line, fairOver: p.fairOver, learn: p.learn, injury: p.injury?.status })) };
const s = zlib.gzipSync(JSON.stringify(out)).toString('base64');
console.log('DUMPLEN', s.length);
for (let i = 0; i < s.length; i += 20000) console.log('DUMP', s.slice(i, i + 20000));
