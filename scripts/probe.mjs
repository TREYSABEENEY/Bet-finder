const J = async (u) => { const r = await fetch(u); return r.ok ? r.json() : null; };
const day = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
await Promise.all([['hockey', 'nhl'], ['basketball', 'nba']].map(async ([s, l]) => {
  const sb = await J(`https://site.web.api.espn.com/apis/site/v2/sports/${s}/${l}/scoreboard?dates=${day}`);
  for (const e of sb.events.filter((x) => x.status.type.state === 'pre').slice(0, 3)) {
    const j = await J(`https://sports.core.api.espn.com/v2/sports/${s}/leagues/${l}/events/${e.id}/competitions/${e.id}/odds/100/propBets?limit=1000`);
    const all = (j?.items || []); console.log('==', e.shortName, j?.pageCount, JSON.stringify(e.competitions[0].competitors.map((c) => [c.homeAway, c.team.id, c.team.abbreviation])));
    const tt = all.filter((x) => /team total|both teams|overtime/i.test(x.type?.name || ''));
    tt.forEach((x, i) => console.log('TT', i, x.type.name, x.type.id, x.team?.$ref?.match(/teams\/(\d+)/)?.[1], x.current?.target?.value, x.odds?.american?.value, Object.keys(x).join(',')));
    if (tt[0]) console.log('RAW', JSON.stringify(tt[0]), JSON.stringify(tt[1]), JSON.stringify(tt.find((x) => /Both/.test(x.type.name))));
  }
}));
