# App design principles: what makes Bet Finder worth opening every day

Researched December 9, 2026 for Trey's Bet Finder project. This is the project's permanent reference for how the app should look, feel and grow. Any future thread working on the site (`site/`) should read it first, next to `docs/betting-principles.md` (which covers *what* makes a good bet; this file covers *how to show it*).

**The goal it serves:** an everyday app that Trey and friends open on phone or PC to cut research time and see good bets fast.

Sources are listed at the bottom. They are the apps themselves (store listings, release notes, user reviews), Google/web.dev platform docs, UX research (NN/g-style guidance, UXmatters), retention and notification benchmark reports, and public-health research on gambling tools. Vendor stats are marked as vendor stats.

---

## The short version (12 rules)

1. **The answer is the home screen.** Open the app and the best 3 to 5 bets for today are on screen within one second, no taps. Everything else is one tap deeper.
2. **Show cached data instantly, refresh in the background.** Never show a blank "Loading…" when the phone already has data from last time. Speed is the #1 thing users praise in Outlier and PrizePicks updates.
3. **One number, one color, one action per row.** Each pick row says who, what line, More or Less, and the edge. Tap to see why. Hit rates, splits and charts live behind the tap.
4. **Explain the "why" in one plain line.** "Hit in 8 of last 10, line dropped 1.5 since morning" beats a wall of stats. Trust comes from seeing the reason.
5. **Freshness must be obvious.** Every price shows how old it is. Old prices are greyed and labelled. Betting on a stale number is the worst failure the app can have.
6. **Give people a reason to come back daily, then honor it.** A morning "today's board is ready" alert and a results recap the next morning are the habit loop. One or two alerts a day, never more.
7. **Make sharing a pick, not sharing the app.** Friends share a specific bet or slip ("look at this"), and the link should open straight to that pick with a preview image.
8. **Get it on the home screen.** Installed web apps are opened far more often and are the only way to get iPhone notifications. Show a one-time, well-timed "Add to Home Screen" hint.
9. **Keep the tab bar to 4 or 5 and stable.** Thumb-reachable, same order forever, labels under icons.
10. **Never rely on red/green alone.** About 8% of men are red/green colorblind. Keep the + sign, the number and a shape/label with every color.
11. **Be honest about results.** Show the app's real record and each user's real profit, including losses. Avoid the dark patterns sportsbooks use (hiding net losses, nudging parlays).
12. **Measure the few things that matter:** does the home screen load fast, do people come back tomorrow, do they tap into picks, do they share.

---

## 1. What the successful apps do (and what users say about them)

| App | What it's loved for | What users complain about | Lesson for Bet Finder |
|---|---|---|---|
| **PrizePicks** | Dead-simple More/Less on one card; player profile with last-5 games and trends inside the app so you never leave; March 2025 update focused on "drastically reduced load times" and a cleaner board | Mandatory multi-pick entries; "goblin/demon" labels that nudge; profile showing gross winnings instead of profit | Copy the one-tap More/Less and in-app research. Do not copy the nudges. |
| **Outlier** (4.9★, ~17K ratings) | "User-friendly", all stats in one place, real-time updates, *time saved on research*, hit rate vs the prop line, splits (road, after loss, without a teammate), share betslip so friends can tail | Price; a redesign that *removed the hit-rate main view* in favor of +EV made loyal users angry | Hit rate vs the line is the thing people scan for. Don't take away a view people rely on daily. |
| **Pikkit** (4.9★, ~22K ratings) | Automatic bet tracking, analytics by sport/bet type, follow and tail friends, leaderboards, share bets; privacy (dollar amounts private by default) | Can't add bets manually from unsupported books; PrizePicks history imports incompletely | Tracking is sticky. Friends + leaderboards drive return visits. Keep money private by default. |
| **Action Network** | One place for odds, picks, and "My Action" (your bets with live win probability); custom line alerts; BetSync | Paywalled PRO tools | "Your bets, live" is a daily-open reason. Line alerts are a core feature, not extra. |
| **DraftKings** | Moving sportsbook, casino and fantasy into one "super app" in 2026; bet slip always one tap away (our observation) | Clutter from promos and casino (our observation) | A persistent, always-visible slip bar works. Keep the board free of clutter. |
| **StatMuse** | Ask a question in plain English, get one sentence plus one visual | — | Answers in sentences beat tables for casual users. Good model for the "why" line. |

