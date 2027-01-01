// Phone test of the live site: taps through every screen, checks for errors, broken layout and bad data.
// Run by .github/workflows/e2e.yml. Prints a report to the log.
const { devices, ...engines } = require('playwright');
const fs = require('fs'), path = require('path');
const URL = process.env.SITE || 'https://treysabeeney.github.io/Bet-finder/';
const problems = [];
const note = (m) => { console.log(m); };
const bad = (m) => { problems.push(m); console.log('PROBLEM:', m); };

(async () => {
  const b = await engines[process.env.ENGINE || 'chromium'].launch();
  // LOCAL=site tests this checkout's app files against the live site's data, before anything is published.
  const phone = async () => {
    const c = await b.newContext({ ...devices['iPhone 13'], ...(process.env.LOCAL ? { serviceWorkers: 'block' } : {}) });
    if (process.env.LOCAL) await c.route((u) => u.href.startsWith(URL) && !u.pathname.includes('/data/'), (r) => {
      const f = path.join(process.env.LOCAL, decodeURIComponent(new globalThis.URL(r.request().url()).pathname.slice(new globalThis.URL(URL).pathname.length)) || 'index.html');
      return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404 });
    });
    return c;
  };
  const ctx = await phone();
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => bad(`JS error: ${e.message}`));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) bad(`console: ${m.text()}`); });
  pg.on('requestfailed', (r) => { if (!/espncdn|headshots/.test(r.url())) note(`request failed: ${r.url().slice(0, 120)} ${r.failure()?.errorText}`); });
  await pg.goto(URL, { waitUntil: 'networkidle' });
  await pg.waitForTimeout(1500);
  // The menu bar stays on the bottom edge and the top bar on the top edge, wherever the list is scrolled.
  // Neither may depend on the page's own scroll position: iPhones leave pinned bars floating mid-screen.
  const bars = async (where) => {
    const r = await pg.evaluate(() => {
      const s = document.querySelector('#scroll'), was = s.scrollTop, out = [];
      for (const y of [0, s.scrollHeight / 2, s.scrollHeight]) {
        s.scrollTop = y; window.scrollTo(0, 500);
        const t = document.querySelector('#tabs').getBoundingClientRect(), h = document.querySelector('header').getBoundingClientRect(), b = s.getBoundingClientRect();
        if (Math.abs(t.bottom - innerHeight) > 1) out.push(`menu bar ends at ${Math.round(t.bottom)} of ${innerHeight}`);
        if (Math.abs(h.top) > 1) out.push(`top bar starts at ${Math.round(h.top)}`);
        if (b.bottom > t.top + 1 || b.top < h.bottom - 1) out.push('list runs under a bar');
        if (scrollY) out.push(`the page itself scrolled ${scrollY}px`);
      }
      for (const q of ['header', '#tabs']) if (/fixed|sticky/.test(getComputedStyle(document.querySelector(q)).position)) out.push(`${q} is pinned`);
      s.scrollTop = was; return [...new Set(out)];
    });
    for (const x of r) bad(`${where}: ${x}`);
  };
  const overflow = async (where) => {
    // A game page slides in from 48px to the right; let that finish so it isn't counted as extra width.
    await pg.evaluate(() => document.querySelector('#view').getAnimations().forEach((a) => a.finish()));
    const o = await pg.evaluate(() => Math.max(...[document.documentElement, document.querySelector('#scroll')].map((x) => x.scrollWidth - x.clientWidth)));
    if (o > 2) bad(`${where}: page is ${o}px wider than the phone screen`);
    await bars(where);
  };
  let recaps = 0;
  const closeRecap = async () => { if (await pg.locator('#recap[open]').count()) { recaps++; const t = await pg.locator('#recap').innerText(); if (/undefined|NaN/.test(t)) bad('daily record pop-up shows undefined/NaN'); await pg.locator('#recap [data-rclose]').click(); await pg.waitForTimeout(250); } };
  const tap = async (sel, where) => {
    await closeRecap();
    const el = pg.locator(sel).first();
    if (!(await el.count())) { note(`(skip ${where}: nothing to tap)`); return false; }
    await el.scrollIntoViewIfNeeded().catch(() => {});
    await el.click({ timeout: 5000 }).catch(async () => { await closeRecap(); await el.click({ timeout: 5000 }).catch((e) => bad(`${where}: tap failed ${e.message.split('\n')[0]}`)); });
    await pg.waitForTimeout(250);
    if (/data-lg|Chips/.test(sel)) { await pg.waitForTimeout(800); await closeRecap(); }
    return true;
  };
  const empty = async (where) => {
    const t = (await pg.locator('#view').innerText()).trim();
    if (!t) bad(`${where}: blank screen`);
    if (/undefined|NaN|\[object Object\]/.test(t)) bad(`${where}: shows "${(t.match(/.{0,40}(undefined|NaN|\[object Object\]).{0,40}/) || [''])[0]}"`);
  };

  // ---- daily record pop-up: shows on first open, then closes ----
  await pg.waitForTimeout(1200);
  if (await pg.locator('#recap[open]').count()) {
    const t = (await pg.locator('#recap').innerText()).replace(/\s+/g, ' ');
    note(`Daily record pop-up: ${t.slice(0, 160)}`);
    if (/undefined|NaN/.test(t)) bad('daily record pop-up shows undefined/NaN');
    await pg.locator('#recap [data-rclose]').click(); await pg.waitForTimeout(300);
    if (await pg.locator('#recap[open]').count()) bad('daily record pop-up did not close');
  } else note('Daily record pop-up: not shown (no graded picks yesterday?)');
  // ---- data checks ----
  const data = await pg.evaluate(() => {
    const now = Date.now();
    const out = { games: D.games.length, props: D.props.length, issues: [] };
    for (const g of D.games) {
      if (g.state === 'pre' && now - new Date(g.start) > 45 * 60e3) out.issues.push(`game ${g.away.abbr}@${g.home.abbr} still "upcoming" ${Math.round((now - new Date(g.start)) / 60e3)} min after start`);
      if (!g.home?.abbr || !g.away?.abbr) out.issues.push(`game ${g.id} missing team`);
      if (g.more) {
        const okP = (x) => x > 0 && x < 1, okO = (x) => Number.isFinite(x) && Math.abs(x) >= 100;
        const nm = `${g.away.abbr}@${g.home.abbr}`;
        for (const t of g.more.teamTotals) if (!okP(t.fairOver) || !okO(t.over) || !okO(t.under) || !Number.isFinite(t.line) || !t.team) out.issues.push(`${nm} team total bad: ${JSON.stringify(t).slice(0, 120)}`);
        for (const t of g.more.yesno || []) if (!okP(t.fairYes) || !okO(t.yes)) out.issues.push(`${nm} yes/no market bad: ${JSON.stringify(t).slice(0, 120)}`);
        if (['NHL', 'NBA'].includes(g.league) && g.more.teamTotals.length) {
          const mains = teamTotalLeans(g);
          if (mains.length !== new Set(g.more.teamTotals.map((t) => t.team)).size) out.issues.push(`${nm} should have one main team total per team, has ${mains.length}`);
          // A higher line must always be less likely to go over; if not, the Over and Under prices were paired wrong.
          for (const tm of [g.home.abbr, g.away.abbr]) for (const mk of new Set(g.more.teamTotals.map((t) => t.market))) { const l = g.more.teamTotals.filter((t) => t.team === tm && t.market === mk).sort((a, b) => a.line - b.line); for (let i = 1; i < l.length; i++) if (l[i].fairOver >= l[i - 1].fairOver) out.issues.push(`${nm} ${tm} ${mk} team totals out of order`); }
        }
        for (const t of g.more.periods) if (!okP(t.fairOver ?? t.fairA) || !okO(t.a ?? t.over)) out.issues.push(`${nm} period line bad: ${JSON.stringify(t).slice(0, 120)}`);
        for (const t of g.more.oneway) if (!okP(t.est) || !okO(t.price) || !t.player) out.issues.push(`${nm} scorer market bad: ${JSON.stringify(t).slice(0, 120)}`);
        const ml3 = g.more.periods.filter((t) => t.kind === 'ml3');
        for (const t of ml3) if (Math.abs(t.fairA + t.fairB + t.fairC - 1) > 0.01) out.issues.push(`${nm} 3-way fair odds don't add to 100%`);
      }
    }
    const ids = new Set(D.games.map((g) => g.id));
    let noGame = 0, badFair = 0, badOdds = 0, unpriced = 0;
    for (const p of D.props) {
      if (!ids.has(p.gameId)) noGame++;
      if (p.fairOver != null && (p.fairOver <= 0 || p.fairOver >= 1)) badFair++;
      // A game where DraftKings priced some props but not others is a bug. A game with lines but no prices at all
      // just hasn't been priced yet (DraftKings posts lines first), so that's only a note.
      const soon = new Date((D.games.find((g) => g.id === p.gameId) || {}).start) - Date.now() < 36 * 3600e3;
      const gamePriced = D.props.some((q) => q.gameId === p.gameId && (q.dk?.over != null || q.alt));
      // ESPN fills in DraftKings prices gradually; only a game starting within 6 hours that still has gaps is a problem.
      const st = new Date((D.games.find((g) => g.id === p.gameId) || {}).start) - Date.now();
      // Games priced through the odds service (g.pricedStats) only get the main props priced; the rest are lines only by design.
      const g0 = D.games.find((g) => g.id === p.gameId) || {};
      // Priced only through the odds service: it doesn't list every player, so a few gaps there are expected.
      const ps = g0.pricedVia === 'odds-api' ? [] : g0.pricedStats;
      if (p.dk && !p.est && !p.alt && (p.dk.over == null || p.dk.under == null) && soon) { if (gamePriced && st < 6 * 3600e3 && (!ps || ps.includes(p.stat))) badOdds++; else unpriced++; }
    }
    if (noGame) out.issues.push(`${noGame} props point to a game that isn't listed`);
    if (badFair) out.issues.push(`${badFair} props with impossible fair chance`);
    if (badOdds) out.issues.push(`${badOdds} props missing DraftKings odds`);
    if (unpriced) console.log(`note: ${unpriced} props on games DraftKings hasn't priced yet`);
    const O = D.odds || {};
    out.evs = (O.evs || []).length; out.arbs = (O.arbs || []).length; out.screen = (O.screen || []).length;
    for (const e of O.evs || []) if (!(e.ev > 0 && e.ev < 0.25) || e.fairP <= 0 || e.fairP >= 1) out.issues.push(`odd +EV row ${JSON.stringify(e).slice(0, 120)}`);
    for (const a of O.arbs || []) if (!(a.profit > 0) || Math.abs(a.a.stake + a.b.stake - 1) > 0.01) out.issues.push(`odd arb row`);
    out.record = D.record?.all;
    out.updatedMinAgo = Math.round((now - new Date(D.updated)) / 60e3);
    out.live = D.games.filter((g) => g.state === 'in').map((g) => `${g.league} ${g.away.abbr}@${g.home.abbr}`);
    return out;
  });
  note(`Data: ${data.games} games, ${data.props} props, +EV ${data.evs}, arbs ${data.arbs}, odds screen ${data.screen} markets, updated ${data.updatedMinAgo} min ago, live: ${data.live.join(', ') || 'none'}`);
  note(`App record: ${JSON.stringify(data.record)}`);
  for (const i of data.issues.slice(0, 15)) bad(`data: ${i}`);
  if (data.updatedMinAgo > 20) bad(`data is ${data.updatedMinAgo} min old`);

  for (const theme of ['dark', 'light']) {
    if (theme === 'light') {
      await tap('#settingsBtn', 'settings');
      await pg.selectOption('#setTheme', 'light');
      await pg.locator('#settings button.primary').click();
      await pg.waitForTimeout(300);
      const bg = await pg.evaluate(() => getComputedStyle(document.body).backgroundColor);
      note(`light mode background: ${bg}`);
    }
    if (theme === 'dark') {
      await tap('#leagueChips [data-lg="SOCCER"]', 'league SOCCER');
      const subShown = await pg.isVisible('#soccerChips');
      if (!subShown) bad('soccer sub-picker did not appear');
      for (const lg of ['EPL', 'UCL', 'LALIGA']) {
        await tap('#soccerChips [data-lg="' + lg + '"]', 'soccer ' + lg);
        const ok = await pg.evaluate(() => document.querySelector('#leagueChips [data-lg="SOCCER"]').classList.contains('on'));
        if (!ok) bad('Soccer chip not highlighted on ' + lg);
      }
    }
    for (const lg of ['ALL', 'NBA', 'NFL', 'NHL', 'NCAAB', 'NCAAF']) {
      await tap(`#leagueChips [data-lg="${lg}"]`, `league ${lg}`);
      for (const tab of ['games', 'best', 'odds', 'players', 'log']) {
        await tap(`#tabs [data-tab="${tab}"]`, `tab ${tab}`);
        await empty(`${theme}/${lg}/${tab}`); await overflow(`${theme}/${lg}/${tab}`);
        if (tab === 'best' && theme === 'dark') {
          for (const c of await pg.locator('[data-bcat]').evaluateAll((els) => els.map((e) => e.dataset.bcat))) {
            await tap(`[data-bcat="${c}"]`, `best ${c}`); await empty(`${lg}/best/${c}`); await overflow(`${lg}/best/${c}`);
          }
        }
        if (tab === 'odds' && theme === 'dark') {
          for (const sec of ['+EV', 'Arbs', 'Screen', 'Pickem']) {
            await tap(`[data-osec="${sec}"]`, `odds ${sec}`); await empty(`${lg}/odds/${sec}`); await overflow(`${lg}/odds/${sec}`);
            if (sec === '+EV') for (const v of ['0', '5']) { await tap(`[data-minev="${v}"]`, `minEV ${v}`); await empty(`${lg}/odds/+EV/${v}`); }
            if (sec === '+EV') for (const k of ['Game lines', 'Props', 'All']) { await tap(`[data-okind="${k}"]`, `kind ${k}`); await empty(`${lg}/odds/${k}`); }
          }
        }
        if (tab === 'players' && theme === 'dark') {
          await pg.fill('#playerSearch', 'a'); await pg.waitForTimeout(300); await empty(`${lg}/search a`);
          await pg.fill('#playerSearch', 'zzzz'); await pg.waitForTimeout(300);
          await pg.fill('#playerSearch', '');
        }
      }
    }
  }
  // back to dark, All
  await tap('#settingsBtn', 'settings'); await pg.selectOption('#setTheme', 'dark'); await pg.locator('#settings button.primary').click();
  await tap('#leagueChips [data-lg="ALL"]', 'all');

  // ---- Lock of the Day flips open; top pick glows on its game card ----
  await tap('#tabs [data-tab="games"]', 'games');
  note(`Locks: ${await pg.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(D.locks?.today || {}).map(([k, v]) => [k, v.lock ? 'locked' : 'waiting']))))} | waiting cards ${await pg.locator('.lock.waiting').count()} | record ${await pg.evaluate(() => JSON.stringify(D.locks?.record?.all || null))}`);
  if (!(await pg.evaluate(() => !!D.locks?.record))) bad('Lock of the Day data missing');
  await tap('#tabs [data-tab="log"]', 'my bets'); if (!(await pg.locator('h3', { hasText: 'Lock of the Day record' }).count())) bad('My Bets is missing the Lock of the Day record'); await tap('#tabs [data-tab="games"]', 'games');
  if (await pg.locator('.lock').count()) bad('Lock of the Day cards showing on the All tab');
  { const lockLg = await pg.evaluate(() => { const T = D.locks?.today || {}; const sp = ['NBA', 'NHL', 'NFL', 'NCAAB', 'NCAAF'].find((k) => T[k]?.lock) || ['NBA', 'NHL', 'NFL'].find((k) => T[k]); return sp || null; });
    if (lockLg) { await tap(`#leagueChips [data-lg="${lockLg}"]`, `league ${lockLg}`); if (!(await pg.locator('.lock').count())) bad(`${lockLg} tab is missing its Lock of the Day card`); } }
  if (await pg.locator('.lock[data-lock]').count()) {
    await pg.locator('.lock[data-lock]').first().click(); await pg.waitForTimeout(900);
    if (!(await pg.locator('.lock.flipped').count())) bad('Lock of the Day did not flip open');
    await empty('lock of the day');
    note(`Lock of the Day: ${(await pg.locator('.lockface.back').innerText()).replace(/\s+/g, ' ').slice(0, 90)} | top-pick game cards: ${await pg.locator('.ev.topg').count()} | flame tags: ${await pg.locator('.tag.flame').count()}`);
  } else note('Lock of the Day: no pick today');
  await tap('#tabs [data-tab="log"]', 'my bets');
  if (!(await pg.locator('.badges .badge').count())) bad('My Bets is missing the badges');
  if (!(await pg.locator('#shareRecord').count())) bad('My Bets is missing the friends leaderboard');
  await empty('my bets extras');
  await tap('#tabs [data-tab="games"]', 'games'); await tap('#leagueChips [data-lg="ALL"]', 'all');
  // ---- every game page and section ----
  await tap('#tabs [data-tab="games"]', 'games');
  const hrefs = await pg.locator('a.ev').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  note(`Game cards: ${hrefs.length}`);
  let moreSeen = 0;
  for (const h of hrefs.slice(0, 12)) {
    await pg.evaluate((x) => { location.hash = x; }, h); await pg.waitForTimeout(400);
    const title = (await pg.locator('.gamehead').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60);
    for (const sec of ['best', 'money', 'players', 'teams', 'injuries']) {
      await tap(`[data-gsec="${sec}"]`, `${title} ${sec}`); await empty(`${title}/${sec}`); await overflow(`${title}/${sec}`);
    }
    if (await pg.locator('[data-gsec="more"]').count()) {
      moreSeen++;
      await tap('[data-gsec="more"]', `${title} more`); await empty(`${title}/more`); await overflow(`${title}/more`);
      if (!(await pg.locator('#view h3').count())) bad(`${title}: More bets tab has no sections`);
    }
    // open a player section, tap More: section must stay open
    await tap('[data-gsec="players"]', 'players');
    if (await pg.locator('details.player summary').count()) {
      await pg.locator('details.player summary').first().click(); await pg.waitForTimeout(200);
      const btn = pg.locator('details.player[open] [data-pick]').first();
      if (await btn.count()) {
        await btn.click(); await pg.waitForTimeout(300);
        if (!(await pg.locator('details.player[open]').count())) bad(`${title}: player section closed after tapping More/Less`);
        await pg.locator('details.player[open] [data-pick]').first().click().catch(() => {}); // undo
      }
    }
    // open a prop card
    await tap('[data-gsec="best"]', 'best');
    if (await tap('.prow[data-open]', `${title} open prop`)) { await empty(`${title} prop card`); await tap('.prow[data-open]', 'close prop'); }
  }
  await pg.evaluate(() => { location.hash = ''; });

  // ---- slip ----
  await tap('#tabs [data-tab="best"]', 'best');
  await tap('[data-bcat="All"]', 'all');
  const picks = pg.locator('.prow .ob[data-pick]');
  const n = Math.min(await picks.count(), 10);
  let added = 0;
  for (let i = 0; i < n && added < 5; i += 2) { await picks.nth(i).click(); await pg.waitForTimeout(150); added++; }
  if (added) {
    if (!(await pg.locator('#slipbar:not([hidden])').count())) bad('slip bar not showing after adding picks');
    const bar = await pg.locator('#slipbar').innerText();
    note(`slip bar: ${bar.replace(/\s+/g, ' ')}`);
    if (!bar.includes(String(added))) bad(`slip bar count wrong (added ${added}): ${bar}`);
    await pg.locator('#slipbar').click(); await pg.waitForTimeout(300);
    const sheet = await pg.locator('#slipSheet').innerText();
    if (!/Power|Flex/.test(sheet)) bad('slip sheet has no Power/Flex results');
    const evs = sheet.match(/[-+]\d+\.\d%/g) || [];
    note(`slip sheet entries: ${evs.join(' ')}`);
    await pg.locator('#clearSlip').click(); await pg.waitForTimeout(300);
    if (await pg.locator('#slipbar:not([hidden])').count()) bad('slip bar still showing after clearing');
  }

  // ---- My Bets: log, edit, delete ----
  await tap('#tabs [data-tab="log"]', 'log');
  await tap('#addBet', 'add bet');
  await pg.fill('#logForm [name=desc]', 'Test pick Over 20.5');
  await pg.fill('#logForm [name=stake]', '10');
  await pg.fill('#logForm [name=toWin]', '19.09');
  await pg.selectOption('#logForm [name=result]', 'win');
  await pg.locator('#logForm button[value=save]').click(); await pg.waitForTimeout(300);
  const logTxt = await pg.locator('#view').innerText();
  if (!logTxt.includes('Test pick')) bad('logged bet not listed');
  if (!/\$9\.09/.test(logTxt)) bad(`profit for a $10 bet returning $19.09 should be $9.09: ${(logTxt.match(/Profit\s*\S+/) || [''])[0]}`);
  await tap('[data-edit]', 'edit bet');
  await pg.locator('#logDelete').click(); await pg.waitForTimeout(300);
  if ((await pg.locator('#view').innerText()).includes('Test pick')) bad('deleted bet still listed');
  // Odds page must never be just a message: every section shows cards, a table or picks (All sports)
  await tap('#leagueChips [data-lg="ALL"]', 'all'); await tap('#tabs [data-tab="odds"]', 'odds');
  for (const sec of ['+EV', 'Arbs', 'Screen', 'Pickem']) {
    await tap(`[data-osec="${sec}"]`, `odds ${sec}`);
    const n = await pg.locator('#view .evc, #view .card, #view .prow, #view table').count();
    note(`Odds ${sec}: ${n} items`);
    if (!n) bad(`Odds ${sec} shows nothing but a message`);
  }
  // + Track from Odds tab prefill
  await tap('#tabs [data-tab="odds"]', 'odds'); await tap('[data-osec="+EV"]', '+EV'); await tap('[data-minev="0"]', '0');
  if (await tap('.evc [data-log]', 'track')) {
    const v = await pg.evaluate(() => ({ book: document.querySelector('#logForm [name=book]').value, desc: document.querySelector('#logForm [name=desc]').value, stake: document.querySelector('#logForm [name=stake]').value }));
    note(`+Track prefill: ${JSON.stringify(v)}`);
    if (!v.desc) bad('+ Track did not fill the bet');
    await pg.locator('#logForm button[value=cancel]').click();
  }

  // ---- new features: colors, refs, splits, teammate boosts, closing-line refs ----
  {
    const col = await pg.evaluate(() => { const cs = getComputedStyle(document.body); return { bg: cs.backgroundColor, blue: cs.getPropertyValue('--blue').trim(), accent: cs.getPropertyValue('--accent').trim() }; });
    note(`Colors: ${JSON.stringify(col)}`);
    if (!/rgb\(0, 0, 0\)/.test(col.bg)) bad(`background is not black: ${col.bg}`);
    const isBlue = (hex) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || ''); if (!m) return false; const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16)); return b > r + 40 && b > g + 20; };
    if (isBlue(col.blue) || isBlue(col.accent)) bad('a blue accent is still in the color scheme');
    const refG = await pg.evaluate(() => (D.games.find((g) => g.refInfo && g.state === 'pre') || {}).id);
    if (refG) {
      await pg.evaluate((id) => { location.hash = '#game/' + id; }, refG); await pg.waitForTimeout(600);
      const txt = await pg.locator('#view').innerText();
      if (!/Referees?/i.test(txt)) bad('referee card missing on a game with assigned refs'); else note('referee card shown');
      await empty('game page with referees');
      await pg.evaluate(() => { location.hash = ''; }); await pg.waitForTimeout(300);
    } else note('(no referee assignments right now)');
    const wxG = await pg.evaluate(() => (D.games.find((g) => g.wx && g.state === 'pre') || {}).id);
    if (wxG) { await pg.evaluate((id) => { location.hash = '#game/' + id; }, wxG); await pg.waitForTimeout(600); if (!/Weather at kickoff/i.test(await pg.locator('#view').innerText())) bad('weather card missing'); else note('weather card shown'); await pg.evaluate(() => { location.hash = ''; }); await pg.waitForTimeout(300); }
    else note('(no outdoor NFL games in the forecast window)');
    await tap('#tabs [data-tab="players"]', 'players');
    await pg.fill('#playerSearch', '').catch(() => {}); await pg.waitForTimeout(400);
    if (!/Teammate out boosts/i.test(await pg.locator('#view').innerText())) bad('Teammate out boosts section missing'); else note('Teammate out boosts section shown');
    // A prop with a with/without split: open its details and look for the tag.
    const wp = await pg.evaluate(() => { const p = D.props.find((q) => q.without?.length && !q.live); return p ? p.player : null; });
    if (wp) {
      await pg.fill('#playerSearch', wp).catch(() => {}); await pg.waitForTimeout(500);
      const row = pg.locator('.prow').first();
      if (await row.count()) { await row.click(); await pg.waitForTimeout(400); }
      const txt = await pg.locator('#view').innerText();
      if (/Without [\s\S]{0,60}out today/i.test(txt)) note(`with/without split shown for ${wp}`); else note(`(with/without tag not visible for ${wp} in search view)`);
      if (/vs [A-Z]{2,4}[\s\S]{0,80}meeting/i.test(txt)) note('vs-opponent split shown');
      await pg.fill('#playerSearch', '').catch(() => {});
    }
    // + My Bets keeps a reference so the closing line can be checked later.
    await tap('#tabs [data-tab="best"]', 'best');
    const row = pg.locator('.prow').first();
    if (await row.count()) {
      await row.click(); await pg.waitForTimeout(400);
      const mb = pg.locator('button[data-log]').first();
      if (await mb.count()) {
        await mb.click(); await pg.waitForTimeout(300);
        await pg.locator('#logForm [name=stake]').fill('5');
        await pg.locator('#logForm button[value=save]').click(); await pg.waitForTimeout(300);
        const ref = await pg.evaluate(() => { const b = JSON.parse(localStorage.getItem('bf.bets') || '[]').slice(-1)[0]; return b ? b.ref : null; });
        note(`saved bet ref: ${ref ? ref.slice(0, 120) : 'none'}`);
        if (!ref) bad('a bet tracked from the app has no closing-line reference');
        await pg.evaluate(() => { const a = JSON.parse(localStorage.getItem('bf.bets') || '[]'); a.pop(); localStorage.setItem('bf.bets', JSON.stringify(a)); });
      }
    }
  }

  // ---- Today panel on the home screen ----
  await tap('#tabs [data-tab="games"]', 'games');
  {
    // Home is games first, like a sportsbook: no "Top picks" block above the games.
    const txt = await pg.locator('#view').innerText();
    if (/top picks/i.test(txt)) bad('Top picks still shown on home (they belong in Best Bets)');
    const firstCard = await pg.evaluate(() => { const v = document.querySelector('#view'); const g = v.querySelector('a.ev'); const p = v.querySelector('.prow'); if (!g) return 'none'; if (!p) return 'games'; return g.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING ? 'games' : 'props'; });
    if (firstCard === 'props' && !(await pg.evaluate(() => favs.size))) bad('home shows props before the games');
    if (firstCard === 'none' && !/no upcoming games/i.test(txt)) bad('home shows no games and no message');
    note(`home: ${await pg.locator('#view a.ev').count()} game cards, first block = ${firstCard}`);
    note(`Pick counts: ${JSON.stringify(await pg.evaluate(() => { const o = {}; for (const p of D.props) { const e = edgeOf(p); const k = p.league; o[k] ||= { priced: 0, otherBooks: 0, picks: 0 }; if (p.dk.fairOver != null) o[k].priced++; if (p.alt) o[k].otherBooks++; if (e && e.edge > 0 && available(p)) o[k].picks++; } return o; }))}`);
  }
  if (await pg.locator('[data-tipdone]').count()) { await tap('[data-tipdone]', 'tip got it'); if (await pg.locator('[data-tipdone]').count()) bad('how-to card did not close'); }
  if (await pg.locator('.seeall').count()) { await tap('.seeall', 'see all'); note('see-all link works'); await tap('#tabs [data-tab="games"]', 'games'); }

  // ---- why lines, share a pick, instant open ----
  await tap('#tabs [data-tab="games"]', 'games');
  note(`why lines on home: ${await pg.locator('.why').count()}`);
  {
    const ctx2 = await phone(); const p2 = await ctx2.newPage();
    await p2.goto(URL); await p2.waitForTimeout(2500); // first visit saves data
    await p2.reload(); const t0 = Date.now();
    await p2.waitForSelector('.prow, a.ev, .empty, .warncard', { timeout: 8000 }).catch(() => {});
    note(`second open: content after ${Date.now() - t0} ms`);
    await ctx2.close();
  }

  // ---- research features: strong tags, teasers ----
  note(`STRONG tags on Best Bets: ${await (async () => { await tap('#tabs [data-tab="best"]', 'best'); return pg.locator('.strong').count(); })()}`);
  await tap('#tabs [data-tab="odds"]', 'odds');
  if (await pg.locator('[data-osec="Teasers"]').count()) { await tap('[data-osec="Teasers"]', 'teasers'); await empty('teasers'); note(`teaser legs: ${await pg.locator('#view .card').count()}`); await tap('[data-osec="+EV"]', '+EV'); }

  // ---- favorites ----
  await tap('#tabs [data-tab="best"]', 'best');
  if (await pg.locator('[data-bcat="All"]').count()) await tap('[data-bcat="All"]', 'all picks');
  if (await tap('.prow .star:not(.on)', 'favorite')) {
    note(`starred: ${JSON.stringify(await pg.evaluate(() => [...favs]))}`);
    await tap('#tabs [data-tab="games"]', 'games');
    if (!/your players today/i.test(await pg.locator('#view').innerText())) bad('favorite not shown on Games');
    await tap('#tabs [data-tab="best"]', 'best'); await tap('.prow .star.on', 'unfavorite');
  }

  // ---- My Bets: graded picks follow the sport tab ----
  {
    await pg.evaluate(() => { location.hash = ''; S.league = 'NHL'; S.tab = 'log'; render(); }); await pg.waitForTimeout(400);
    const leak = await pg.evaluate(() => {
      const txt = [...document.querySelectorAll('#view details')].map((d) => d.textContent).join(' ');
      const others = (D.record?.recent || []).filter((k) => k.league !== 'NHL').map((k) => k.player);
      const nhl = new Set((D.record?.recent || []).filter((k) => k.league === 'NHL').map((k) => k.player));
      return [...new Set(others.filter((n) => !nhl.has(n) && txt.includes(n)))].slice(0, 3);
    });
    if (leak.length) bad(`My Bets NHL tab shows other sports' graded picks: ${leak.join(', ')}`);
    else note('My Bets graded picks follow the sport tab');
    {
      await pg.evaluate(() => { S.league = 'ALL'; S.tab = 'log'; render(); }); await pg.waitForTimeout(300);
      const gr = pg.locator('[data-gprow]').first();
      if (await gr.count()) {
        const key = await gr.getAttribute('data-gprow'); await gr.click(); await pg.waitForTimeout(300);
        const n = await pg.evaluate((k) => { const r = document.querySelector(`[data-gprow="${k}"]`); const nx = r && r.nextElementSibling; return nx ? nx.querySelectorAll('tr').length : 0; }, key);
        if (!n) bad('Game picks record row did not open its list');
        else note(`Game picks record: "${key}" opens ${n} picks`);
        await empty('game picks record list'); await overflow('game picks record list');
      }
    }
    await pg.evaluate(() => { S.league = 'ALL'; S.tab = 'games'; render(); });
  }

  // ---- game leans: over/under, spread, winner ----
  {
    await pg.evaluate(() => { location.hash = ''; S.league = 'ALL'; render(); });
    await tap('#tabs [data-tab="best"]', 'best'); await tap('[data-bcat="Games"]', 'game picks');
    const n = await pg.locator('#view .leancard').count();
    const withLines = await pg.evaluate(() => D.games.filter((g) => g.state === 'pre' && g.lines).length);
    const bad50 = await pg.evaluate(() => D.games.filter((g) => g.state === 'pre' && g.lines).flatMap((g) => gameLean(g) || []).filter((l) => !(l.prob > 0 && l.prob < 1) || !l.side || /undefined|NaN/.test(l.side + l.label)).length);
    const labels = await pg.evaluate(() => { const c = {}; for (const g of D.games.filter((x) => x.state === 'pre' && x.lines)) for (const l of gameLean(g) || []) c[l.name + ':' + l.label] = (c[l.name + ':' + l.label] || 0) + 1; return c; });
    note(`Game picks: ${n} cards for ${withLines} games with lines | ${JSON.stringify(labels)}`);
    if (withLines && !n) bad('Game picks tab is empty although games have lines');
    if (bad50) bad(`${bad50} game leans with a broken side or chance`);
    await empty('best/Games'); await overflow('best/Games');
    // Colored lines on the home game cards, and the reasons on the game page.
    await pg.evaluate(() => { location.hash = ''; }); await tap('#tabs [data-tab="games"]', 'games');
    const colors = await pg.evaluate(() => ({ green: document.querySelectorAll('#view .ob.lg').length, violet: document.querySelectorAll('#view .ob.lv').length, yellow: document.querySelectorAll('#view .ob.ly').length, red: document.querySelectorAll('#view .ob.lr').length }));
    const formGames = await pg.evaluate(() => D.games.filter((g) => g.form).length);
    note(`Game card colors: ${JSON.stringify(colors)} | games with team form: ${formGames}`);
    const gid = await pg.evaluate(() => (D.games.find((g) => g.state === 'pre' && g.lines && !['EPL', 'LALIGA', 'UCL'].includes(g.league)) || {}).id);
    if (gid) {
      await pg.evaluate((id) => { location.hash = '#game/' + id; }, gid); await pg.waitForTimeout(500);
      const sum = await pg.locator('.leansum').count(), rowsN = await pg.locator('.leansum .leanrow').count();
      if (!sum || !rowsN) bad('game page is missing the app\'s picks and reasons');
      if (colors.red) bad('red highlight still shown on game cards');
      await overflow('game page picks');
      await pg.evaluate(() => { location.hash = ''; }); await pg.waitForTimeout(300);
    }
  }

  note(`More bets tab checked on ${moreSeen} game pages`);
  // ---- hockey: filters always there, team totals listed ----
  if (await pg.evaluate(() => D.games.some((g) => g.league === 'NHL' && g.state === 'pre'))) {
    await pg.evaluate(() => { location.hash = ''; }); await tap('#leagueChips [data-lg="NHL"]', 'league NHL'); await tap('#tabs [data-tab="best"]', 'best');
    const have = await pg.locator('[data-bcat]').evaluateAll((els) => els.map((e) => e.dataset.bcat));
    for (const c of ['Team totals', 'Points', 'Assists', 'Shots', 'Goalie', 'Goal scorers', 'Power play']) if (!have.includes(c)) bad(`NHL Best Bets is missing the ${c} filter`);
    const want = await pg.evaluate(() => D.games.filter((g) => g.league === 'NHL' && g.state === 'pre').reduce((n, g) => n + teamTotalLeans(g).length, 0));
    await tap('[data-bcat="Team totals"]', 'team totals'); const got = await pg.locator('.ttcard').count();
    if (got !== want) bad(`team totals: ${want} in the data, ${got} on screen`);
    const counts = {}; for (const c of ['Points', 'Assists', 'Shots', 'Goalie', 'Goal scorers', 'Power play']) { await tap(`[data-bcat="${c}"]`, c); await empty(`NHL ${c}`); await overflow(`NHL ${c}`); counts[c] = (await pg.locator('#view .prow').count()) + (await pg.locator('#view td a').count()); }
    for (const [c, st] of [['Points', 'pts'], ['Assists', 'ast'], ['Shots', 'sog'], ['Goalie', 'saves']]) if (!counts[c] && await pg.evaluate((k) => starters(D.props).some((p) => p.league === 'NHL' && p.stat === k && !p.live && !p.stale), st)) bad(`NHL ${c} filter is empty but the data has ${st} props`);
    note(`Hockey: ${got} team total picks, rows per filter ${JSON.stringify(counts)}`);
    await tap('#leagueChips [data-lg="ALL"]', 'all');
  }
  // ---- NBA: filters always there, team totals listed ----
  if (await pg.evaluate(() => D.games.some((g) => g.league === 'NBA' && g.state === 'pre'))) {
    await pg.evaluate(() => { location.hash = ''; }); await tap('#leagueChips [data-lg="NBA"]', 'league NBA'); await tap('#tabs [data-tab="best"]', 'best');
    const have = await pg.locator('[data-bcat]').evaluateAll((els) => els.map((e) => e.dataset.bcat));
    for (const c of ['Team totals', 'Points', 'Rebounds', 'Assists', 'Threes', 'Combos', 'Defense', 'Specials']) if (!have.includes(c)) bad(`NBA Best Bets is missing the ${c} filter`);
    const want = await pg.evaluate(() => D.games.filter((g) => g.league === 'NBA' && g.state === 'pre').reduce((n, g) => n + teamTotalLeans(g).length, 0));
    await tap('[data-bcat="Team totals"]', 'team totals'); const got = await pg.locator('.ttcard').count();
    if (got !== want) bad(`NBA team totals: ${want} in the data, ${got} on screen`);
    const counts = {}; for (const c of ['Points', 'Rebounds', 'Assists', 'Threes', 'Specials']) { await tap(`[data-bcat="${c}"]`, c); await empty(`NBA ${c}`); await overflow(`NBA ${c}`); counts[c] = (await pg.locator('#view .prow').count()) + (await pg.locator('#view td a').count()); }
    for (const [c, st] of [['Points', 'pts'], ['Rebounds', 'reb'], ['Assists', 'ast'], ['Threes', 'threes']]) if (!counts[c] && await pg.evaluate((k) => starters(D.props).some((p) => p.league === 'NBA' && p.stat === k && !p.live && !p.stale), st)) bad(`NBA ${c} filter is empty but the data has ${st} props`);
    note(`NBA: ${got} team total picks, rows per filter ${JSON.stringify(counts)}`);
    await tap('#leagueChips [data-lg="ALL"]', 'all');
  }
  note(`Daily record pop-ups seen (one per sport tab): ${recaps}`);
  // ---- college: own tabs, kept off the All board, game page has picks and no Players tab ----
  {
    const cnt = await pg.evaluate(() => ({ cbb: D.games.filter((g) => g.league === 'NCAAB').length, cfb: D.games.filter((g) => g.league === 'NCAAF').length }));
    note(`College games: ${JSON.stringify(cnt)}`);
    if (!cnt.cbb && !cnt.cfb) bad('no college games in the data');
    await pg.evaluate(() => { S.league = 'ALL'; location.hash = ''; render(); }); await pg.waitForTimeout(300);
    const leak = await pg.evaluate(() => [...document.querySelectorAll('#view .lgb')].filter((e) => /College/.test(e.textContent)).length);
    if (leak) bad(`${leak} college games on the All board`);
    const cg = await pg.evaluate(() => (D.games.find((g) => ['NCAAB', 'NCAAF'].includes(g.league) && g.state === 'pre' && g.lines) || {}).id);
    if (cg) {
      await pg.evaluate((id) => { location.hash = '#game/' + id; }, cg); await pg.waitForTimeout(500);
      const info = await pg.evaluate(() => ({ sum: document.querySelectorAll('.leansum .leanrow').length, players: [...document.querySelectorAll('[data-gsec]')].some((b) => b.dataset.gsec === 'players'), on: (document.querySelector('[data-gsec].on') || {}).dataset?.gsec, txt: document.querySelector('#view').innerText }));
      if (!info.sum) bad('college game page is missing the picks and reasons');
      if (info.players) bad('college game page shows a Players tab with nothing in it');
      if (/undefined|NaN/.test(info.txt)) bad('college game page shows undefined/NaN');
      note(`College game page: ${info.sum} picks, tab ${info.on}`);
      for (const sec of ['teams', 'money', 'injuries']) { await tap(`[data-gsec="${sec}"]`, 'college ' + sec); await empty('college game/' + sec); await overflow('college game/' + sec); }
      await pg.evaluate(() => { location.hash = ''; }); await pg.waitForTimeout(300);
    }
  }

  // ---- soccer match page shows player props, like the other sports ----
  const socG = await pg.evaluate(() => { const ids = [...new Set(D.props.filter((p) => ['EPL', 'LALIGA', 'UCL'].includes(p.league)).map((p) => p.gameId))]; return ids[0] || null; });
  if (socG) {
    await pg.evaluate(() => { S.league = 'ALL'; });
    await pg.evaluate((id) => { location.hash = '#game/' + id; }, socG);
    await pg.waitForTimeout(800);
    const bestRows = await pg.locator('#view .prow').count();
    await tap('#view [data-gsec="players"]', 'soccer players tab');
    const players = await pg.locator('#view details.player').count();
    note(`Soccer match ${socG}: ${bestRows} prop rows on Best Bets, ${players} players on Players & Props`);
    if (!bestRows && !players) bad('soccer match page shows no player props');
    await pg.evaluate(() => { location.hash = ''; });
    await pg.waitForTimeout(400);
  } else note('no soccer props right now (nothing to check on the match page)');

  // ---- live refresh (real ESPN, real browser) ----
  const liveG = await pg.evaluate(() => (D.games.find((g) => g.state === 'in') || {}).id);
  if (liveG) {
    await pg.evaluate((id) => { location.hash = '#game/' + id; }, liveG);
    await pg.waitForTimeout(20000);
    const r = await pg.evaluate((id) => { const g = D.games.find((x) => x.id === id); const ps = D.props.filter((p) => p.gameId === id); return { liveAt: g.liveAt ? Math.round((Date.now() - g.liveAt) / 1000) : null, score: `${g.away.score}-${g.home.score}`, status: g.statusText, fresh: ps.filter((p) => p.dk.updated && Date.now() - new Date(p.dk.updated) < 60e3).length, props: ps.length }; }, liveG);
    note(`Live game check: ${JSON.stringify(r)}`);
    if (r.liveAt == null || r.liveAt > 30) bad('live game did not refresh within 20 seconds');
    if (r.props && !r.fresh) bad('live props did not refresh');
    await empty('live game page');
  } else note('(no live game right now: live refresh not tested)');

  await b.close();
  console.log(`\n==== ${problems.length} problem(s) ====`);
  for (const p of [...new Set(problems)]) console.log(' -', p);
})();
