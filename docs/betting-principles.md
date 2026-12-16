# Betting principles: what long-term winners actually do

Researched December 8 to 9, 2026 for Trey's Bet Finder project. This is the project's permanent reference: any future thread working on picks, sizing or the app should read it first.

Sources are listed at the bottom. Advice came only from professional bettors, oddsmakers, quant/academic research and the math itself. Touts and pick-sellers were ignored on purpose, and affiliate sites were used only for math that can be checked.

---

## The short version (10 rules)

1. **Price beats picks.** Winners don't ask "who wins?" They ask "is this price wrong?" A good player at a bad number is a bad bet.
2. **Use the sharpest market as the truth.** Remove the book's cut (devig) from the sharpest odds you can find and treat that as the true chance. Bet only where another book or PrizePicks offers a better price than that.
3. **Beat the closing line.** Getting a better number than the final line before the game is the best sign you have a real edge, because results take thousands of bets to prove anything. But CLV must be big enough to beat the cut, so small CLV is not proof of profit.
4. **Shop every line.** Half a point or 10 cents of juice is the difference between winning and losing long term. Always take the best available number.
5. **Size bets small and steady.** 1 to 2% of bankroll per play, or a quarter to half of the Kelly amount. Overbetting a real edge can still go broke.
6. **Assume your edge is smaller than you think.** Everyone overestimates. Bet as if your true edge is about half of what your model says.
7. **Track everything.** Every bet, the price you got, the closing price, and the result. Judge yourself on process and CLV, not last week's wins.
8. **Specialize in softer markets.** Player props, smaller leagues and new lines are less efficient than NFL sides. That's where regular people can still find edges.
9. **Speed matters.** Edges come from injury news and stale lines. They disappear within minutes once the market reacts.
10. **Don't chase, don't tilt, don't parlay for fun.** No raising stakes to win back losses. Accept that 55% winners lose 4 or 5 in a row all the time.

---

## 1. The core idea: expected value (EV)

A bet is good only if **your true chance of winning is higher than the break-even chance the price implies**.

- At -110 the break-even is 52.4%. At -120 it's 54.5%.
- The book's cut (the "vig" or "hold") means that betting randomly loses about 4 to 5% on standard lines and much more on parlays and props.
- Pros like Gadoon "Spanky" Kyrollos describe their work as trading prices, not watching games. His team uses software to grade bets and flag line moves and injuries, and doesn't watch the games at all.

**Win rates of real winners are modest.** Rufus Peabody's published NFL picks went 55.4% over several years, which is elite. Anyone claiming 65%+ long term is selling something.

## 2. Find the true price (devigging)

- Take both sides of a market (Over -130 / Under +110), convert to implied chances, and scale them so they add up to 100%. That's the "fair" chance.
- The simple method (multiplicative) is fine for near-even lines. For lopsided lines, the **power method** is more accurate because books shade longshots more (favorite-longshot bias). A 12,600-prop NFL study found the power method fit results better at every book.
- **Which book is sharpest matters.** For game lines, Pinnacle and Circa are the reference. For props, no single book is sharp on everything. Pinnacle was most accurate on NFL props in the study above, with ESPN BET (now theScore Bet) second and **DraftKings the weakest**. FanDuel and Caesars set many of their own prop numbers and take larger sharp bets, so they move more honestly.
- Best practice: **average the devigged price from several books**, weighting sharper books more, instead of trusting one.
- Rufus Peabody blends their own model with the market (in NFL, about 45% model / 55% market). Even the best modelers trust the market more than themselves.

## 3. Closing line value (CLV)

- CLV = the price you got vs the final price before game time. If you bet Over 24.5 and it closes 25.5, you beat the close.
- Pros like Spanky call beating the close the key goal, because results are mostly noise until you have thousands of bets.
- **Caveat (Karl Whelan, economist, NBA moneylines 2022-2025):** about half of all bets had positive CLV, yet most of those groups still didn't profit. Only the top 10% by CLV made real money (about 11% return). CLV has to be **larger than the book's cut** to mean profit. Small CLV just means you lost less.
- Practical rule: track CLV on every pick. If your average CLV is clearly positive over 200+ bets, your method works. If it's not, results so far are probably luck either way.

