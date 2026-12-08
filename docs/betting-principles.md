# Betting principles: what long-term winners actually do

Researched December 8, 2026 for Trey's Bet Finder project. This is the project's permanent reference: any future thread working on picks, sizing or the app should read it first.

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
- Rufus Peabody blends his own model with the market (in NFL, about 45% model / 55% market). Even the best modelers trust the market more than themselves.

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
5. **Correlation:** picks from the same game can be linked (QB passing yards Over + his WR receiving yards Over). Positive correlation helps Power plays, but PrizePicks restricts obvious ones. Don't accidentally stack negatively linked picks (two players competing for the same shots).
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
9. **Flag same-game correlation** in the slip builder: good pairs (QB + his WR overs) and bad pairs (two teammates' overs competing for the same stat).
10. **Add a bet log** with price taken, closing price and result, so Trey can see real ROI and CLV over time.
11. **Mark news-driven line moves** separately from momentum moves, using the existing injury feed.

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
- Break-even per pick computed from the official payouts assuming independent picks.
