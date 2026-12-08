// Diagnostic: (1) do ESPN prop items say which side they are? (2) is the official NBA injury report reachable?
const j = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : { _status: r.status }; } catch (e) { return { _err: e.message }; } };
const sb = await j('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard');
const ev = (sb.events || []).find((e) => e.status?.type?.state === 'pre') || sb.events?.[0];
const pb = await j(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${ev.id}/competitions/${ev.id}/odds/100/propBets?limit=6`);
for (const it of (pb.items || []).slice(0, 4)) {
  const { competition, athlete, provider, ...rest } = it;
  console.log('ITEM', JSON.stringify(rest).slice(0, 900));
}
// Official NBA injury report (PDF, posted several times a day)
const idx = await fetch('https://official.nba.com/nba-injury-report-2026-27-season/').then((r) => r.text()).catch((e) => 'ERR ' + e.message);
const links = [...String(idx).matchAll(/https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_[^"']+\.pdf/g)].map((m) => m[0]);
console.log('injury index length', String(idx).length, 'links', links.length, links.slice(-3).join(' '));
if (links.length) {
  const r = await fetch(links[links.length - 1]);
  const buf = Buffer.from(await r.arrayBuffer());
  console.log('pdf', r.status, buf.length, 'bytes', buf.slice(0, 8).toString());
  const zlib = await import('node:zlib');
  let text = '';
  const s = buf.toString('latin1');
  for (const m of s.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try { text += zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1') + '\n'; } catch {}
  }
  const strs = [...text.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:[^\]])*)\]\s*TJ/g)].map((m) => m[1] ?? (m[2].match(/\(((?:\\.|[^\\)])*)\)/g) || []).map((x) => x.slice(1, -1)).join('')).slice(0, 120);
  console.log('pdf text sample:', strs.join(' | ').slice(0, 2500));
}
