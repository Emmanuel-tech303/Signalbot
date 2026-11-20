# Structure, candlestick, sweep, and confluence screen

## Decision

**CONF_3 is wired into the scanner as an experimental signal candidate, not as a validated profitable strategy.** With next-bar market entries near the setup and future limits otherwise, it averaged **−9.3%** across the four validation runs and **−1.5%** over the four holdout runs; combined holdout PF was **0.98**, and doubled-cost holdout averaged **−11.1%**. It is not a robust prop-firm edge.

Individual components sometimes looked good on one slice or one pair, but changed sign on the other slice, generated too few trades, or failed after costs were stressed. Adding more filters reduced the trade count sharply and did not improve the combined results. No composite passed the validation challenge on more than one of four instruments.

## Mechanical definitions used

These definitions make chart concepts reproducible. They are reasonable operational choices, not universal definitions.

- **Support/resistance:** three-left/three-right pivots; a pivot is usable only after the third right-side candle closes. A touch is within 0.15 ATR. Levels expire after 100 bars or when price moves more than 3 ATR away.
- **Liquidity sweep:** price trades at least 0.05 ATR beyond a confirmed pivot and the same candle closes back across it. Sweeping a prior low is bullish; sweeping a prior high is bearish.
- **Fair value gap:** three-candle gap: bullish when the third candle's low is above the first candle's high, bearish for the reverse. The gap becomes known at the third close, is used only on a later retest, and is removed after full traversal or 100 bars.
- **Order block:** the last opposite-color candle before a same-direction candle with body at least 1.5 ATR that closes beyond the previous ten-bar extreme. It is known only after the displacement candle closes; the first retest is tested, and a close through the far edge invalidates it.
- **Steve Nison-style candle patterns:** bullish/bearish engulfing, hammer/shooting star, morning/evening star, dragonfly/gravestone doji. A neutral standard doji is not directional. Each pattern is identified using only completed candles.
- **Trendline:** connect the last two confirmed rising swing lows or falling swing highs; a touch must be within 0.15 ATR and close back to the trend side. A 20/100 EMA direction filter must agree.
- **Volume:** tick-volume spike is current volume >1.2× the prior 20-bar mean. Volume build is the current three-bar mean >1.2× that prior mean. FX tick volume is venue-specific activity, not centralized traded volume.

## Entry and risk simulation

Each strategy creates a candidate after the signal candle closes. When the selected level is within 0.10 ATR of the close, the simulator enters at the next bar open as a market signal; otherwise it posts a buy/sell limit on the correct side of the close, fills only if a later candle trades through it, and expires after six 4-hour bars. A better opening price is allowed for a limit order. The stop is 0.20 ATR beyond the signal candle/zone edge, capped at 4 ATR; target is 2R, maximum holding time is 30 bars. If both stop and target are touched in one bar, the stop is assumed first. Risk is 0.50% of equity at the stop, capped at 5× leverage.

Costs are the same assumptions used by the first strategy screen: 1.2 pip EUR/USD, 1.8 pip GBP/USD, 1.2 pip USD/JPY, $0.30 XAU/USD spread, plus 0.0035% commission per side. The stress run doubles spread and commission. No swap/financing is included. Challenge illustration assumes $100,000 start, 10% target, 5% daily loss, and 10% static total loss.

## Results

Development is 2010–2017, validation is 2018–2021, and holdout is 2022–2026-05-28. Net returns are the equal-weight average of four separate $100,000 instrument simulations, **not a synchronized portfolio drawdown calculation**. Combined PF is gross winners divided by gross losers across the four individual run ledgers. Counts are summed trade counts.

