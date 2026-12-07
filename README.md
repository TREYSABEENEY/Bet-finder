# Bet Finder

Free phone web app that ranks PrizePicks and DraftKings player props by their true chance of hitting.

**Open it:** https://treysabeeney.github.io/Bet-finder/ (Share → Add to Home Screen to install it like an app)

- `scripts/` is the data job (runs every 10 minutes from `.github/workflows/update.yml`)
- `site/` is the app

Data: DraftKings odds and props via ESPN, PrizePicks lines via The Odds API (secret `ODDS_API_KEY`), DraftKings public betting splits, ESPN injuries and game logs.
