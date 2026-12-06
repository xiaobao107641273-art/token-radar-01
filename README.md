# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xiaobao107641273-art/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xiaobao107641273-art/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Token Launch Radar** — a ranked board of 178 protocols that have not launched a token
yet, each with an implied launch valuation and a concrete plan for farming its eventual
airdrop. Built from the competition's sealed snapshot of 758 protocols: 416 already have a
token, 144 pre-token protocols are excluded as derivatives (bridges, liquid staking,
wrapped/staked products, versioned names, CEXs), and the board ranks the rest — all 40
protocols on the official watchlist plus 138 discovered below the $50M TVL floor.

The valuation model uses only the snapshot's own figures:
`implied = round(TVL × multiple × momentum × maturity)`, where the multiple is the median
market-cap/TVL ratio of already-trading peers in the same category, momentum comes from
7-day TVL change, and maturity from how long the protocol has run without a token. Every
protocol gets six farm steps with concrete costs and time. The offline dashboard sorts and
filters the board, opens a detail view per protocol that recomputes its valuation live,
and documents the full methodology.

## Run it

```sh
node main.ts   # reads /input/snapshot.json, writes board.json, dashboard, screenshots and dossier.json to /output
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=mka704mv&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
