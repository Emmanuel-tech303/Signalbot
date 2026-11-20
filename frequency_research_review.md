# Signal-frequency research and reference-repository review

## Decision

The minimum activity target is five distinct setups per week across the portfolio. The expanded historical screens did not find a candidate that also had positive net expectancy in both validation and holdout. The live Telegram strategy remains unchanged; promoting a rule that meets only the frequency target would misrepresent its evidence.

## What the `Signal` repository does

The public [`Emmanuel-tech303/Signal`](https://github.com/Emmanuel-tech303/Signal) repository uses a staged pipeline: candle/indicator preparation, market events and structure, directional confluence scoring, pattern ranking, then trade construction and rejection checks. Its confluence features include trend, premium/discount, liquidity, FVG, order blocks, and displacement. Trade construction applies explicit gates for pattern confirmation, directional conflicts, a usable entry and stop, a minimum 1.5 reward/risk, and a minimum score. See [`confluence.py`](https://github.com/Emmanuel-tech303/Signal/blob/main/confluence.py), [`trade_engine2.py`](https://github.com/Emmanuel-tech303/Signal/blob/main/trade_engine2.py), and [`pattern_engine.py`](https://github.com/Emmanuel-tech303/Signal/blob/main/pattern_engine.py).

The repository's signal log contains 1,629 records from 2026-09-04 through 2026-11-20: 253 marked `ACTIONABLE` and 1,376 `REJECTED`. That is roughly 23 actionable records per week across nine markets, but the log records no fill, stop, target, or realized result. It demonstrates signal throughput, not signal quality. See [`signals_log.csv`](https://github.com/Emmanuel-tech303/Signal/blob/main/signals_log.csv).

Its [`backtest.py`](https://github.com/Emmanuel-tech303/Signal/blob/main/backtest.py) runs the live analysis pipeline over a rolling one-year Yahoo H4 sample, uses a 70 score gate, one open trade per pair, and 1% risk per trade. This is useful as a pipeline replay, but it is not a clean walk-forward validation: it has no frozen out-of-sample period or multi-year regime comparison. It also skips stop/target checks on the candle where a limit order fills, leaves end-of-sample open trades unresolved, and doesn't simulate a synchronized portfolio across correlated pairs. Those details can make the reported trade sample look better or less complete than realized execution.

The transferable idea is its **score candidates, then apply non-negotiable execution/risk gates**. The numeric weights in that repository are hand-set, so they should be treated as hypotheses and estimated or rejected through out-of-sample results, not copied as proof of an edge.

## Research basis

Empirical FX research has found currency momentum at weekly-to-monthly horizons, but that does not validate a four-hour ICT/SMC implementation. Research on support/resistance levels found predictive power for intraday trend interruptions, which is also narrower than proving that a full signal-and-execution strategy is profitable. Technical-rule results vary by sample and can be overstated by trying many rules, so costs and data-snooping controls matter. Sources: [short-horizon currency momentum study](https://www.sciencedirect.com/science/article/pii/S0261560614000400), [currency momentum strategies](https://www.sciencedirect.com/science/article/pii/S0304405X12001353), [Federal Reserve Bank of New York support/resistance study](https://www.newyorkfed.org/medialibrary/media/research/epr/2000/eprvol6no2.pdf), and [large-scale FX technical-rule study](https://www.sciencedirect.com/science/article/abs/pii/S0022199616300472).

## Backtests on expanded H4 data

The research universe now contains 14 instruments: 12 FX pairs and gold/silver. The Dukascopy-sourced history ends 2026-05-28. Splits are development 2010-2017, validation 2018-2021, and holdout 2022-2026-05-28. Costs use estimated spreads and the existing commission model; spread estimates for added pairs are assumptions, not broker quotes. Each instrument is simulated in its own ledger, so results are not a synchronized multi-market portfolio.

| Candidate | Validation | Holdout | Result against five/week + quality |
|---|---:|---:|---|
| Hybrid CONF3 + trend | 5.34/week; average net -4.09%; PF 0.86 | 5.52/week; average net +1.04%; PF 1.03 | Frequency met; validation failed |
| Sweep + Nison + score ≥40 | 7.13/week; average net -2.67%; PF 0.93 | 7.38/week; average net -0.87%; PF 0.98 | Frequency met; both periods failed |
| Sweep + Nison + score ≥50 | 4.45/week; average net -2.92%; PF 0.88 | 4.54/week; average net -0.15%; PF 0.99 | Frequency and quality failed |
| Volume-build sweep + Nison | 5.58/week; average net +0.60%; PF 1.02 | 5.86/week; average net -3.28%; PF 0.90 | Frequency met; holdout failed |
| Cross-sectional momentum, 30-bar lookback | 6.04/week; mean -0.057R; PF 0.91 | 5.98/week; mean -0.083R; PF 0.88 | Frequency met; both periods failed |
| Cross-sectional momentum, 120-bar lookback | 5.90/week; mean -0.131R; PF 0.81 | 5.86/week; mean +0.027R; PF 1.04 | Frequency met; validation failed |

The `SCORE_SWEEP_NISON_*` variants are research-only implementations inspired by the external repo's scoring architecture. Their weights are manually specified and not calibrated. A higher score threshold made signals rarer, but did not produce a repeatable edge.

## Reproducible artifacts

- [`structure_strategy_backtest.mjs`](structure_strategy_backtest.mjs) now supports `--wide-universe` and score-gated ICT-style candidates.
- [`quant_frequency_screen.mjs`](quant_frequency_screen.mjs) screens breakout, sweep, and pullback baselines.
- [`cross_sectional_momentum_screen.mjs`](cross_sectional_momentum_screen.mjs) screens cross-sectional FX momentum.
- Results: [`structure_strategy_results_wide.json`](structure_strategy_results_wide.json), [`quant_frequency_screen_results.json`](quant_frequency_screen_results.json), and [`cross_sectional_momentum_results.json`](cross_sectional_momentum_results.json).
- Additional historical CSV files and license attribution are in [`data/research_universe/`](data/research_universe/) and [`data/README.md`](data/README.md).

No signal rule in these screens clears both the weekly frequency target and the validation/holdout quality gate. The next legitimate route is to gather forward outcomes for separately labeled score candidates and revise only from those measurements; the current evidence does not justify promoting one as a dependable edge.