## 4. Line shopping

- Free money that most bettors skip. Getting -105 instead of -115 on every bet is worth about 2% of everything you wager.
- DraftKings, Caesars and BetMGM often share the same prop odds source, so a different number at one of them stands out.
- When a prop is posted at one price everywhere, it's probably accurate. When one book or PrizePicks is a full point off the others, that's where the value is.

## 5. Player props and PrizePicks-style pick'em

**Why props are beatable:** there are thousands of them every day, and books can't price them all carefully. They protect themselves with low limits (often $500 to $1,000 even at good books) rather than sharp lines. That's an edge for small bettors.

**How PrizePicks works against you:** PrizePicks posts one line with no juice shown, but the payout table builds in the cut. These are the per-pick win rates you need just to break even (current standard payouts, independent picks):

| Entry | Payout | Break-even per pick |
|---|---|---|
| 6-pick Flex | 25x / 2x / 0.4x | **54.2%** |
| 5-pick Flex | 10x / 2x / 0.4x | **54.3%** |
| 6-pick Power | 37.5x | 54.7% |
| 5-pick Power | 20x | 54.9% |
| 3-pick Power | 6x | 55.0% |
| 4-pick Flex | 6x / 1.5x | 55.0% |
| 4-pick Power | 10x | 56.2% |
| 2-pick Power | 3x | 57.7% |
| 3-pick Flex | 3x / 1x | 57.7% |
| 2-pick Flex | 2x / 0.5x | 61.8% |

Goblin and Demon picks change these payouts, so the numbers above don't apply to them.

