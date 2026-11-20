# SMC vs ICT and hybrid screen

## Decision

SMC and ICT overlap heavily, so there is no clean universal boundary between them. For this comparison, SMC means structure-led entries: a confirmed swing break or shift, displacement, and a retest of an FVG or order block. ICT CONF_3 is the existing reversal model: a liquidity sweep, same-direction Nison reversal, and an S/R, OB, or FVG confluence. The hybrid candidates combine these explicit rules.

**The screen does not establish a profitable strategy.** The plain SMC break-and-FVG strategy performed poorly. The best simple combination was ICT CONF_3 plus a same-direction displacement-confirmed structure break. It returned +1.3% average on holdout with PF 1.79 and +1.1% under doubled costs, but had only 28 trades and lost 0.25% in validation. This is a small, regime-sensitive research lead, not a strategy to use for a prop challenge.

## Mechanical rules compared

- **BOS / MSS:** close beyond the latest confirmed three-left/three-right swing high or low. The break candle is displacement-confirmed when its body is at least 1.5 ATR.
- **FVG:** a three-candle wick gap. A setup uses the first valid later retest; the entry is the gap midpoint when it is on the correct side of price.
- **Order block:** the last opposing candle before a displacement candle that closes through a ten-bar extreme; the first later retest is tested.
- **Sweep and shift:** a pivot sweep that closes back across the level, followed within eight bars by a same-direction structure break.
- **Premium/discount:** 50% equilibrium of the prior 50-bar high/low range. Longs are in discount; shorts are in premium. This is a fixed H4 proxy, not a canonical dealing-range choice.
- **Hybrid:** the ICT sweep + reversal + structure confluence, with either a structure break or a displacement-confirmed structure break on that same signal candle.

The backtest retains the existing 4-hour fills and costs: next-bar-open execution for market signals, limits on the correct side of price with six-bar expiry, 2R target, 0.50% risk budget, 5x leverage cap, and doubled-spread/commission stress. The runs use downloaded bars from 2010 through 2026-05-28. Validation is 2018–2021 and holdout is 2022–2026-05-28. The periods have already been inspected during earlier research and are not untouched.

## Aggregate results

Returns are the equal-weight mean of four separate $100,000 instrument ledgers, not a synchronized portfolio simulation. PF pools gross profits/losses across instruments. Low-trade variants are especially noisy.

| Candidate | Validation avg | Holdout avg | Holdout PF | Holdout trades | Holdout at 2× costs |
|---|---:|---:|---:|---:|---:|
| ICT CONF_3 | −9.32% | −1.55% | 0.98 | 821 | −11.10% |
| SMC BOS + FVG retest | −25.35% | −11.32% | 0.94 | 2,332 | −38.96% |
| SMC BOS + OB retest | −1.94% | −1.61% | 0.76 | 74 | −2.41% |
| SMC sweep + shift + FVG | −5.08% | −7.35% | 0.77 | 372 | −12.87% |
| SMC premium/discount PD array | −9.19% | −0.70% | 0.99 | 642 | −10.60% |
| SMC displacement BOS + FVG | +0.27% | +0.18% | 1.02 | 98 | −1.49% |
| SMC sweep + displacement MSS + FVG | +0.06% | +0.02% | 1.03 | 11 | −0.15% |
| ICT + recent SMC structure + premium/discount | −4.16% | −3.34% | 0.65 | 102 | −4.67% |
| ICT CONF_3 + same-bar BOS | −3.83% | +1.76% | 1.22 | 106 | +0.41% |
| **ICT CONF_3 + same-bar displacement BOS** | **−0.25%** | **+1.30%** | **1.79** | **28** | **+1.09%** |
| ICT CONF_3 + EMA trend alignment | −10.73% | −1.48% | 0.95 | 332 | −5.76% |

## Per-instrument check for the most promising hybrid

| Instrument | Validation | Holdout |
|---|---:|---:|
| EURUSD | −2.47% | −1.01% |
| GBPUSD | +0.36% | +3.36% |
| USDJPY | +2.74% | +2.84% |
| XAUUSD | −1.62% | +0.04% |

The hybrid's positive holdout is concentrated in GBPUSD and USDJPY; it does not show a stable win across all four instruments or both time periods. Its 28 trades are too few for a reliable inference. The less restrictive same-bar BOS hybrid had more trades (106) and a better holdout count, but it lost in validation and its cost-stress gain was only +0.41%.

## What the comparison says

- **SMC alone did not beat the ICT baseline.** The high-frequency BOS/FVG version lost in both validation and holdout. Adding order-block retests did not fix it.
- **The plain ICT candidate also failed validation.** Its holdout result was near flat and did not survive doubled costs.
- **Stacking all context filters hurt.** ICT + recent structure + premium/discount was negative in both periods. EMA alignment was also negative on average.
- **The useful combination to keep testing is selective:** require a displacement-backed structure break alongside the existing ICT trigger. This produced the cleanest holdout metrics, but the low sample and negative validation mean it stays a paper-only candidate.

I would not add every SMC and ICT label as a mandatory confluence. The evidence points to testing one structural confirmation at a time, freezing the rule, then measuring it on a new forward sample and broker-specific prices. Avoid choosing parameters from the already inspected holdout. Compare the future run with a simpler baseline and report trades, net expectancy, PF, drawdown, and cost sensitivity together.

## Code and reproducibility

`structure_strategy_backtest.mjs` now emits the candidate definitions and per-asset results in `structure_strategy_results.json`. The live scanner can be set with `STRATEGY_MODE=ict`, `smc`, or `hybrid`; `ict` remains the default. The SMC mode implements a strict sweep + displacement-confirmed break + FVG retest. The hybrid mode adds same-direction displacement BOS confirmation to the ICT CONF_3 signal. These live modes follow the same stated concepts, though the research replay and Python implementation are separate code paths and should be reconciled against annotated charts before any forward trial.

All prices are historical vendor data with assumed rather than executable spreads; XAUUSD history is not the same instrument as Yahoo's live GC=F futures proxy. There is no complete portfolio replay, financing model, news filter, or broker queue model. See the downloaded-data attribution in [data/README.md](data/README.md) and the strategy-level raw output in [structure_strategy_results.json](structure_strategy_results.json).
