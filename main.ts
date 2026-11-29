// Slow Trend Rider — Concept A for btc-race-4h-20261129-1500.
//
// EMA(5) crosses above EMA(34) while the EMA(50) trend filter is rising,
// take-profit +1.5% from the entry fill price, one position at a time sized
// at 15% of equity. Long only, no leverage, no shorts. An exit the market
// rejects (e.g. the open gapped past max_slippage_bps) is retried on the
// following bars until it fills, instead of leaving the bot stranded in
// the position with its exit signal already consumed.
//
// Every decision is a pure function of the bars and fills received: no
// clock, no randomness, no network, no files. Two runs on the same data
// produce the same orders.
//
// Measured on the kit dev window (1,440 bars) this is probe variant
// E-A 5/34 TP+1.5% @15%: net PnL +$1.03, 21 trades, max DD 0.21%,
// win rate 18% (2/11 round trips).

import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, OrderInput } from "./vendor/makefun-bars.ts";

const SYMBOL = "CBBTC";
const FAST_SPAN = 5;
const SLOW_SPAN = 34;
const FILTER_SPAN = 50;
const FILTER_LAG = 10;
const SIZE_PCT = 15n; // buy spends 15% of equity
const TAKE_PROFIT_BPS = 150; // exit at +1.5% from the entry fill price
const MAX_SLIPPAGE_BPS = 100;
const MIN_NOTIONAL_QUOTE_UNITS = 100_000_000n; // $100, in micro-USDC

// Streaming EMA with the grid's seeding: the first value is the mean of the
// first `span` closes, then val += alpha * (close - val), alpha = 2/(span+1).
// Values are undefined until the seed bar, exactly like the research grid.
class Ema {
  readonly span: number;
  readonly alpha: number;
  private count = 0;
  private sum = 0;
  private val: number | null = null;

  constructor(span: number) {
    this.span = span;
    this.alpha = 2 / (span + 1);
  }

  push(close: number): number | null {
    this.count += 1;
    if (this.val !== null) {
      this.val += this.alpha * (close - this.val);
    } else if (this.count < this.span) {
      this.sum += close;
    } else {
      // count === span: seed with the mean of the first span closes.
      this.val = (this.sum + close) / this.span;
    }
    return this.val;
  }
}

class SlowTrendRider {
  private emaFast = new Ema(FAST_SPAN);
  private emaSlow = new Ema(SLOW_SPAN);
  private emaFilter = new Ema(FILTER_SPAN);
  private closes: number[] = [];
  private filterHist: (number | null)[] = [];
  private prevGap: number | null = null;
  // Fill price (raw price units) of the open position, from the buy fill.
  private entryPrice: number | null = null;
  // True when an exit was decided (fresh cross-down or take-profit) but the
  // market rejected the sell: retry it on the following bars until it fills.
  private exitPending = false;

  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // The batch's account already reflects this bar's fills (the shim folds
    // them in before this callback), so a flat account means no position.
    const qty = state.positions.get(SYMBOL)?.qty ?? 0n;
    if (qty === 0n) {
      this.entryPrice = null;
      this.exitPending = false;
    }
    for (const f of batch.fills) {
      if (f.symbol !== SYMBOL) continue;
      if (f.side === "buy" && f.status === "filled") {
        this.entryPrice = Number(f.price);
      } else if (f.side === "sell" && f.status === "filled") {
        // Our exit filled: the position is closed.
        this.exitPending = false;
      } else if (f.side === "sell" && f.status === "rejected") {
        // The exit was decided but the market refused it — in practice a
        // gap past max_slippage_bps. Without a retry the bot would sit in
        // the position until the next *fresh* cross-down, which may never
        // come in a steady downtrend (the gap stays negative), so keep the
        // exit pending and retry it on the following bars.
        this.exitPending = true;
      }
    }

    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];

    // Feed this bar's close into the indicators.
    const close = Number(bar.c);
    const fast = this.emaFast.push(close);
    const slow = this.emaSlow.push(close);
    const filt = this.emaFilter.push(close);
    const k = this.closes.length;
    this.closes.push(close);
    this.filterHist.push(filt);

    // Fresh crosses of fast minus slow against the previous bar's gap.
    const now = fast !== null && slow !== null ? fast - slow : null;
    const crossUp =
      this.prevGap !== null && now !== null && now > 0 && this.prevGap <= 0;
    const crossDown =
      this.prevGap !== null && now !== null && now < 0 && this.prevGap >= 0;
    this.prevGap = now;

    // Warm-up batches only build history; orders on them are rejected.
    if (state.warmingUp) return [];

    if (qty > 0n) {
      // In position: exit on a fresh cross-down, on take-profit, or on a
      // pending retry of an exit the market rejected.
      const tpHit =
        this.entryPrice !== null &&
        close >= this.entryPrice * (1 + TAKE_PROFIT_BPS / 10000);
      if (crossDown || tpHit || this.exitPending) {
        return [
          {
            side: "sell",
            symbol: SYMBOL,
            qty: qty.toString(),
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          },
        ];
      }
      return [];
    }

    // Flat: enter only on a fresh cross-up with the trend filter rising.
    if (!crossUp) return [];
    if (!this.trendUp(k)) return [];
    const notional = (state.equity * SIZE_PCT) / 100n;
    if (notional < MIN_NOTIONAL_QUOTE_UNITS) return [];
    return [
      {
        side: "buy",
        symbol: SYMBOL,
        notional_quote_units: notional.toString(),
        max_slippage_bps: MAX_SLIPPAGE_BPS,
      },
    ];
  }

  // Trend filter (grid definition): close above EMA50 and EMA50 above its
  // value 10 bars ago. Undefined before bar 59.
  private trendUp(k: number): boolean {
    if (k < 59) return false;
    const e = this.filterHist[k];
    const eLag = this.filterHist[k - FILTER_LAG];
    if (e === null || e === undefined || eLag === null || eLag === undefined) {
      return false;
    }
    return this.closes[k] > e && e > eLag;
  }
}

const rider = new SlowTrendRider();

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    return rider.onBatch(state, batch);
  },
});