**The proven PrizePicks method** (used by sharp pick'em players and every legitimate optimizer):

1. Find the same prop at sportsbooks. Devig it to get a true chance.
2. Look for PrizePicks lines that are **stale or off** compared to the books (e.g., PrizePicks has 22.5 points, books have 23.5 at -120 for the over).
3. Only play picks whose true chance is above **about 55%**, and preferably 57%+ for a real cushion.
4. Use **5 or 6-pick Flex** with your strongest picks, since they have the lowest break-even. Avoid 2-pick entries.
5. **Correlation:** picks from the same game can be linked (QB passing yards Over + that QB's WR receiving yards Over). Positive correlation helps Power plays, but PrizePicks restricts obvious ones. Don't accidentally stack negatively linked picks (two players competing for the same shots).
6. Timing: lines are softest right after injury news and when lineups are confirmed. PrizePicks updates slower than books.
7. PrizePicks limits winning players too, so don't count on unlimited volume.

**Hit rates (last 5/10 games) are not edges by themselves.** The books already know them. Use them as a tiebreaker or to spot role changes (more minutes, new starter), not as the main reason to bet.

## 6. Bankroll management

- **Bankroll** = money set aside that you can lose fully without it affecting life. Never add to it to chase.
- **Unit** = 1% of bankroll. Most pros bet 0.5 to 3 units per play.
- **Kelly** says bet (edge ÷ odds) of your bankroll. Pros use **quarter to half Kelly**, because:
  - Betting 2x Kelly has zero long-term growth. More than 2x Kelly goes broke, even with a real edge.
  - If you think you win 58% but really win 55%, full Kelly makes you bet more than double what's right.
  - Full Kelly has about a 1-in-3 chance of halving your bankroll before doubling it. Half Kelly cuts that to about 1-in-9.
- For a PrizePicks 5 or 6-pick entry, Kelly says very small amounts (often well under 1% of bankroll) because so much of the payout comes from rare full hits.
- Re-size units as the bankroll changes (pros re-figure weekly or monthly). Cut size after a 20% drawdown.

## 7. Sharp vs public money

- "Fade the public" by itself is not a winning system. A study of about 117,000 games over nearly 30 years found that systematically betting favorites, home teams or overs is roughly break-even to slightly negative after the cut.
- The same study found lines **overreact to recent hot streaks**: about half the move toward a hot team reverses by the result in NBA spreads and totals. Fading big moves driven by "momentum" (not news) has a small edge, but usually not enough to beat the cut alone.
- Line moves are useful as **information**: a move against the side most bettors are on usually means larger, sharper bets came in. Use it to confirm a pick, not as the pick.
- Moves caused by real news (injuries, lineup changes) are correct. Don't fade those.

## 8. Discipline and mindset

- Judge decisions, not results. A good bet that loses is still a good bet.
- Expect long losing streaks. A 55% bettor will regularly go 3-7 over 10 picks.
- No "get it back" bets, no doubling up, no betting because a game is on TV.
- Fewer, better bets beat volume at bad prices.
- Keep records honestly. Most people who think they're winning aren't, once every bet is counted.
- Be skeptical of anyone selling picks. The math says real edges are small and real winners rarely sell them.

---

## 9. Player props deep dive

Added December 8, 2026 after a second round of research.

### Why props can be beaten

- **Too many lines to price well.** Books post props on almost every notable player, every game. They can't watch them all, so lines go stale.
- **Low limits are the books admitting it.** Winning prop bettors are often capped at $50 to $500, sometimes as low as $10. Books protect themselves with limits instead of sharp prices. A small bettor isn't hurt by that.
- **Props react last.** After injury, lineup or weather news, books move sides and totals first and props later. That gap of minutes (sometimes days) is the main edge.
- **Props are marketing.** Books offer them to attract casual bettors, who mostly bet overs. That keeps over prices a little worse than they should be.
- Realistic expectation from the Establish The Run writers: "you won't get rich," but disciplined prop betting can make "a good chunk of change."

### The 5 things winning prop bettors actually do

1. **Project minutes / snaps / ice time first, everything else second.** Almost every stat is (playing time) × (rate per minute). When a starter is ruled out, their minutes go to specific teammates. Re-project those teammates before the books do.
2. **Bet the news window.** Most edge is in the first few minutes (NBA, NHL) or first few days (NFL) after a role change. A PFF example: the market priced Bears TE Cole Kmet as a backup for two extra weeks after becoming the starter.
3. **Think in distributions, not averages.** A projection of 8.1 points doesn't mean "under 9.5." The player still clears 9.5 maybe 35% of the time, which is a good bet at +220 (31% break-even). The reverse is also true: an average above the line can still be a bad over.
4. **Check that the prop agrees with the game total and spread.** If a game total drops 3 points on weather or injury news but the player props didn't move, the unders are usually stale value.
5. **Shop and compare to the sharp books.** Prop odds update slowly and differ more across books than game lines. FanDuel and Caesars set many of their own prop numbers. DraftKings, Caesars and BetMGM sometimes share a feed, so one outlier book is the tell.

### Unders vs overs (the most consistent pattern in the research)

- **Stat lines are skewed.** A receiver can't get fewer than 0 yards but can get 150. A few huge games pull the average up, so the **typical (median) game is below the average**. Lines set near the average make unders hit more than 50%.
- **Casual bettors love overs**, so books shade overs to be slightly worse.
- **PFF's blind-betting results (NFL, 2020 to mid-2022):**
  - Running back receiving-yards unders: about +108 units, the best category.
  - Low-line yardage unders (receiving lines of 10 to 19 yards): over +70 units. Rushing lines of 0 to 9: nearly +30.
  - Passing-yards unders: profitable.
  - Receiving-yards overs: "very hard to win" long term.
  - Pass and receiving unders did best when the player's team was an underdog. Rushing unders did best when the team was favored.
- **Season-long props:** in one tracked season, unders went 250-101 (71%), mostly because books don't price in injury risk. A player who gets hurt can't go over.
- This does **not** mean "always bet unders." Books know about this bias and adjust. It means an under needs less evidence than an over, and an over needs a clear reason (role change, matchup, pace).
- On PrizePicks, this is a reason to look hard at "Less" picks, especially on low-volume players.

### NBA props

- **Minutes are king.** Watch the injury report and confirmed starting lineups (posted about 30 minutes before tip). A star sitting is the single biggest prop edge in basketball.
- **Usage shifts:** when a high-usage player sits, points and shot attempts move mostly to the other ball handlers. Rebounds go to the other bigs.
- **Pace and game total:** faster games and higher totals mean more possessions for everyone.
- **Blowout risk:** big spreads (10+) cut starters' fourth-quarter minutes. That favors unders for starters on heavy favorites.
- **Back-to-backs and rest:** older stars and players on minutes limits rest or play less on the second night.
- **Combo props** (points + rebounds + assists) have more variance and are often priced looser.

### NFL props

- **Snaps, routes and targets** drive everything. A WR who runs a route on 90% of dropbacks is a different player from one at 60%, even with the same past averages.
- **Usage is the hardest thing to project.** PFF found books overprice running backs' receiving work and trendy WR3s.
- **Game script:** underdogs throw more, favorites run more late. Match props to the spread.
- **Weather:** strong wind (about 15+ mph) hurts passing and kicking. Props often lag weather news.
- **Matchups:** some defenses consistently allow less than the market expects (e.g., to slot receivers or tight ends).
- **Timing:** props open early in the week and lag injury news until Sunday. The "inactive" list 90 minutes before kickoff is a second news window.

### NHL props

- **Time on ice and role:** a promotion to the top-six forwards or the first power-play unit is the strongest signal, best in the first few games before books adjust. Playing on a line with a star matters too.
- **Shots on goal** depend mostly on the player's own shot volume. Elite volume shooters go over far more reliably than depth players.
- **Team context:** shot-heavy teams vs teams that allow lots of shots favors shot overs. Expected goals per 60 minutes (xGF/60) over the last 5 to 10 games is a good measure of how much a team is creating.
- **Game totals:** a total moving from 6.5 to 7 favors points and shot overs.
- **Goalies:** saves props depend on who starts and how many shots the other team takes. Always wait for the confirmed starter. Backups often start the second game of back-to-backs.
- **0.5 lines** (one point, one goal) are almost always priced with heavy juice. Compare the devigged chance, not the plain odds.

### Correlation (for PrizePicks and same-game entries)

- Positive pairs: a QB's passing yards Over with that QB's top WR's receiving yards Over. A team's best scorer Over with the game total going Over.
- Negative pairs: two teammates both needing the same touches (two RBs, two ball-dominant guards). A star's points Over with an opposing goalie's saves Under.
- PrizePicks blocks many obvious positive pairs. What's left is usually avoiding bad combinations rather than finding great ones.

### Things winners ignore or discount

- "Hit the over in 8 of the last 10." Books know. Only useful if the role changed.
- Picks from touts and "lock of the day" accounts.
- Revenge games, "he's due," and other stories without numbers.
- Official box-score quirks: bets settle on the official stat, even when a broadcast tracker shows something different.

---

## 10. Pricing math, deeper (props and game lines)

Added December 9, 2026 in the third research pass.

### Devig methods, and why the simple one misleads on longshots

- **Simple (multiplicative):** scale both sides so they add to 100%. Fine when both sides are near -110.
- **Power method:** find the exponent k so that (implied A)^k + (implied B)^k = 1. It takes more of the book's cut from the longshot side, which matches reality.
- **Why it matters:** bettors overpay for longshots (the "favorite-longshot bias"). A study of about 36,600 college and pro basketball and football games found moneyline bets on the biggest underdogs lost about 22.6% on average while the biggest favorites lost only about 0.5%. Spread bets showed no such pattern. So the simple method makes underdogs look fairer than they are, and creates fake "+EV" longshots.
- Rule: use the power method (or Shin's method) for any market where one side is longer than about +150, and for all moneylines.

### Skip markets with a big cut

- Add up both sides' implied chances. The amount over 100% is the hold.
- Main game lines are about 4 to 5%. Props are often 7 to 10%+. The bigger the hold, the less reliable the devigged "fair" price is, and the harder it is to win.
- Pros pass on high-hold markets unless the edge is obvious, and line shop them hardest.

### Choose the right shape for the stat

- To move a fair price from one line to another (e.g., the book has 24.5 and PrizePicks has 23.5), you need an assumption about how the stat is spread out.
- **Low counts** (3-pointers, blocks, steals, NHL shots, goals, points, assists, TDs, strikeouts): use a **Poisson** or negative binomial shape. A bell curve is wrong here and gets the tails badly wrong.
- **Yardage:** skewed right (can't go below 0, can go way over). Use a skewed shape such as log-normal.
- **Points, rebounds, PRA in the NBA:** a bell curve is close enough near the middle.
- Shape errors are worst on alternate lines and Demons/Goblins, far from the main line. Prefer real prices at the exact line when any book has one.
- **Whole-number lines can push** (a refund at a book, a "removed pick" on PrizePicks that shrinks the entry). Count the push chance, don't treat it as a loss or a win.

### Weight books by how sharp they are

- Game lines: Pinnacle and Circa are the reference. Use Pinnacle alone only if its price is fresh. A Pinnacle line that hasn't updated after news is not "sharp," it's stale.
- Props: no single book is sharp. Blend several, weighting FanDuel, Caesars and Pinnacle more and DraftKings less (DraftKings ranked weakest on prop accuracy in the 12,600-prop study).
- When books disagree a lot with each other, the true price is uncertain. Shrink the edge or skip.

### PrizePicks Demons and Goblins

- A **Demon** is a harder line (higher) that pays more. A **Goblin** is an easier line that pays less. Payouts vary by entry, so read the payout on your entry screen.
- Quick check from Stokastic: if a Demon keeps only 76% of the standard pick's win chance (e.g., 55% falls to 42%), it needs at least a 1.31x payout boost to be worth it. A Goblin that raises the win chance by 29% can give up at most about 22.5% of payout.
- Price them with the sportsbooks' **alternate lines** when they exist, not by stretching the main line.

### Sample size and regression to the mean

- Small samples lie. Baseball research (FanGraphs) finds a hitter's strikeout rate needs about 60 plate appearances to mean much, and home-run rate about 170. Shooting percentages and touchdowns need far more than a few games.
- Stable stats: minutes, shot attempts, targets, routes, ice time, usage. Noisy stats: shooting percentage, touchdowns, goals, fumbles, last-5 hit rates.
- Build opinions from stable inputs (playing time × rate) and let noisy results move you only a little. Peabody treats things like fumble recoveries as pure luck.
- Last-10 hit rates on a line are context, not evidence. "8 of 10" can happen easily by chance for a true 60% player.

### Timing and news

- **NBA injury reports (rule updated December 2025):** teams must resubmit on game days, between 8 and 10 a.m. for games at 5 p.m. or earlier, and between 11 a.m. and 1 p.m. for later games (not on the second night of a back-to-back). The 5 p.m. day-before report is also published. Lineups are confirmed about 30 minutes before tip.
- A starter being ruled out can move a backup's true chance on a prop by 5 to 10 percentage points.
- After big news, lines often overshoot and settle partway back. One pro bettor's method: estimate each player's worth in points from how the spread moved, and fade moves that look too big.
- You usually can't beat the books to news. The edge is in the props and pick'em lines that update **after** the main markets have already moved.

---

## 11. Game lines (spreads, totals, moneylines)

### What wins on game lines

- Game lines (especially NFL and NBA sides) are the most efficient markets in betting. The NBER study of about 117,000 games found that blind strategies (favorites, home teams, overs, fading momentum) are roughly break-even or worse after the cut.
- So the winning approach is the same as props: **compare prices to the sharpest market, shop every line, and bet early when you have a real reason.** Picking teams without a price edge loses long term.
- Beating the close matters even more here, because closing game lines are very accurate.

### NFL key numbers

- Games end by exactly 3 points about 15% of the time and by 7 points about 9% of the time. Then 10, 6, 14 and 4 matter.
- **The half point around 3 is the most valuable in betting.** Favorites of exactly -3 went 47.6% against the spread since 2003. Buying to -2.5 raised that to 52.4%. Books charge about 25 cents (-110 to -135) for it, so it's often still not worth buying, but **getting +3 instead of +2.5 for free (by shopping) is huge**.
- Never treat every half point as equal. +3 vs +2.5 and +7 vs +6.5 matter; +5 vs +4.5 barely does.
- NFL totals have key numbers too (commonly cited: 41, 43, 44, 37 and 47), but they're much weaker than 3 and 7 on spreads. Check current data before paying for them.

### Teasers (NFL only, done carefully)

- A 6-point teaser moves two spreads by 6 points each. They work only when the 6 points cross both 3 and 7.
- The updated "Wong teaser" rules (Covers): tease favorites of -7.5 to -8.5 down to -1.5 to -2.5, or underdogs of +1.5 to +2.5 up to +7.5 to +8.5. Totals of 49 or less. Road teams did 3 to 4.5% better than home teams.
- Books know this. They price teasers shorter (-120 or worse) and some count ties as losses. At -120, each leg needs to win about 73.9%. Only bet teasers at -120 or better, and only legs that fit the rules.

### Moneylines

- Underdogs are overbet by casual bettors, so big underdogs are the worst value on average.
- Use the power devig method on moneylines. Line shop: moneylines vary more between books than spreads.

### Derivative markets

- First half, quarters, team totals and alternate lines are usually priced off the full-game line with a formula. They get less betting action and update more slowly.
- When the full-game line moves on news and the derivative hasn't moved yet, that's an edge.
- Same rule as props: compare the derivative to what the full-game market implies.

### NBA and NHL game lines

- NBA: star availability drives everything. A late scratch moves a spread several points. Back-to-backs and rest matter. Totals react to pace, referees and injuries.
- NHL: moneylines and totals around 5.5 and 6.5. The confirmed starting goalie is the single biggest factor; backups often start the second night of back-to-backs.

### Line moves: what they mean

- A move against the side most bettors are on usually means sharp money. A move with news is the market being correct.
- Moves from "momentum" (a hot team) partly reverse: about half of NBA spread and total moves from recent form reversed by the final result in the NBER study. Edge is small, usually under the cut alone, so use it only to confirm.

---

## 12. A profitable bettor's daily routine

1. **Morning:** check the injury reports and news. Note who is out, questionable or returning.
2. **Re-price:** for anything affected, figure out who gains minutes, targets or ice time.
3. **Scan prices:** compare PrizePicks and your sportsbooks to the sharp/consensus fair price. Look for stale lines, especially after news.
4. **Filter:** only picks above about 55% (PrizePicks) or +2% EV or better (sportsbooks), with several books agreeing. Pass on high-hold markets.
5. **Size:** quarter-Kelly or 1 to 2 units. Cap the whole day at about 5% of the bankroll.
6. **Before lock:** re-check lineups and goalies. Cancel anything where the news changed.
7. **After:** log the price taken, the closing price and the result. Review CLV weekly, results monthly or quarterly.
8. **Never:** chase losses, bet because a game is on, or follow touts.

---

## Ideas to improve the Bet Finder app

These are suggestions only. Nothing in the app was changed in this research.

1. **Use more than DraftKings as the "true" price.** DraftKings ranked weakest for prop accuracy. Average devigged odds from FanDuel, Caesars, BetMGM and Pinnacle where available (The Odds API offers several books), weighting the sharper ones more.
2. **Switch to the power devig method** for lopsided lines (anything past about -150/+130), or at least for longshot sides. The current `devig()` in `scripts/lib.mjs` uses the simple multiplicative method.
3. **Track closing line value.** The app already records line history. Store the price when a pick first shows, the price at game start, and show "beat the close" % per sport over time. This is the best honest measure of whether the app's picks work.
4. **Highlight stale PrizePicks lines.** The strongest PrizePicks edge is when its line differs from the books by a half point or more. A "line gap" badge would surface these.
5. **Recommend 5 or 6-pick Flex** by default in the slip builder (lowest break-even, 54.2 to 54.3%). Warn on 2-pick entries (57.7% to 61.8% needed).
6. **Use quarter-Kelly sizing** instead of the fixed 0.5 to 2 unit rule. For PrizePicks entries, compute Kelly on the whole entry using the payout table, which will usually suggest less than 1 unit.
7. **Shrink edges toward zero** before showing them (e.g., show half the raw edge, or require 57%+ for a "strong" label). Everyone overestimates their edge.
8. **Treat hit rates as context, not a signal.** Keep L5/L10 visible but don't let them raise a pick's rating unless minutes or role changed.
9. **Flag same-game correlation** in the slip builder: good pairs (QB + that QB's WR overs) and bad pairs (two teammates' overs competing for the same stat).
10. **Add a bet log** with price taken, closing price and result, so Trey can see real ROI and CLV over time.
11. **Mark news-driven line moves** separately from momentum moves, using the existing injury feed.

Player props ideas (added after the props deep dive):

12. **"Teammate out" alerts.** When the injury feed shows a starter out, flag their teammates' props and show which ones haven't moved yet. This is the biggest prop edge there is.
13. **Use skewed distributions for yardage stats.** The current `overProbAtLine()` uses a normal (bell curve) shape. Receiving and rushing yards are skewed right, so a log-normal or similar shape would give fairer odds when the app shifts a line.
14. **Prop vs game total check.** Flag player props whose game total or spread moved a lot since the prop was posted, and the prop didn't.
15. **Small "Under" lean on low-line yardage props** (e.g., RB receiving yards, lines under 20) by requiring less edge for unders there, or at least showing a badge.
16. **Blowout warning** for starters' overs when the spread is 10 points or more.
17. **NHL goalie check:** hide or grey out saves props until the starting goalie is confirmed.
18. **"Line age" stamp** on each PrizePicks pick: how long since the book line moved vs PrizePicks. Old PrizePicks lines next to fresh book moves are the best spots.
19. **Same-game pair warnings** in the slip builder for negatively linked picks (two teammates' overs on the same stat).

Ranking improvements from the third research pass (December 9, 2026). Already in the app as of this date: multi-book prop consensus, CLV tracking, stale PrizePicks line detection, goalie checks, blowout tag, teammates-out list, quarter-Kelly on +EV bets, same-line-only comparisons for +EV.

20. **Power devig for lopsided markets.** `devig()` in `scripts/lib.mjs` is multiplicative everywhere, including moneylines in `scripts/ev.mjs`. Switch to the power method when either side is longer than +150 (or for all moneylines). This removes fake +EV on longshot underdogs.
21. **Poisson for low-count props.** `overProbAtLine()` uses a bell curve for every stat. For lines of 4.5 or less on count stats (threes, blocks, steals, NHL shots/points/goals, TDs), fit a Poisson to the fair chance at the book line and read off the other line. Use a skewed shape for yardage.
22. **Count pushes on whole-number lines** instead of splitting them into over/under.
23. **Weight prop books by sharpness** in `consensus()`: e.g., Pinnacle 2, FanDuel 1.5, Caesars 1.5, others 1, DraftKings 0.75, instead of equal weights.
24. **Confidence-adjusted ranking.** Rank by edge × confidence, where confidence rises with the number of books and falls with how much they disagree. Only call a pick "strong" when at least 2 books besides DraftKings agree it clears break-even.
25. **Hold filter.** Skip or flag markets where the book's hold is above about 8% (props) or 6% (game lines); the fair price is unreliable there.
26. **Fresh-sharp check for +EV.** Only use Pinnacle as the fair price if its last update is close in time to the book being compared; otherwise use the consensus. Stale sharp lines create fake +EV.
27. **Key-number flags on NFL spreads.** Highlight when a book offers +3 or +7 (or -2.5 / -6.5) while the consensus is on the other side of the key number. Show this as the biggest line-shopping win.
28. **Wong teaser finder (NFL).** List legs that fit the rules (road, total 49 or less, crossing 3 and 7) and show the best teaser price; warn if worse than -120.
29. **Derivative lag.** When a full-game spread or total moves on news, flag first-half and team totals that haven't moved yet.
30. **News windows.** Schedule extra refreshes around the NBA game-day injury report windows (8 to 10 a.m. and 11 a.m. to 1 p.m. local) and 30 minutes before tip, when props lag the most.
31. **Hot/cold streak section:** label it "context, not an edge" and show the fair chance next to each streak so it isn't read as a pick.
32. **Self-tuning with CLV.** After about 100 tracked picks in a category (sport × stat × source), hide categories whose average CLV is negative.

---

## Sources

- Gadoon "Spanky" Kyrollos interview, Covers: https://www.covers.com/industry/whats-the-difference-between-you-and-a-sharp-step-inside-the-mind-of-a-professional-bettor
- Rufus Peabody Q&A, RotoWire: https://www.rotowire.com/football/article.php?id=40172
- Karl Whelan (economist), "The Truth about Closing Line Value": https://www.karlwhelan.com/?p=2595
- NBER working paper on betting-market overreaction (about 117,000 games, NBA/NFL/MLB/NHL): https://conference.nber.org/conf_papers/f92072/f92072.pdf
- Kelly sizing and overestimating edge: https://bleacherreport.com/articles/259707-the-dangers-of-over-betting-and-over-estimating-your-edge-5-of-7
- Ed Thorp, "The Kelly Criterion in Blackjack, Sports Betting and the Stock Market": https://www.Gwern.net/doc/statistics/decision/2006-thorp.pdf
- Sportsbook prop accuracy study (12,624 NFL props): https://shaanchanchani.github.io/articles/sportsbook-props
- NFL player prop market ecosystem, Establish The Run: https://establishtherun.com/understanding-the-current-ecosystem-of-nfl-player-props/
- PrizePicks official payouts: https://www.prizepicks.com/resources/prizepicks-payouts
- Why prop betting is profitable, Establish The Run: https://establishtherun.com/miller-why-prop-betting-is-profitable/
- PFF NFL player prop performance review (2020 to 2022): https://pff.com/news/nfl-betting-2022-midseason-player-prop-performance-review
- PFF NFL Player Props 101: https://pff.com/news/bet-nfl-player-props-fantasy-football-2021
- Action Network, season-long NFL prop over/under results (Sean Koerner): https://www.actionnetwork.com/nfl/nfl-betting-player-props-over-unders-season-long-percentages
- NBA projections from minutes, OddsShopper (method only): https://www.oddsshopper.com/articles/betting-101/how-to-make-your-own-nba-projections
- NHL prop tips, Covers: https://www.covers.com/nhl/prop-betting-tips
- NHL prop metrics (time on ice, xGF/60, goalies), FantasySP: https://fantasysp.com/news/nhl/2950360/sports-betting-101-key-metrics--strategies-for-nhl-player-props
- Favorite-longshot bias in moneylines vs spreads (about 36,600 games): https://conference.nber.org/conf_papers/f144718.pdf
- NFL half points and key numbers, Action Network: https://www.actionnetwork.com/nfl/nfl-betting-half-point-spreads
- Wong teaser strategy, Covers: https://www.covers.com/nfl/teaser-strategy
- Demons and Goblins math, Stokastic: https://www.stokastic.com/articles/dfs-strategy/what-are-demons-and-goblins-at-prizepicks
- PrizePicks value workflow, Stokastic: https://www.stokastic.com/articles/dfs-strategy/how-to-find-value-on-prizepicks
- Parametric vs simulation prop models, OpticOdds: https://opticodds.com/blog/probability-paths-in-player-prop-modeling
- Sample size, FanGraphs: https://library.fangraphs.com/principles/sample-size
- NBA injury reporting rule change (December 2025): https://www.clickondetroit.com/sports/2025/12/19/nba-tweaks-its-injury-reporting-rules-still-wants-changes-to-prop-betting/
- Valuing injury news from line moves: https://fiddlespicks.substack.com/p/navigating-nba-injury-news-with-an
- Break-even per pick computed from the official payouts assuming independent picks.
