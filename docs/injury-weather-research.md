# Injuries, weather and what the graded record says

Research behind the app's starting values for injury and weather, plus what the app's own graded picks showed
(Dec 18, 2026). The daily learning step starts from these values and moves them as results come in.

## What the app's own record showed (4,432 graded player picks, 811 game picks, Dec 9–18)

- **The market price is honest overall.** Picks the app called 57.3% won 56.4%.
- **Thin edges lose.** Picks the market put at 54.2–54.8% (just over the PrizePicks break-even) won only 49.2% (616 picks).
  Picks at 54.8% or higher won 57.5%. The higher the price, the better the pick did.
- **Day-by-day replay test** (learn only from earlier days, score the next day, 9 days, 4,101 picks):
  after calibration, picks the app keeps won 57.8%, picks it sets aside won 51.5%. That held on most days.
- **The "reason" signals don't beat the market yet.** Hot form, matchup history, teammate out, line moves and the rest
  didn't make the chances more accurate on unseen days. Teammate-out picks won 54.7% vs 57.3% expected, so the books already
  price that news. The app keeps tracking them and turns them on by itself if that changes.
- **Overs did worse than unders** (55.0% vs 57.4%), mostly NBA overs (53.3%). Not big enough on its own yet; the learning step watches it.
- **Game picks:** winners labeled "Strong favorite" went 87%; totals and spreads are near coin flips, as expected for sharp lines.
  Samples per label are still small (for example "Lean" totals 9-15).

## Injuries

| Finding | Number | Source |
|---|---|---|
| NBA players listed **Questionable** play about half the time | 48% (915 of 1,898, 2026); 56% for key players (1,423 of 2,559, two seasons) | isheplayingtonight.com, mysports.ai |
| Listed late (under 12 hours before tip) plays less | 47% vs 60% when listed early | mysports.ai |
| Probable plays 86%, Doubtful plays 4% | 2,696 designations | isheplayingtonight.com |
| Books "split the difference" on questionable stars | a 4-point player at 50/50 has about 2 points priced in | Action Network |
| Game lines react to injury news in seconds | top-5 NBA star worth 4–6 points, NFL starting QB 7+ | Action Network |
| Props react later than sides and totals | minutes to days | docs/betting-principles.md |

**What the app does**
- Out, Doubtful, Suspended and Injured Reserve players are never picked (unchanged).
- **Questionable / day-to-day / game-time decision, More picks: −1 point** to start. A sit usually voids the pick, but a limited
  game sinks a More. Less picks get no change.
- Teammate out: tracked as a signal, starts at 0 because the record shows the market already prices it.
- Game picks: injuries for both teams are listed under each pick ("already in the line"), not added as a boost.

## Weather (outdoor football)

| Finding | Number | Source |
|---|---|---|
| Wind 10–15 mph | scoring −5%, passing yards −3%, unders 56% vs the closing total | Covers (2,720 games, 2010–2025) |
| Wind 25+ mph | scoring −15%, passing yards −19%, field goals −14%, unders 59% | Covers |
| Calm games | unders 48% | Covers |
| Rain | about 3 fewer points, passing yards −8%, unders 58%; books cut totals only about 1 point | Covers (2,881 games) |
| Snow | scoring about the same, passing −11%, rushing +40 yards, unders 50%; people overreact | Covers |

Unders beating the **closing** total in wind and rain means the market under-adjusts, and props move later than totals.

**What the app does** (only when the forecast flags wind or rain for an outdoor game)
- Passing, receiving and kicking props: **More picks −1.5 points, Less picks +1 point** to start.
- Game totals keep their existing +1.5 point lean to the under in bad weather.

## How the starting values change

Each day the app re-fits from all graded picks. A research value is the starting point: a signal with fewer than 40 graded
picks of its own keeps it; with more, the graded results move it, shrunk toward the research value (ridge penalty), and capped
at ±3 points each and ±5 points in total. Signal weights only switch on if they beat calibration alone in the replay test.

## Sources

- Covers, wind: https://www.covers.com/nfl/how-wind-impacts-nfl-games
- Covers, rain and snow: https://www.covers.com/nfl/how-rain-snow-precipitation-impacts-nfl-games
- Action Network, injuries and line movement: https://www.actionnetwork.com/education/how-injuries-affect-betting-lines-a-guide-to-market-movement
- Questionable play rates: https://isheplayingtonight.com/nba-injuries/questionable-play-rate
- Questionable play rates, key players: https://mysports.ai/en/research/nba-questionable-players/
