"""Mechanical ICT-style feature annotations for completed OHLCV bars.

ICT has no single canonical, exhaustive machine-readable rulebook. These
features use explicit price-action definitions and are annotations for signal
context; they do not imply institutional order flow.
"""

from typing import Any, Dict, List
import numpy as np
import pandas as pd


def _atr(df: pd.DataFrame, period: int = 14) -> float:
    prev = df["close"].shift(1)
    tr = pd.concat([df["high"] - df["low"], (df["high"] - prev).abs(), (df["low"] - prev).abs()], axis=1).max(axis=1)
    value = tr.rolling(period).mean().iloc[-1]
    return float(value) if pd.notna(value) else 0.0


def analyze_ict(df: pd.DataFrame, peer_frames: Dict[str, pd.DataFrame] = None) -> Dict[str, Any]:
    """Return non-lookahead annotations for the latest completed 4h candle."""
    out: Dict[str, Any] = {"features": [], "levels": {}, "bias": "neutral", "notes": []}
    if df is None or len(df) < 30:
        return out
    x = df.reset_index(drop=True)
    i = len(x) - 1
    b = x.iloc[i]
    atr = _atr(x)
    if atr <= 0:
        return out
    hi, lo, close = float(b.high), float(b.low), float(b.close)
    features: List[str] = []
    levels: Dict[str, float] = {}

    # Confirmed swing pools (3 bars on each side); equal highs/lows use 0.10 ATR.
    swings_hi, swings_lo = [], []
    for j in range(max(3, i - 100), i - 2):
        window = x.iloc[j - 3:j + 4]
        if float(x.high.iloc[j]) >= float(window.high.max()): swings_hi.append((j, float(x.high.iloc[j])))
        if float(x.low.iloc[j]) <= float(window.low.min()): swings_lo.append((j, float(x.low.iloc[j])))
    recent_hi = [v for v in swings_hi if i - v[0] <= 100]
    recent_lo = [v for v in swings_lo if i - v[0] <= 100]
    if len(recent_hi) >= 2 and abs(recent_hi[-1][1] - recent_hi[-2][1]) <= .10 * atr:
        levels["equal_highs"] = (recent_hi[-1][1] + recent_hi[-2][1]) / 2
        features.append("Equal highs / buy-side liquidity")
    if len(recent_lo) >= 2 and abs(recent_lo[-1][1] - recent_lo[-2][1]) <= .10 * atr:
        levels["equal_lows"] = (recent_lo[-1][1] + recent_lo[-2][1]) / 2
        features.append("Equal lows / sell-side liquidity")
    for name, value, side in [("prior swing high", recent_hi[-1][1] if recent_hi else None, "buy"),
                              ("prior swing low", recent_lo[-1][1] if recent_lo else None, "sell")]:
        if value is not None:
            levels[name] = value
            if side == "buy" and hi > value + .05 * atr and close < value: features.append("Buy-side liquidity sweep")
            if side == "sell" and lo < value - .05 * atr and close > value: features.append("Sell-side liquidity sweep")

    # BOS / MSS / CHoCH proxy: latest close through confirmed swing, classify by EMA bias.
    swing_h = recent_hi[-1][1] if recent_hi else None
    swing_l = recent_lo[-1][1] if recent_lo else None
    ema20 = float(x.close.ewm(span=20, adjust=False).mean().iloc[-2])
    ema100 = float(x.close.ewm(span=100, adjust=False).mean().iloc[-2]) if len(x) >= 100 else ema20
    prior_bias = 1 if ema20 > ema100 else -1 if ema20 < ema100 else 0
    out["bias"] = "bullish" if prior_bias > 0 else "bearish" if prior_bias < 0 else "neutral"
    if swing_h is not None and close > swing_h:
        features.append("Bullish BOS" if prior_bias >= 0 else "Bullish MSS / CHoCH")
    if swing_l is not None and close < swing_l:
        features.append("Bearish BOS" if prior_bias <= 0 else "Bearish MSS / CHoCH")

    # Confirmed two-point trendline test; uses only pivots already known at this bar.
    if len(recent_lo) >= 2:
        p1, p2 = recent_lo[-2], recent_lo[-1]
        if p2[1] > p1[1] and p2[0] > p1[0]:
            line = p2[1] + (p2[1] - p1[1]) * (i - p2[0]) / (p2[0] - p1[0])
            levels["rising trendline"] = line
            if lo <= line + .15 * atr and close > line: features.append("Rising support trendline touch")
    if len(recent_hi) >= 2:
        p1, p2 = recent_hi[-2], recent_hi[-1]
        if p2[1] < p1[1] and p2[0] > p1[0]:
            line = p2[1] + (p2[1] - p1[1]) * (i - p2[0]) / (p2[0] - p1[0])
            levels["falling trendline"] = line
            if hi >= line - .15 * atr and close < line: features.append("Falling resistance trendline touch")

    body = abs(float(b.close) - float(b.open))
    if body >= 1.5 * atr and (hi - lo) > 0:
        features.append("Bullish displacement" if b.close > b.open else "Bearish displacement")
        levels["displacement_midpoint"] = (hi + lo) / 2

    # Active FVGs and their 50% consequent encroachment (CE); invalidated on full close-through.
    gaps = []
    for j in range(max(2, i - 100), i):
        a, c = x.iloc[j - 2], x.iloc[j]
        if float(a.high) < float(c.low): gaps.append((1, float(a.high), float(c.low), j))
        if float(a.low) > float(c.high): gaps.append((-1, float(c.high), float(a.low), j))
    active, broken = [], []
    for side, zlo, zhi, born in gaps:
        later = x.iloc[born + 1:i + 1]
        invalidated = bool((later.close < zlo).any()) if side == 1 else bool((later.close > zhi).any())
        if invalidated:
            broken.append((side, zlo, zhi, born))
            continue
        active.append((side, zlo, zhi, born))
    for side, zlo, zhi, born in active[-4:]:
        label = "Bullish FVG" if side == 1 else "Bearish FVG"
        features.append(label + (" retest" if lo <= zhi and hi >= zlo else " active"))
        levels[label + " CE"] = (zlo + zhi) / 2
    bull = [g for g in active if g[0] == 1]
    bear = [g for g in active if g[0] == -1]
    if bull and bear:
        a, z = bull[-1], bear[-1]
        if max(a[1], z[1]) <= min(a[2], z[2]):
            features.append("Balanced Price Range (BPR)")
            levels["BPR midpoint"] = (max(a[1], z[1]) + min(a[2], z[2])) / 2
    for side, zlo, zhi, born in broken:
        if side == 1 and close < zlo and lo <= zhi: features.append("Bearish FVG inversion (iFVG)")
        if side == -1 and close > zhi and hi >= zlo: features.append("Bullish FVG inversion (iFVG)")

    # Displacement origin candle approximates OB; failed OBs are marked as breakers.
    for d in range(max(14, i - 8), i):
        dis = x.iloc[d]
        dis_body = abs(float(dis.close) - float(dis.open))
        if dis_body < 1.5 * atr: continue
        direction = 1 if dis.close > dis.open else -1
        opp = next((k for k in range(d - 1, max(0, d - 7), -1)
                    if (x.close.iloc[k] < x.open.iloc[k] if direction == 1 else x.close.iloc[k] > x.open.iloc[k])), None)
        if opp is None: continue
        zlo, zhi = float(x.low.iloc[opp]), float(x.high.iloc[opp])
        later = x.iloc[opp + 1:i]
        failed = bool((later.close < zlo).any()) if direction == 1 else bool((later.close > zhi).any())
        touched = lo <= zhi and hi >= zlo
        if failed:
            if touched: features.append("Bullish breaker retest" if direction == -1 else "Bearish breaker retest")
        elif touched:
            features.append("Bullish order block retest" if direction == 1 else "Bearish order block retest")
            features.append("Mitigation block retest")
            levels["order block midpoint"] = (zlo + zhi) / 2
            break

    # 50-bar dealing range, equilibrium, premium/discount and OTE pullback band.
    dr = x.iloc[max(0, i - 49):i]
    dr_hi, dr_lo = float(dr.high.max()), float(dr.low.min())
    eq = (dr_hi + dr_lo) / 2
    levels.update({"dealing range high": dr_hi, "dealing range low": dr_lo, "equilibrium": eq})
    features.append("Premium" if close > eq else "Discount")
    if swing_h is not None and swing_l is not None and swing_h > swing_l:
        span = swing_h - swing_l
        if prior_bias >= 0:
            ote = (swing_h - .786 * span, swing_h - .618 * span)
            if lo <= ote[1] and hi >= ote[0]: features.append("Bullish OTE 62–79% zone")
        else:
            ote = (swing_l + .618 * span, swing_l + .786 * span)
            if lo <= ote[1] and hi >= ote[0]: features.append("Bearish OTE 62–79% zone")

    # Daily/weekly reference liquidity. Use UTC buckets consistently.
    times = pd.to_datetime(x.datetime, utc=True)
    days = times.dt.floor("D")
    current_day = days.iloc[-1]
    prior_day = x.loc[days < current_day]
    if len(prior_day):
        day = prior_day.loc[days.loc[prior_day.index] == days.loc[prior_day.index].max()]
        pdh, pdl = float(day.high.max()), float(day.low.min())
        levels.update({"previous day high": pdh, "previous day low": pdl})
        if hi > pdh and close < pdh: features.append("Previous-day high sweep (PDH)")
        if lo < pdl and close > pdl: features.append("Previous-day low sweep (PDL)")
    weeks = times.dt.to_period("W-SUN")
    prior_week = x.loc[weeks < weeks.iloc[-1]]
    if len(prior_week):
        w = prior_week.loc[weeks.loc[prior_week.index] == weeks.loc[prior_week.index].max()]
        pwh, pwl = float(w.high.max()), float(w.low.min())
        levels.update({"previous week high": pwh, "previous week low": pwl})
        if hi > pwh and close < pwh: features.append("Previous-week high sweep (PWH)")
        if lo < pwl and close > pwl: features.append("Previous-week low sweep (PWL)")

    # Turtle Soup / CRT proxy: sweep and reclaim the prior completed H4 range.
    prev_bar = x.iloc[i - 1]
    if hi > float(prev_bar.high) and close < float(prev_bar.high): features.append("Turtle Soup / CRT proxy: prior H4 high sweep")
    if lo < float(prev_bar.low) and close > float(prev_bar.low): features.append("Turtle Soup / CRT proxy: prior H4 low sweep")
    if swing_h is not None: levels["external buy-side liquidity"] = swing_h
    if swing_l is not None: levels["external sell-side liquidity"] = swing_l
    for side, zlo, zhi, born in active:
        features.append("Bullish PD Array: FVG" if side == 1 else "Bearish PD Array: FVG")

    # Session labels use New York clock with daylight saving handled by zoneinfo.
    ts = pd.Timestamp(b.datetime).to_pydatetime()
    ny = pd.Timestamp(ts).tz_convert("America/New_York")
    minute = ny.hour * 60 + ny.minute
    bar_end_minute = minute + 240
    windows = [(120, 300, "London kill zone"), (480, 660, "New York AM kill zone"), (840, 960, "New York PM kill zone")]
    for start, end, name in windows:
        if minute < end and bar_end_minute > start: features.append(name + " (4h overlap)")
    silver_bullets = [(180, 240), (600, 660), (840, 900)]
    if any(minute < end and bar_end_minute > start for start, end in silver_bullets):
        features.append("ICT Silver Bullet window overlaps this 4h bar")
    # 00:00 New York opening reference; current close relative to the day's open.
    todays = x.loc[days == current_day]
    if len(todays):
        midnight_open = float(todays.open.iloc[0])
        levels["UTC day open"] = midnight_open
        features.append("Above day open" if close >= midnight_open else "Below day open")
        if len(todays) >= 3:
            base = todays.iloc[:2]
            base_hi, base_lo = float(base.high.max()), float(base.low.min())
            if hi > base_hi and close < base_hi:
                features.append("Power of Three / AMD proxy: buy-side manipulation")
            elif lo < base_lo and close > base_lo:
                features.append("Power of Three / AMD proxy: sell-side manipulation")

    # UTC 4h approximations of daily and weekly opening gaps.
    if len(prior_day) and len(todays):
        prev_close = float(prior_day.close.iloc[-1])
        day_open = float(todays.open.iloc[0])
        if abs(day_open - prev_close) > .05 * atr:
            features.append("New Day Opening Gap (NDOG proxy)")
            levels["NDOG midpoint"] = (day_open + prev_close) / 2
    if len(prior_week):
        prior_week_close = float(prior_week.close.iloc[-1])
        current_week = x.loc[weeks == weeks.iloc[-1]]
        if len(current_week) and abs(float(current_week.open.iloc[0]) - prior_week_close) > .05 * atr:
            features.append("New Week Opening Gap (NWOG proxy)")

    # IPDA-style reference extremes over 20/40/60 completed UTC sessions.
    daily = x.assign(_day=days).groupby("_day").agg(high=("high", "max"), low=("low", "min"))
    for n in (20, 40, 60):
        hist = daily.iloc[:-1].tail(n)
        if len(hist) == n:
            levels[f"IPDA {n}-day high"] = float(hist.high.max())
            levels[f"IPDA {n}-day low"] = float(hist.low.min())

    # SMT divergence between the two positively correlated majors only.
    if peer_frames:
        symbol = str(x.attrs.get("symbol", ""))
        peer_name = "GBPUSD" if symbol.startswith("EUR") else "EURUSD" if symbol.startswith("GBP") else None
        peer = peer_frames.get(peer_name) if peer_name else None
        if peer is not None and len(peer) >= 12:
            aligned = x[["datetime", "high", "low"]].merge(
                peer[["datetime", "high", "low"]], on="datetime", suffixes=("_a", "_b"), how="inner").tail(12)
            if len(aligned) >= 12:
                latest, prevs = aligned.iloc[-1], aligned.iloc[:-1]
                if latest.low_a < prevs.low_a.min() and latest.low_b >= prevs.low_b.min():
                    features.append(f"Bullish SMT divergence vs {peer_name}")
                if latest.high_a > prevs.high_a.max() and latest.high_b <= prevs.high_b.max():
                    features.append(f"Bearish SMT divergence vs {peer_name}")

    # Liquidity void / volume imbalance approximation: consecutive large-range bars.
    recent = x.iloc[max(0, i - 2):i + 1]
    if len(recent) >= 2 and ((recent.high - recent.low) > 1.5 * atr).sum() >= 2:
        features.append("Liquidity void / range expansion")
    if "volume" in x and i >= 20:
        prior_volume = float(x.volume.iloc[i - 20:i].mean())
        if prior_volume > 0 and float(b.volume) > 1.2 * prior_volume:
            features.append("Tick-volume spike")
        if prior_volume > 0 and float(x.volume.iloc[i - 2:i + 1].mean()) > 1.2 * prior_volume:
            features.append("Three-bar tick-volume build")

    # Named model tags are ingredient checks, not discretionary pattern claims.
    joined = " | ".join(features)
    has_sweep = "liquidity sweep" in joined.lower() or "high sweep" in joined.lower() or "low sweep" in joined.lower()
    has_shift = "MSS" in joined or "CHoCH" in joined
    has_displacement = "displacement" in joined.lower()
    has_gap = "FVG" in joined or "iFVG" in joined
    has_ob = "order block retest" in joined or "breaker retest" in joined
    if has_sweep and has_shift and has_displacement and has_gap:
        features.append("ICT 2022 Model ingredients aligned")
        features.append("MMXM reversal sequence proxy")
    if has_gap and has_ob:
        features.append("Unicorn model ingredients: FVG + order block")
    if "Silver Bullet window overlaps" in joined and has_sweep and has_shift and has_gap:
        features.append("Silver Bullet setup ingredients aligned")
    out.update({"features": list(dict.fromkeys(features)), "levels": levels, "bias": out["bias"], "atr": atr})
    return out
