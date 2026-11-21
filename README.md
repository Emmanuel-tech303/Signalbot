# FX Signal Research Bot

This is a signal-only 4-hour scanner. It fetches live hourly candles from Yahoo Finance, aggregates them into UTC 4-hour bars, evaluates completed bars, and can post **market, limit, or stop-entry setups** to Telegram. It never places orders.

The active MJS alert model implements the staged Signal strategy pipeline: market structure and liquidity features, directional confluence scoring, classical chart-pattern ranking, then trade scoring with conflict, entry, stop, and reward/risk gates. The production signal implementation is `signal_strategy.mjs`. It sends only actionable setups with a score of at least 70 and reward/risk of at least 1.5. The MJS rules were ported from the referenced strategy, but exact Python-versus-MJS numerical parity has not been independently established.

## ICT feature coverage

The latest completed candle is annotated with mechanical versions of the following concepts: confirmed swing and equal-high/low liquidity, buy-side/sell-side sweeps, prior-day and prior-week highs/lows, BOS and MSS/CHoCH proxies, displacement, FVG and consequent encroachment, inverse FVG, BPR, order-block/mitigation/breaker retests, premium/discount and equilibrium, OTE, PD-array zones, IPDA-style 20/40/60-day extremes, NDOG/NWOG gap proxies, kill-zone and Silver Bullet time overlaps, Power of Three/AMD and Turtle Soup/CRT proxies, liquidity void/range expansion, volume spike/build, trendline tests, and EURUSD/GBPUSD SMT divergence. It flags 2022 Model, Unicorn, Silver Bullet, and MMXM ingredients when their mechanical feature combinations coincide.

ICT has no finite, agreed machine-readable feature list. These are explicit approximations, not official labels or evidence of institutional orders. The 4-hour candle size makes exact 1-minute macros, some session models, and opening-price concepts coarse. SMT is only calculated for the EURUSD/GBPUSD pair. The FX tick-volume field is vendor activity, not centralized traded volume. Review `ict_features.py` for formulas and thresholds.

## Yahoo symbols and historical data

The live scanner uses Yahoo chart tickers: `EURUSD=X`, `GBPUSD=X`, `JPY=X` for USD/JPY, and `GC=F` for gold futures. Yahoo's `GC=F` is a futures proxy, not spot XAU/USD; the historical backtest's `XAUUSD` bars are a separate spot-like source, so those instruments should not be treated as identical.

The primary backtest uses the downloaded 4-hour files in `data/` (EURUSD, GBPUSD, USDJPY, XAUUSD), with UTC timestamps through 2026-05-28. They come from the [Yllvar FX historical dataset](https://huggingface.co/datasets/Yllvar/fx-historical-data), described as compiled from Dukascopy tick data. Keep the [data attribution and CC BY 4.0 license](data/README.md) when redistributing them. This downloaded history is used for research and is not used as the current live feed.

Run the current MJS strategy backtest with Node.js:

```powershell
node signal_backtest.mjs
```

The script evaluates the ported rules over chronological 2010–2017 development, 2018–2021 validation, and 2022–latest-data holdout windows. It simulates market, limit, and stop orders, 15-bar pending-entry expiry, strategy-defined stops and targets, estimated spread and stop slippage, and assumes the stop is hit first if stop and target both fall inside a candle. Results are written to `signal_backtest_results.json`. This is an OHLC approximation: it excludes variable spreads, commissions, swaps, quote gaps and broker execution behavior. Results are per-market and aggregate R is not portfolio exposure constrained.

## Run the signal scanner

The active scheduled signal generator is the MJS port of the Signal phase1–phase6 decision rules. It fetches Yahoo hourly candles, aggregates completed UTC 4-hour bars, evaluates the last 250 bars, and posts actionable signals to Telegram. It supports market, limit, and stop entry types; it does not place orders.

Use Node.js 20 or newer, copy `.env.example` to `.env`, set Telegram credentials, and run once:

```powershell
Copy-Item .env.example .env
node --env-file=.env signal_generator.mjs
```

The strategy implementation is in `signal_strategy.mjs`; `signal_backtest.mjs` imports the same signal pipeline. The scanner records its own `signal_repo_mjs` forward-test stream in `data/forward_test_ledger.csv`, separate from the earlier Python strategy results.

To schedule it, add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as repository secrets. GitHub Actions runs Monday through Friday every four hours, commits updates to `data/forward_test_ledger.csv`, and uses Yahoo Finance without an exchange key. You can start a manual run from Actions → Four-hour FX signals → Run workflow. Yahoo may rate-limit or change its unauthenticated chart endpoint; feed errors are logged and do not create fabricated signals.

## Forward-test dashboard

The dashboard separates the MJS generator's forward stream from the earlier Python strategy and historical candidates. It tracks next-bar market fills, limit/stop fills and expiry, stop/target/time exits, estimated net R, and open-trade mark-to-market. The execution is simulated from 4-hour OHLC candles and estimated spreads; it is not a broker fill record. Reported return percent uses a fixed 0.50% risk per R and is summed without compounding.

Start a local dashboard server from the repository root:

```powershell
python -m http.server 8000
```

Open `http://localhost:8000/dashboard/`. The page loads the tracked CSV automatically, compares strategy modes, charts cumulative realized R and monthly R, shows open unrealized R, and lists recent signals/trades. You can also load a downloaded ledger CSV from the dashboard. Enable GitHub Pages with the repository root as its source to host the same static page; it reads the same ledger file.

## Historical baseline research and limits

Earlier versions of this bot used a CONF_3 sweep strategy and other SMC/hybrid candidates. On downloaded 2010–2026 candles, those candidates did not show a repeatable edge. Those results are historical research, not performance results for the newly active Signal repo pipeline. Backtests are approximations and do not establish profitability or a prop-firm pass.

Do not treat a MARKET message as an instruction to chase a price after Telegram delay: it is based on the completed 4-hour close and should be ignored if price has moved materially. Paper-trade with the intended broker's candles and costs before relying on alerts.