**Common thread:** every top app wins on *time saved*. Users don't praise features, they praise "everything in one place" and "fast".

---

## 2. Home screen (the most important screen)

Research on sportsbook UX consistently says the same things: mobile-first, one-handed, minimal clutter, the most relevant bets up top, and a slip that's always one tap away.

**Recommended order on the home (Games tab → Today panel):**
1. A one-line status: "Updated 4 min ago · 12 games today". Already there. Keep it.
2. **Top picks (3 to 5 rows).** Already there. This is the hero. Every row shows player, line, More/Less button, edge badge, game time, and *one* reason line.
3. **Best bet at your sportsbooks** (1 to 3 +EV cards). Already there.
4. **Best combo** (1 card). Already there.
5. **Your slip / your pending bets** if you have any ("2 bets live tonight, both on track"). *Missing.* This is the "My Action" hook.
6. **Yesterday's results** ("App picks went 7-3 yesterday, +4.1 units"). *Missing.* This is the trust + habit hook.
7. Game list below.

**Rules:**
- Above the fold on a phone (about 650px tall) should be status + at least 3 top picks. Move the how-to card below the first picks, or shrink it to one line, so a new user sees value first.
- Empty states must say *when* things will be ready ("Props post around 10 AM Pacific on game days") and offer something to do now (see yesterday's results, browse games). The current empty messages do the first part well.
- Never show more than about 5 items in a home section; use "All 24 ›" links. Already done.

## 3. Showing the data clearly

From mobile-table research (UXmatters/Hoober) and data-viz accessibility guidance:

- **Progressive disclosure.** List rows show just enough to choose; details go on tap (sheet or page). Bet Finder's row → player page pattern is right. Keep the row to two lines max.
- **Keep the number the hero.** Bold the edge and the line, not the labels or units. Don't repeat "%" or "Points" in every cell when a header says it.
- **Right-align numbers in tables** (odds screen) so decimals line up; left-align names.
- **One plain-English reason per pick** generated from data already in the app: recent hit rate vs the line, line move since open, injury to a teammate, matchup rank. Outlier's "supporting stats" and StatMuse's sentence answers show this is what users want.
- **Hit-rate strip** (last 5/10 games as small bars vs the line) is the single most scanned visual in prop apps. Bet Finder has `miniBars`; make sure it's visible on the pick detail without scrolling.
- **Color:** green = edge, red = no edge works only if paired with signs and labels. Keep the `+4.1%` text on every badge, and add a shape (▲/▼ or ✓) where color is the only cue, e.g. hit grids. Check with a colorblind simulator. Use lightness differences, not just hue.
- **Odds format:** American odds everywhere (users' books use them), with implied % on tap for those who want it.
- **Freshness everywhere:** "DK 2 min ago", greyed "old" badge (already exists). Never mix fresh and stale prices without marking them.
- **Consistent words.** PrizePicks users think in "More / Less"; sportsbook users think "Over / Under". Use More/Less on PrizePicks rows and Over/Under on sportsbook rows, consistently.

## 4. Speed (feels instant, or people leave)

Benchmarks: Google found 53% of mobile visits are abandoned if a page takes over 3 seconds, and bounce probability rises 32% going from 1s to 3s. Core Web Vitals "good" targets: **LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1**.

Specific to Bet Finder (static site + `data/latest.json` refreshed every 10 min):
1. **Stale-while-revalidate for data (highest-value change).** Today `load()` waits for the network fetch of `data/latest.json` before rendering anything, and the service worker is network-first. On a weak signal (stadium, bar) that's a long blank screen. Instead: render from the last saved copy immediately (localStorage or the SW cache), show "Updating…", then swap in fresh data. Mark the cached view's age clearly.
2. **Keep `latest.json` small.** Measure its gzipped size; if it's over ~300 KB, split it (today's slate vs. history/game logs loaded on demand).
3. **Precache the shell** (already done in `sw.js`) and bump the cache version on every release (already done).
4. **Skeleton rows** instead of "Loading…" on first-ever load, so layout doesn't jump (CLS).
5. **Don't re-render the whole view on every tap** if it causes scroll jumps or lag on older phones; measure INP on a mid-range Android first before changing anything.
6. **Lazy-load headshots** (already `loading="lazy"`), and reserve their size so rows don't shift.

## 5. The daily habit loop

The "Hooked" model (trigger → action → variable reward → investment) is how every daily app is built. Applied honestly to Bet Finder:

| Step | Bet Finder version | Status |
|---|---|---|
| **Trigger** | Morning alert "Today's board: 14 edge picks, top is +6.2%"; line-move alerts on favorited players | ntfy alerts exist (`scripts/alerts.mjs`); needs an in-app way to turn them on |
| **Action** | Open → top picks already on screen → tap More/Less | Done |
| **Reward** | Seeing the slip's chance to cash; next morning, "your picks went 3-1" | Results recap missing |
| **Investment** | Favorites, saved bets in My Bets, chosen sportsbooks, bankroll | Done, all on-device |

**Retention reality check:** median apps keep ~25% of users on day 1, ~8% on day 7, ~4% on day 30. Users who do one meaningful thing in their first session retain 2 to 3x better, and apps above median nearly always have a reason to return within 24 hours. For Bet Finder, the "meaningful first action" is adding a pick to the slip or logging a bet; the "reason to return" is the morning board and the results recap.

**Notifications (rules):**
- Ask only after the user has done something (added a pick, logged a bet), never on first open. Users who opt in are about 4x more engaged and 2x more likely to stay (Pushwoosh vendor data), but a premature prompt is often a permanent "no".
- Max 1 to 2 a day by default, and let users pick types: morning board, big line moves on favorites, results.
- Every alert must deep-link to the exact pick, not just the home page.
- **iPhone web push** works only for apps added to the Home Screen (iOS 16.4+), the permission request must come from a tap, and iOS can drop subscriptions that go quiet or send silent pushes. Real web push would also need a place to store subscriptions, which a static GitHub Pages site doesn't have. **Recommendation: keep ntfy** (works today, free, no server), and add a clear "Get alerts" card in Settings that links to the ntfy topic with one-tap setup steps. Revisit native web push only if friends find ntfy too fiddly.
- App icon badges (`navigator.setAppBadge`) are supported for installed PWAs and could show today's edge-pick count. Nice-to-have.

## 6. Install on the home screen (PWA)

- iPhone has no install button event; the only path is Safari → Share → Add to Home Screen. Chrome on iOS can't install it. So: detect iOS Safari *not* in standalone mode (`navigator.standalone !== true` and not `display-mode: standalone`) and show a one-time, dismissible hint with the Share icon, *after* the user has used the app once (e.g. after adding a first pick), never on first load.
- On Android/desktop Chrome, catch `beforeinstallprompt`, hide it, and show your own "Install app" button in Settings and after a first pick.
- Never show install hints inside the installed app.
- Manifest is in good shape. Worth adding: `"id"`, `"description"`, a maskable icon (`"purpose": "maskable"`) so Android doesn't put the logo in a white circle, `"shortcuts"` (Best Bets, My Bets) for long-press menu, and `screenshots` for the richer Android install sheet.

## 7. Sharing with friends (growth)

Referred users retain best of any source. Friends are the whole growth plan for a free app.

1. **Share a pick or slip, not just the app.** A "Share" button on a pick and on the slip that sends text like "Bet Finder: LeBron More 24.5 Pts · hit 8 of last 10 · +5.1% edge" plus a link that opens that pick. The current share button only sends the home URL.
2. **Deep links.** Support `#pick/<id>` and `#slip/<ids>` routes so a shared link opens straight to the item (the app already uses `#game/<id>`).
3. **Link previews.** Add Open Graph tags (`og:title`, `og:description`, `og:image` 1200×630) to `index.html` so links in iMessage/Discord/WhatsApp show a branded card instead of a bare URL. A static image is fine to start.
4. **Tail button.** When a friend opens a shared slip, one tap adds those picks to their own slip (Outlier and Pikkit both do "tail").
5. **Later: a friends board.** Optional, opt-in leaderboard of units won among friends. Needs a backend, so only if the group wants it.

## 8. Navigation and layout

- **Bottom tab bar, 4 to 5 tabs, icon + label**, thumb reachable. Bet Finder has 5 (Games, Best Bets, Odds, Search, My Bets). Good. Don't add a 6th; put new things inside existing tabs or Settings.
- **League chips** at the top should remember the last choice (they do) and could scroll the user's favorite league to the front.
- **Tap targets at least 44×44 px** (Apple) / 48 dp (Android), especially More/Less buttons and stars.
- **Desktop/PC:** on wide screens use the space: two columns (picks list left, detail right) instead of a stretched phone layout. Max content width ~1100px.
- **Back button must work** everywhere (hash routes for every detail view) so Android back and browser back do the expected thing.
- **Pull-to-refresh** or a visible refresh button: people expect it in sports apps. The app already reloads when it comes back to the foreground, which is great; also show "Updated just now" afterwards so they know it happened.

## 9. Onboarding

- **No sign-up, no wall.** Value on first open (already true and a real advantage over every competitor).
- The 3-line how-to card is right. Show it *below* the first top picks, or as a one-line "New here? How it works ›". Teach by doing: highlight the first More/Less button with "Tap to add to your slip".
- Ask for settings (break-even, bankroll, books) only when they matter: e.g. ask "Which sportsbooks do you have?" the first time someone opens the Odds tab, with sensible defaults if they skip.
- Explain jargon inline with a tap-to-learn "?" on: edge, +EV, break-even, CLV, Flex vs Power. One sentence each, linking to `docs/betting-principles.md` ideas in plain words.

## 10. Trust and honesty (also what makes people stay)

- Show the app's **own track record** (already in the Today stats as "app win rate") with the sample size and a link to the full history. Don't hide bad weeks.
- My Bets should lead with **net profit** and units, not total winnings. Pikkit's privacy default (hide dollar amounts unless tapped) is a nice touch for when friends look over your shoulder.
- Always say **"confirm the line before you bet"** near the pick buttons (already in the how-to).
- Avoid the dark patterns sportsbooks are criticized for: no "lock of the day" hype, no pushing parlays (the app already shows the slip's real chance to cash, which is the honest version), no badges that imply a pick is "safe".
- **Responsible-use tools, lightly:** a bankroll setting already exists and drives unit sizes. Add a gentle note when the slip's stake exceeds the suggested size, and an optional weekly "you're down X units this week" in My Bets. Research on gambling tools (BIT/UK) finds warnings work best *before* a limit is hit and when setting a limit is as easy as removing one.

## 11. What to measure

Bet Finder has no accounts and no analytics. If Trey wants numbers, a privacy-friendly, free, cookie-less counter (e.g. GoatCounter) is enough. Track only:
- Daily visitors and how many come back the next day / week.
- Time to first render of picks (or just test with Lighthouse on a mid-range phone profile).
- % of visits that tap a pick or add to slip.
- Shares sent and links opened.

---

## Prioritized recommendations for Bet Finder

Ordered by value for effort. "S/M/L" is rough effort.

### Do now (polish pass)
1. **Instant open with last data (S/M).** Render saved data immediately, refresh in background, show "Updating…" then "Updated just now". Biggest speed win on weak signal.
2. **One-line "why" on each top pick (S).** Use data already in the app: last-10 hit rate vs this line, line move, key injury. Show it on the home's Top picks rows.
3. **Move the how-to below the first picks / shrink it (S).** First thing a new user sees should be bets, not instructions.
4. **Share a pick / share the slip with a deep link (S/M).** Text includes the pick, the reason and the edge; link opens `#pick/…` or `#slip/…`; opening a shared slip offers "Add these to my slip".
5. **Open Graph tags + a 1200×630 preview image (S).** Makes every shared link look legit in iMessage/Discord.
6. **Add-to-Home-Screen hint (S).** iOS Safari only, not installed, after first slip add, once, dismissible. `beforeinstallprompt` button for Android/desktop.
7. **Colorblind-safe cues (S).** Keep +/− signs and text on every colored element; add ▲/▼ or ✓/✗ to hit grids and line moves.

### Next
8. **Yesterday's results card on home (M).** "App picks went 7-3 (+4.1u)" and "Your logged bets: 2-1". Builds trust and the daily habit.
9. **"Get alerts" setup card (S)** in Settings for the existing ntfy alerts, with steps and the topic link; alerts deep-link to picks.
10. **Pending bets on home (M).** Logged pending bets for today with game status.
11. **Manifest upgrades (S):** maskable icon, shortcuts (Best Bets, My Bets), description, id.
12. **Desktop two-column layout (M).**
13. **Inline "?" explainers (S)** for edge, +EV, break-even, CLV, Flex vs Power.

### Later / only if wanted
14. App badge with today's edge-pick count (S, installed PWAs only).
15. Native web push instead of ntfy (L: needs somewhere to store subscriptions).
16. Friends leaderboard / follow a friend's slips (L: needs a backend).
17. Cookie-less analytics (S) if Trey wants to see usage.

### Don't do
- Don't add a 6th tab, sign-up, or ads.
- Don't remove a view people use daily (Outlier's backlash) — change things additively.
- Don't send more than ~2 alerts a day by default, or prompt for notifications on first open.
- Don't use hype labels or nudge toward bigger parlays.

---

## Sources

- PrizePicks, "New PrizePicks App Update: Faster, Smoother, Built for Action": https://www.prizepicks.com/playbook-article/new-prizepicks-app-update-faster-smoother-action
- Outlier on the App Store (features, ratings, reviews): https://apps.apple.com/us/app/-/id6443885102
- Pikkit on the App Store: https://apps.apple.com/us/app/id1586567110
- Action Network app page: https://www.actionnetwork.com/app
- Altenar, "Sportsbook UX Trends to Watch in 2026": https://altenar.com/en-us/blog/sportsbook-ux-trends-to-watch/
- Insider Sport, Gentoo Media Q&A on UX and retention: https://insidersport.com/2025/09/11/qa-gentoo-medias-nikola-lero-on-why-ux-drives-retention-in-sports-betting/
- Focus State, "Winning by design: deceptive UX patterns and sports betting apps": https://focusstate.substack.com/p/winning-by-design-deceptive-ux-patterns
- StatMuse, About: https://www.statmuse.com/company/about
- UXmatters (Steven Hoober), "Designing Mobile Tables": https://www.uxmatters.com/mt/archives/2020/07/designing-mobile-tables.php
- Tableau, "Examining data viz rules: don't use red and green together": https://www.tableau.com/blog/examining-data-viz-rules-dont-use-red-green-together
- Site speed statistics (Google 53%/3s, Google/SOASTA bounce, Core Web Vitals thresholds): https://colorlib.com/wp/site-speed-statistics/
- web.dev, "Installation prompt": https://web.dev/learn/pwa/installation-prompt
- PWA push notifications on iOS in 2026: https://webscraft.org/blog/pwa-pushspovischennya-na-ios-u-2026-scho-realno-pratsyuye?lang=en
- Pushwoosh, push opt-in benchmarks and best practices (vendor data): https://www.pushwoosh.com/blog/increase-push-notifications-opt-in.md
- UXCam, mobile app retention benchmarks: https://uxcam.com/blog/mobile-app-retention-benchmarks.md
- Covers, DraftKings super app plans: https://www.covers.com/industry/draftkings-plans-to-integrate-all-products-launch-super-app-in-march-2026
- Nir Eyal's Hook model (summary): https://fs.blog/hooked/
- Branch, user-generated sharing links: https://www.branch.io/resources/blog/how-mobile-apps-go-viral-user-generated-sharing-links/
- Behavioural Insights Team, Behavioural Audit of Gambling Management Tools (2024): https://www.bi.team/wp-content/uploads/2024/03/PUBLISHED-External-results-Behavioural-Audit-of-Gambling-Management-Tools.pdf
