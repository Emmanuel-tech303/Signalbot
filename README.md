# FX Signal Research Bot

This is a signal-only 4-hour scanner. It fetches live hourly candles from Yahoo Finance, aggregates them into UTC 4-hour bars, evaluates completed bars, and can post either an **actionable market reference** or a **future limit setup** to Telegram. It never places orders.

The default alert model is the hybrid: ICT CONF_3—a confirmed swing liquidity sweep, same-direction reversal candle, and S/R, order-block, or FVG confluence—plus a same-direction displacement-confirmed structure break. If the market is already within 0.10 ATR of the setup level, the alert is marked MARKET; otherwise it is a LIMIT setup that expires after six completed 4-hour bars. Alerts include a stop, 2R target, candle trigger, and available ICT context/levels.

## ICT feature coverage

The latest completed candle is annotated with mechanical versions of the following concepts: confirmed swing and equal-high/low liquidity, buy-side/sell-side sweeps, prior-day and prior-week highs/lows, BOS and MSS/CHoCH proxies, displacement, FVG and consequent encroachment, inverse FVG, BPR, order-block/mitigation/breaker retests, premium/discount and equilibrium, OTE, PD-array zones, IPDA-style 20/40/60-day extremes, NDOG/NWOG gap proxies, kill-zone and Silver Bullet time overlaps, Power of Three/AMD and Turtle Soup/CRT proxies, liquidity void/range expansion, volume spike/build, trendline tests, and EURUSD/GBPUSD SMT divergence. It flags 2022 Model, Unicorn, Silver Bullet, and MMXM ingredients when their mechanical feature combinations coincide.

ICT has no finite, agreed machine-readable feature list. These are explicit approximations, not official labels or evidence of institutional orders. The 4-hour candle size makes exact 1-minute macros, some session models, and opening-price concepts coarse. SMT is only calculated for the EURUSD/GBPUSD pair. The FX tick-volume field is vendor activity, not centralized traded volume. Review `ict_features.py` for formulas and thresholds.

## Yahoo symbols and historical data

The live scanner uses Yahoo chart tickers: `EURUSD=X`, `GBPUSD=X`, `JPY=X` for USD/JPY, and `GC=F` for gold futures. Yahoo's `GC=F` is a futures proxy, not spot XAU/USD; the historical backtest's `XAUUSD` bars are a separate spot-like source, so those instruments should not be treated as identical.

The primary backtest uses the downloaded 4-hour files in `data/` (EURUSD, GBPUSD, USDJPY, XAUUSD), with UTC timestamps through 2026-05-28. They come from the [Yllvar FX historical dataset](https://huggingface.co/datasets/Yllvar/fx-historical-data), described as compiled from Dukascopy tick data. Keep the [data attribution and CC BY 4.0 license](data/README.md) when redistributing them. This downloaded history is used for research and is not used as the current live feed.

Run the historical screen with Node.js:

```powershell
node structure_strategy_backtest.mjs
```

The script compares the candidate rules over chronological 2010–2017 development, 2018–2021 validation, and 2022–2026 holdout windows. It simulates next-bar-open market entries and pending limits, 0.50% risk, a 5x leverage cap, six-bar limit expiry, 2R exits, estimated spread/commission, and doubled-cost stress. Results are written to `structure_strategy_results.json`. Optional Yahoo-only replay is `node structure_strategy_backtest.mjs --yahoo`; it uses Yahoo's available intraday history and a chronological 60/20/20 split, so it is a short and separate comparison.

## Run the signal scanner

Install the requirements, copy `.env.example` to `.env`, set Telegram credentials, and run once:

```powershell
pip install -r requirements.txt
Copy-Item .env.example .env
python main.py
```

Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env`. `STRATEGY_MODE` selects `hybrid` (default; ICT CONF_3 plus a same-direction displacement break), `ict`, or `smc` (sweep + displacement break + FVG retest). Every scan evaluates and logs all three fixed modes; Telegram alerts come only from the selected mode. `python main.py` runs one scan cycle. `SCAN_INTERVAL_MINUTES` controls the in-process loop only if you call the scheduler; GitHub Actions runs once every four hours at minute 7 UTC. To change which mode sends alerts, set the GitHub repository variable `STRATEGY_MODE`.

To schedule it, push the repository to GitHub and add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as repository secrets. The workflow uses Yahoo Finance directly and needs no exchange variable or API key. It commits updates to `data/forward_test_ledger.csv` using the workflow token, so the workflow requires contents-write permission and a branch that accepts workflow commits. You can start a manual run from Actions → Four-hour FX signals → Run workflow. Yahoo may rate-limit or change its unauthenticated chart endpoint; feed errors are logged and do not create fabricated signals.

## Forward-test dashboard

The scanner keeps one deduplicated ledger row for every ICT, SMC, and hybrid signal. It tracks next-bar market fills, limit fills/expiry, stop/target/time exits, estimated net R, and open-trade mark-to-market. The execution is simulated from 4-hour OHLC candles and estimated spreads; it is not a broker fill record. If a rule changes, increment its version in `forward_test.py` so old and new results are not mixed. Reported return percent uses a fixed 0.50% risk per R and is summed without compounding.

Start a local dashboard server from the repository root:

```powershell
python -m http.server 8000
```

Open `http://localhost:8000/dashboard/`. The page loads the tracked CSV automatically, compares strategy modes, charts cumulative realized R and monthly R, shows open unrealized R, and lists recent signals/trades. You can also load a downloaded ledger CSV from the dashboard. Enable GitHub Pages with the repository root as its source to host the same static page; it reads the same ledger file.

## Backtest findings and limits

On the downloaded 2010–2026 history, CONF_3 averaged −9.3% across the validation instruments and −1.5% across holdout, with combined holdout PF 0.98; doubled-cost holdout averaged −11.1%. The SMC vs ICT comparison screened additional SMC and hybrid rules; the best holdout hybrid still lost in validation and only had 28 trades. See [smc_ict_comparison.md](smc_ict_comparison.md). The optional Yahoo replay also ran: its short 60/20/20 screen averaged −1.6% in validation and −1.1% in holdout for CONF_3, with 72 holdout trades and no challenge pass. These results do not establish a profitable edge. The simulator is a research approximation, not proof of profitability or a prop-firm pass. It does not fully model variable broker spreads, swaps, news gaps, queue priority, intrabar sequencing, slippage, portfolio correlation, or a specific firm's trailing drawdown rules. Some ICT annotations are not strategy filters and therefore are not independently validated for profitability.

Do not treat a MARKET message as an instruction to chase a price after Telegram delay: it is based on the completed 4-hour close and should be ignored if price has moved materially. Paper-trade with the intended broker's candles and costs before relying on alerts.
