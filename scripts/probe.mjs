const UA = { 'user-agent': 'Mozilla/5.0 (compatible; BetFinder/1.0)' };
const j = async (u) => { try { const r = await fetch(u, { headers: UA }); return r.ok ? await r.json() : { _s: r.status }; } catch (e) { return { _e: e.message }; } };
const t = async (u) => { try { const r = await fetch(u, { headers: UA }); return { s: r.status, t: await r.text() }; } catch (e) { return { s: e.message, t: '' }; } };
// NBA referee assignments (official)
const ra = await t('https://official.nba.com/referee-assignments/');
console.log('NBA ref page', ra.s, ra.t.length);
const tbl = ra.t.slice(ra.t.indexOf('<table'), ra.t.indexOf('</table>') + 8).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
console.log('NBA ref table', tbl.slice(0, 900));
const rb = await t('https://official.nba.com/robots.txt'); console.log('robots', rb.t.slice(0, 400));
// ESPN NBA summary officials (final game yesterday)
const d = new Date(Date.now() - 86400000).toISOString().slice(0, 10).replace(/-/g, '');
const sb = await j(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${d}`);
const ev = sb.events?.[0];
if (ev) { const s = await j(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${ev.id}`); console.log('ESPN NBA officials', JSON.stringify(s.gameInfo?.officials || null).slice(0, 300), 'pickcenter total', s.pickcenter?.[0]?.overUnder); }
const sbT = await j('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard');
const evT = sbT.events?.find((e) => e.status.type.state === 'pre');
if (evT) { const s = await j(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${evT.id}`); console.log('ESPN NBA officials pregame', JSON.stringify(s.gameInfo?.officials || null).slice(0, 300)); }
// NFL: weather + venue + officials for next games
const nf = await j('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard');
for (const e of (nf.events || []).slice(0, 3)) { const c = e.competitions[0]; console.log('NFL', e.shortName, JSON.stringify(e.weather || null), JSON.stringify(c.venue?.address), c.venue?.indoor); }
const ne = nf.events?.find((e) => e.status.type.state === 'pre') || nf.events?.[0];
if (ne) { const s = await j(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${ne.id}`); console.log('NFL officials', JSON.stringify(s.gameInfo?.officials || null).slice(0, 300), 'weather', JSON.stringify(s.gameInfo?.weather || null)); }
// Open-Meteo
const geo = await j('https://geocoding-api.open-meteo.com/v1/search?name=Kansas%20City&count=1&country_code=US');
console.log('geo', JSON.stringify(geo.results?.[0] || geo).slice(0, 200));
const wx = await j('https://api.open-meteo.com/v1/forecast?latitude=39.1&longitude=-94.58&hourly=wind_speed_10m,wind_gusts_10m,precipitation_probability,temperature_2m&wind_speed_unit=mph&temperature_unit=fahrenheit&forecast_days=7&timezone=UTC');
console.log('wx', JSON.stringify(wx.hourly ? { t: wx.hourly.time.slice(0, 2), w: wx.hourly.wind_speed_10m.slice(0, 2) } : wx).slice(0, 300));
