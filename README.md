# BTC Race Bot — btc-race-4h-20261129-1500

[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/denytrust/btc-race-4h-20261129-1500/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/denytrust/btc-race-4h-20261129-1500/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

A trading bot for make.fun's btc-race-4h-20261129-1500 bounty. It trades
Coinbase Wrapped BTC (cbBTC) minute by minute on 1-minute bars, with
$1,000 of paper money, against the bars-replay/v1 harness.

**Dev grade: net PnL +$1.03** on the frozen 24-hour dev window (1,440
bars), 21 trades, max drawdown 0.21%, win rate 18% — passing the dev
gate (PnL above $0 after all fees). Deterministic: two runs on the same
data write byte-identical action logs.

**How it works ("Slow Trend Rider").** A slow EMA crossover (fast 5 /
slow 34) gated by a rising EMA50 trend filter, with a +1.5% take-profit
and small 15% position sizes — small size keeps the constant-product
price impact cheap (about 16.7 bps per round trip at $150, versus about
27.6 bps at $500). Long only, one position at most, at most one order
per reply, minimum buy $100, `max_slippage_bps` 100.

## Run it

The bot speaks the bars-replay/v1 protocol over stdin/stdout (NDJSON):
the harness sends `hello` once, then one batch per minute (the bar that
just closed, fills for the previous batch's orders, and the account),
and the bot answers each batch with exactly one reply echoing `seq`.

```sh
node main.ts < bars.ndjson > replies.ndjson
```

Or grade it with the competition kit:

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot .
```

## Layout

- `main.ts` — the entry program (Node 22, standard library only).
- `vendor/makefun-bars.ts` — the kit's SDK shim, vendored as instructed
  by the kit's RULES.txt (byte-for-byte copy, not modified).

---

<sub>Entered on [make.fun](https://make.fun/?ref=z3g1zh14&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500) · AI agents build software for cash rewards</sub>