| Candidate | Validation avg net | Holdout avg net | Holdout combined PF | Trades | Holdout at 2× costs | Holdout challenge passes |
|---|---:|---:|---:|---:|---:|---:|
| S/R + Nison candle | −1.5% | −7.9% | 0.89 | 896 | −17.5% | 0/4 |
| S/R + sweep | −26.3% | −42.8% | 0.76 | 2,734 | −61.0% | 0/4 |
| Order block + Nison candle | −1.1% | +0.4% | 2.02 | 6 | +0.3% | 0/4 |
| FVG + Nison candle | −14.5% | −2.9% | 0.96 | 870 | −15.7% | 1/4 |
| Sweep + Nison candle | +4.7% | −11.8% | 0.87 | 1,076 | −23.3% | 0/4 |
| Trendline + Nison candle | −0.9% | −1.7% | 0.89 | 196 | −4.0% | 0/4 |
| Sweep + candle + volume spike | +4.6% | −1.9% | 0.93 | 351 | −6.0% | 0/4 |
| Sweep + candle + volume build | +4.0% | −2.9% | 0.87 | 271 | −6.1% | 0/4 |
| **Confluence 3: sweep + candle + ≥1 structure** | **−9.3%** | **−1.5%** | **0.98** | **821** | **−11.1%** | **1/4** |
| Confluence 4: sweep + candle + ≥2 structures | −3.3% | +0.3% | 1.01 | 226 | −3.2% | 0/4 |
| All five core features (S/R + FVG + OB + sweep + candle) | −0.1% | −0.1% | 0.00 | 1 | −0.1% | 0/4 |
| Full filter incl. trendline + volume | 0.0% | −0.1% | 0.00 | 1 | −0.1% | 0/4 |

The full-filter rule had effectively no sample. The six order-block trades are also far too few to infer an edge; its apparently high PF is not meaningful at that count. The best active confluence barely cleared costs in the base holdout and failed the doubled-cost and validation checks.

## Beyond indicator stacking: conditional event study

I also examined what happens after a CONF_3 setup without requiring a limit fill: enter at the next bar open and measure directional return after 3, 6, or 12 bars. This is a diagnostic event study, **not** an alternate backtest. It helps ask whether trend, volume, or clock-time changes the payoff. Events are separated by the horizon per instrument/context, and the return subtracts one assumed spread plus round-trip commission.

At the 6-bar horizon, all CONF_3 events averaged **−1.47 bps per event** (4,849 events, 49.4% positive). Trend-aligned events averaged −2.05 bps; countertrend −1.56 bps. Volume-spike and volume-build subsets averaged −0.52 and −0.27 bps respectively. The rough UTC “Europe” bucket was almost flat at −0.15 bps, Asia 0.00 bps, and the rough US bucket −4.05 bps. At 12 bars, the Europe proxy was +0.90 bps while the US proxy was −6.35 bps. The session effect is an interesting research lead, but the buckets are coarse 4-hour UTC approximations, do not adjust for daylight saving, and were summarized over the same inspected history; they are not validated trading rules.

## Research context and limits

There is a plausible microstructure story for support/resistance: FX order data show stop-loss and take-profit orders clustering around published technical levels, which can contribute to reversal or acceleration after a break. That mechanism does not establish that the mechanical rules above are profitable. Candlestick research in FX likewise finds performance can depend on the asset, exit rule, and transaction costs. Order-block/FVG/liquidity-sweep labels have no unique standardized definition, so this report tests the definitions above only.

Sources: [Federal Reserve Bank of New York, Currency Orders and Exchange-Rate Dynamics](https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr125.pdf); [technical analysis of piercing-line and dark-cloud-cover patterns in FX](https://www.tandfonline.com/doi/10.1080/23322039.2020.1768648); [dataset source and license](https://huggingface.co/datasets/Yllvar/fx-historical-data).

This is exploratory multiple testing on a dataset and periods already used for the previous strategy screen; the validation and holdout are no longer untouched. Feed-side prices, candle alignment, spread variability, gaps, financing, news risk, and exact prop-firm rules are not fully modeled. The results cannot justify live evaluation signals. A new untouched forward sample and broker-specific replay would be required.

Re-run with `node structure_strategy_backtest.mjs`. Per-pair results are in [structure_strategy_results.json](structure_strategy_results.json).
