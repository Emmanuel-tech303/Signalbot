"""Mechanical 4H sweep/reversal/structure limit-signal strategy.

Rules mirror the research candidate: a confirmed swing liquidity sweep, a
same-direction completed reversal candle, plus one nearby S/R, OB, or FVG.
"""

from typing import Optional, List, Dict, Any
import numpy as np
import pandas as pd

from trade_signal import TradeSignal
from pattern_recognizer import PatternRecognizer
from ict_features import analyze_ict


class SweepConfluenceStrategy:
    def __init__(self, pivot_strength: int = 3, lookback: int = 100,
                 atr_period: int = 14, risk_reward: float = 2.0,
                 entry_expiry_bars: int = 6, stop_buffer_atr: float = 0.20):
        self.pivot_strength = pivot_strength
        self.lookback = lookback
        self.atr_period = atr_period
        self.risk_reward = risk_reward
        self.entry_expiry_bars = entry_expiry_bars
        self.stop_buffer_atr = stop_buffer_atr
        self.candles = PatternRecognizer()

    @staticmethod
    def _atr(df: pd.DataFrame, period: int) -> float:
        previous = df['close'].shift(1)
        tr = pd.concat([(df['high'] - df['low']), (df['high'] - previous).abs(),
                        (df['low'] - previous).abs()], axis=1).max(axis=1)
        value = tr.rolling(period).mean().iloc[-1]
        return float(value) if pd.notna(value) else 0.0

    def _pivots(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        n, strength = len(df), self.pivot_strength
        start = max(strength, n - self.lookback - strength)
        pivots = []
        for j in range(start, n - strength):
            hi, lo = float(df['high'].iloc[j]), float(df['low'].iloc[j])
            left_right = df.iloc[j-strength:j+strength+1]
            if hi >= float(left_right['high'].max()):
                pivots.append({'kind': 'R', 'price': hi, 'idx': j, 'known': j + strength})
            if lo <= float(left_right['low'].min()):
                pivots.append({'kind': 'S', 'price': lo, 'idx': j, 'known': j + strength})
        return [p for p in pivots if p['known'] <= n - 1]

    def _zones(self, df: pd.DataFrame, atr: float):
        n = len(df)
        fvg, ob = [], []
        start = max(12, n - self.lookback - 2)
        for i in range(start, n - 1):
            # FVG known at its third candle close; current candle is only a later retest.
            if i >= 2:
                if float(df['low'].iloc[i]) > float(df['high'].iloc[i-2]):
                    z = {'side': 1, 'lo': float(df['high'].iloc[i-2]), 'hi': float(df['low'].iloc[i]), 'born': i}
                    later = df.iloc[i+1:n-1]
                    if not len(later) or float(later['low'].min()) > z['lo']:
                        fvg.append(z)
                if float(df['high'].iloc[i]) < float(df['low'].iloc[i-2]):
                    z = {'side': -1, 'lo': float(df['high'].iloc[i]), 'hi': float(df['low'].iloc[i-2]), 'born': i}
                    later = df.iloc[i+1:n-1]
                    if not len(later) or float(later['high'].max()) < z['hi']:
                        fvg.append(z)
            # Displacement bar closes before this candle: no future bar is inspected.
            d = i + 1
            if d >= n - 1 or d < 12:
                continue
            prev = df.iloc[d-1]
            cur = df.iloc[d]
            body = abs(float(cur['close']) - float(cur['open']))
            prior_high = float(df['high'].iloc[d-10:d].max())
            prior_low = float(df['low'].iloc[d-10:d].min())
            if float(prev['close']) < float(prev['open']) and float(cur['close']) > float(cur['open']) and body >= 1.5 * atr and float(cur['close']) > prior_high:
                zone = {'side': 1, 'lo': float(prev['low']), 'hi': float(prev['high']), 'born': d}
                future = df.iloc[d+1:n-1]
                untouched = not ((future['low'] <= zone['hi']) & (future['high'] >= zone['lo'])).any()
                if untouched and (not len(future) or float(future['close'].min()) >= zone['lo']):
                    ob.append(zone)
            if float(prev['close']) > float(prev['open']) and float(cur['close']) < float(cur['open']) and body >= 1.5 * atr and float(cur['close']) < prior_low:
                zone = {'side': -1, 'lo': float(prev['low']), 'hi': float(prev['high']), 'born': d}
                future = df.iloc[d+1:n-1]
                untouched = not ((future['low'] <= zone['hi']) & (future['high'] >= zone['lo'])).any()
                if untouched and (not len(future) or float(future['close'].max()) <= zone['hi']):
                    ob.append(zone)
        return fvg, ob

    def evaluate(self, symbol: str, timeframe: str, df: pd.DataFrame,
                 peer_frames: Optional[Dict[str, pd.DataFrame]] = None,
                 mode: str = 'ict') -> Optional[TradeSignal]:
        mode = mode.lower()
        if mode == 'smc':
            return self.evaluate_smc(symbol, timeframe, df, peer_frames)
        signal = self._evaluate_ict(symbol, timeframe, df, peer_frames)
        if mode == 'hybrid' and signal is not None:
            checked = df.reset_index(drop=True)
            pivots = self._pivots(checked)
            atr = self._atr(checked, self.atr_period)
            close = float(checked.close.iloc[-1])
            highs = [p['price'] for p in pivots if p['kind'] == 'R']
            lows = [p['price'] for p in pivots if p['kind'] == 'S']
            side = 1 if highs and close > highs[-1] else -1 if lows and close < lows[-1] else 0
            body = abs(float(checked.close.iloc[-1]) - float(checked.open.iloc[-1]))
            if side != (1 if 'LONG' in signal.direction else -1) or body < 1.5 * atr:
                return None
            signal.strategy_name = 'ICT + SMC displacement break (HYBRID_CONF3_DISP_BOS)'
            signal.reason += ' Same-direction confirmed structure break with displacement.'
        elif mode not in ('ict', 'hybrid'):
            raise ValueError("STRATEGY_MODE must be 'ict', 'smc', or 'hybrid'")
        return signal

    def evaluate_smc(self, symbol: str, timeframe: str, df: pd.DataFrame,
                     peer_frames: Optional[Dict[str, pd.DataFrame]] = None) -> Optional[TradeSignal]:
        """Strict SMC sweep → displacement break → FVG retest signal variant."""
        if df is None or len(df) < max(50, self.atr_period + 10):
            return None
        df = df.reset_index(drop=True)
        n = len(df)
        bar = df.iloc[-1]
        atr = self._atr(df, self.atr_period)
        if atr <= 0:
            return None
        pivots = self._pivots(df)
        highs = [p['price'] for p in pivots if p['kind'] == 'R' and p['known'] <= n - 1]
        lows = [p['price'] for p in pivots if p['kind'] == 'S' and p['known'] <= n - 1]
        close, high, low = float(bar.close), float(bar.high), float(bar.low)
        side = 1 if highs and close > highs[-1] else -1 if lows and close < lows[-1] else 0
        body = abs(float(bar.close) - float(bar.open))
        if not side or body < 1.5 * atr:
            return None

        # Find a same-direction reaction to a confirmed swing sweep in the prior 8 bars.
        recent_sweep = 0
        for j in range(n - 2, max(-1, n - 10), -1):
            eligible = [p for p in pivots if p['known'] <= j]
            candle = df.iloc[j]
            for pivot in eligible:
                if pivot['kind'] == 'S' and float(candle.low) < pivot['price'] - .05 * atr and float(candle.close) > pivot['price']:
                    recent_sweep = 1
                elif pivot['kind'] == 'R' and float(candle.high) > pivot['price'] + .05 * atr and float(candle.close) < pivot['price']:
                    recent_sweep = -1
            if recent_sweep:
                break
        if recent_sweep != side:
            return None

        fvg_zones, _ = self._zones(df, atr)
        intersects = lambda z: low <= z['hi'] and high >= z['lo']
        zone = next((z for z in reversed(fvg_zones) if z['side'] == side and intersects(z)
                     and (low > z['lo'] if side == 1 else high < z['hi'])), None)
        if zone is None:
            return None
        planned = (zone['lo'] + zone['hi']) / 2
        # If the return is already at/through the midpoint, send a market reference;
        # otherwise publish the midpoint as a future limit entry.
        market = (side == 1 and planned >= close) or (side == -1 and planned <= close) or abs(close - planned) <= .10 * atr
        entry = close if market else planned
        stop = min(low, zone['lo']) - self.stop_buffer_atr * atr if side == 1 else max(high, zone['hi']) + self.stop_buffer_atr * atr
        risk = abs(entry - stop)
        if risk <= 0 or risk > 4 * atr:
            return None
        target = entry + side * self.risk_reward * risk
        ict = analyze_ict(df, peer_frames=peer_frames)
        return TradeSignal(
            symbol=symbol, timeframe=timeframe,
            direction='LONG (BUY)' if side == 1 else 'SHORT (SELL)',
            current_price=close, confluence_score=3,
            matched_structures=['SMC FAIR VALUE GAP', 'DISPLACEMENT', 'STRUCTURE BREAK', 'LIQUIDITY SWEEP'],
            candle_patterns=['Displacement candle'], suggested_sl=round(stop, 6),
            suggested_tp1=round(target, 6), suggested_tp2=round(target, 6),
            reason='SMC: confirmed swing sweep, displacement-confirmed BOS/CHoCH, and same-direction FVG retest.',
            timestamp=pd.Timestamp(bar['datetime']).isoformat(), entry_price=round(entry, 6),
            entry_type='MARKET' if market else 'LIMIT',
            expires_bars=0 if market else self.entry_expiry_bars,
            strategy_name='SMC sweep + displacement + FVG retest',
            ict_features=ict['features'], ict_levels=ict['levels'])

    def _evaluate_ict(self, symbol: str, timeframe: str, df: pd.DataFrame,
                      peer_frames: Optional[Dict[str, pd.DataFrame]] = None) -> Optional[TradeSignal]:
        if df is None or len(df) < max(40, self.atr_period + 5):
            return None
        df = df.reset_index(drop=True)
        n = len(df)
        bar = df.iloc[-1]
        atr = self._atr(df, self.atr_period)
        if atr <= 0:
            return None
        close, low, high = float(bar['close']), float(bar['low']), float(bar['high'])
        pivots = self._pivots(df)
        nearby = [p for p in pivots if n - p['idx'] <= self.lookback and abs(close - p['price']) <= 3 * atr]

        sweep_side, sweep_level = 0, None
        for pivot in nearby:
            pad = 0.05 * atr
            if pivot['kind'] == 'S' and low < pivot['price'] - pad and close > pivot['price']:
                sweep_side, sweep_level = 1, pivot['price']
            elif pivot['kind'] == 'R' and high > pivot['price'] + pad and close < pivot['price']:
                sweep_side, sweep_level = -1, pivot['price']
        if not sweep_side:
            return None

        patterns = [p for p in self.candles.scan_patterns(df, lookback=1)
                    if p.bar_index == n - 1 and p.sentiment == ('BULLISH' if sweep_side == 1 else 'BEARISH')]
        if not patterns:
            return None
        candle_names = [p.name for p in patterns]

        sr_zone = None
        for p in nearby:
            wanted = 'S' if sweep_side == 1 else 'R'
            if p['kind'] == wanted and low <= p['price'] + 0.15*atr and high >= p['price'] - 0.15*atr:
                sr_zone = {'side': sweep_side, 'lo': p['price'], 'hi': p['price'], 'name': f"{('SUPPORT' if wanted == 'S' else 'RESISTANCE')} pivot"}
                break
        fvg_zones, ob_zones = self._zones(df, atr)
        intersects = lambda z: low <= z['hi'] and high >= z['lo']
        fvg = next((z for z in reversed(fvg_zones) if z['side'] == sweep_side and intersects(z)
                    and (low > z['lo'] if sweep_side == 1 else high < z['hi'])), None)
        ob = next((z for z in reversed(ob_zones) if z['side'] == sweep_side and intersects(z)
                   and not (close < z['lo'] if sweep_side == 1 else close > z['hi'])), None)
        matched = [z for z in [sr_zone, ob, fvg] if z is not None]
        if not matched:
            return None

        # Favor an OB/FVG retest price; otherwise use the swept pivot for the limit.
        selected = ob or fvg or sr_zone
        limit = (selected['lo'] + selected['hi']) / 2 if selected else float(sweep_level)
        if (sweep_side == 1 and limit >= close) or (sweep_side == -1 and limit <= close):
            limit = float(sweep_level)
        if (sweep_side == 1 and limit >= close) or (sweep_side == -1 and limit <= close):
            return None

        edge = selected['lo'] if sweep_side == 1 else selected['hi']
        stop = min(low, edge) - self.stop_buffer_atr * atr if sweep_side == 1 else max(high, edge) + self.stop_buffer_atr * atr
        risk = abs(limit - stop)
        if risk <= 0 or risk > 4 * atr:
            return None
        # A close already at the planned level is an actionable market signal;
        # otherwise keep the retracement as a time-limited future limit order.
        immediate = abs(close - limit) <= 0.10 * atr
        entry = close if immediate else limit
        risk = abs(entry - stop)
        if risk <= 0 or risk > 4 * atr:
            return None
        target = entry + sweep_side * self.risk_reward * risk
        ema20 = float(df['close'].ewm(span=20, adjust=False).mean().iloc[-1])
        ema100 = float(df['close'].ewm(span=100, adjust=False).mean().iloc[-1]) if n >= 100 else ema20
        trend = 'bullish' if ema20 > ema100 else 'bearish'
        vol_mean = float(df['volume'].iloc[-21:-1].mean()) if n >= 21 else 0.0
        vol_spike = vol_mean > 0 and float(bar['volume']) > 1.2 * vol_mean
        timestamp = pd.Timestamp(bar['datetime']).isoformat()
        df.attrs["symbol"] = symbol
        ict = analyze_ict(df, peer_frames=peer_frames)
        return TradeSignal(
            symbol=symbol, timeframe=timeframe,
            direction='LONG (BUY)' if sweep_side == 1 else 'SHORT (SELL)',
            current_price=close, confluence_score=2 + len(matched),
            matched_structures=[z['name'] if 'name' in z else ('ORDER BLOCK' if z is ob else 'FAIR VALUE GAP') for z in matched],
            candle_patterns=candle_names, suggested_sl=round(stop, 6),
            suggested_tp1=round(target, 6), suggested_tp2=round(target, 6),
            reason=f"CONF_3: liquidity sweep reclaimed; Nison reversal; {len(matched)} confirming structure(s). EMA trend {trend}; tick-volume spike {'yes' if vol_spike else 'no'}.",
            timestamp=timestamp, entry_price=round(entry, 6), entry_type='MARKET' if immediate else 'LIMIT',
            expires_bars=0 if immediate else self.entry_expiry_bars,
            strategy_name='Sweep + Nison + Structure (CONF_3)',
            ict_features=ict['features'], ict_levels=ict['levels']
        )
