"""
Steve Nison classical Japanese Candlestick Pattern Recognition.
Vectorized / efficient detection for:
- Doji (Dragonfly, Gravestone, Standard)
- Hammer and Inverted Hammer
- Bullish and Bearish Engulfing
- Morning Star and Evening Star
"""

from dataclasses import dataclass
from typing import List, Optional
import pandas as pd
import numpy as np


@dataclass
class CandlestickPattern:
    name: str
    sentiment: str       # 'BULLISH', 'BEARISH', 'NEUTRAL'
    bar_index: int
    datetime: pd.Timestamp
    reliability: str     # 'HIGH', 'MEDIUM', 'LOW'
    description: str


class PatternRecognizer:
    def __init__(self, doji_threshold: float = 0.10, shadow_ratio: float = 2.0):
        """
        :param doji_threshold: Body size as fraction of total range (< 10% = Doji)
        :param shadow_ratio: Lower or upper wick must be >= shadow_ratio * body for Hammer/Shooting Star
        """
        self.doji_threshold = doji_threshold
        self.shadow_ratio = shadow_ratio

    def scan_patterns(self, df: pd.DataFrame, lookback: int = 5) -> List[CandlestickPattern]:
        """
        Scans the most recent bars (default last 5 bars) for active classical candlestick patterns.
        """
        patterns = []
        df_len = len(df)
        if df_len < 3:
            return patterns

        start_idx = max(2, df_len - lookback)

        for i in range(start_idx, df_len):
            # Bar i (current bar being checked)
            o = df['open'].iloc[i]
            h = df['high'].iloc[i]
            l = df['low'].iloc[i]
            c = df['close'].iloc[i]
            dt = df['datetime'].iloc[i]

            total_range = h - l
            if total_range <= 0:
                continue

            body = abs(c - o)
            upper_wick = h - max(o, c)
            lower_wick = min(o, c) - l

            # 1. Doji
            if body / total_range <= self.doji_threshold:
                if lower_wick >= 2 * upper_wick and lower_wick / total_range > 0.6:
                    patterns.append(CandlestickPattern(
                        name="Dragonfly Doji",
                        sentiment="BULLISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="MEDIUM",
                        description="Long lower shadow rejection with close at open/high."
                    ))
                elif upper_wick >= 2 * lower_wick and upper_wick / total_range > 0.6:
                    patterns.append(CandlestickPattern(
                        name="Gravestone Doji",
                        sentiment="BEARISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="MEDIUM",
                        description="Long upper shadow rejection with close at open/low."
                    ))
                else:
                    patterns.append(CandlestickPattern(
                        name="Standard Doji",
                        sentiment="NEUTRAL",
                        bar_index=i,
                        datetime=dt,
                        reliability="LOW",
                        description="Indecision candle with virtually no real body."
                    ))

            # 2. Hammer & Inverted Hammer (Pin Bars)
            if body > 0 and body / total_range > self.doji_threshold:
                # Hammer: small body near top, long lower wick (>= 2x body), negligible upper wick
                if lower_wick >= self.shadow_ratio * body and upper_wick <= 0.3 * body:
                    patterns.append(CandlestickPattern(
                        name="Hammer / Bullish Pin Bar",
                        sentiment="BULLISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="HIGH",
                        description="Strong lower rejection wick confirming buying support."
                    ))
                # Inverted Hammer / Shooting Star: small body near bottom, long upper wick (>= 2x body)
                elif upper_wick >= self.shadow_ratio * body and lower_wick <= 0.3 * body:
                    patterns.append(CandlestickPattern(
                        name="Shooting Star / Bearish Pin Bar",
                        sentiment="BEARISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="HIGH",
                        description="Strong upper rejection wick confirming selling overhead."
                    ))

            # 3. Engulfing Patterns (2-bar pattern)
            prev_o = df['open'].iloc[i - 1]
            prev_c = df['close'].iloc[i - 1]
            prev_body = abs(prev_c - prev_o)

            # Bullish Engulfing: Prior candle red, current candle green and body completely engulfs prior body
            if prev_c < prev_o and c > o:
                if c >= prev_o and o <= prev_c and body > prev_body:
                    patterns.append(CandlestickPattern(
                        name="Bullish Engulfing",
                        sentiment="BULLISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="HIGH",
                        description="Large bullish candle completely engulfs previous bearish candle."
                    ))

            # Bearish Engulfing: Prior candle green, current candle red and body completely engulfs prior body
            elif prev_c > prev_o and c < o:
                if c <= prev_o and o >= prev_c and body > prev_body:
                    patterns.append(CandlestickPattern(
                        name="Bearish Engulfing",
                        sentiment="BEARISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="HIGH",
                        description="Large bearish candle completely engulfs previous bullish candle."
                    ))

            # 4. Morning Star / Evening Star (3-bar pattern)
            bar0_o = df['open'].iloc[i - 2]
            bar0_c = df['close'].iloc[i - 2]
            bar1_o = df['open'].iloc[i - 1]
            bar1_c = df['close'].iloc[i - 1]
            bar1_body = abs(bar1_c - bar1_o)
            bar0_body = abs(bar0_c - bar0_o)

            # Morning Star: Bar 0 large bearish, Bar 1 small body (star), Bar 2 strong bullish closing > 50% into Bar 0
            if (bar0_c < bar0_o) and (c > o) and (bar1_body < bar0_body * 0.4):
                if c > (bar0_o + bar0_c) / 2.0:
                    patterns.append(CandlestickPattern(
                        name="Morning Star",
                        sentiment="BULLISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="HIGH",
                        description="3-bar bullish reversal sequence at bottom of move."
                    ))

            # Evening Star: Bar 0 large bullish, Bar 1 small body (star), Bar 2 strong bearish closing > 50% into Bar 0
            if (bar0_c > bar0_o) and (c < o) and (bar1_body < bar0_body * 0.4):
                if c < (bar0_o + bar0_c) / 2.0:
                    patterns.append(CandlestickPattern(
                        name="Evening Star",
                        sentiment="BEARISH",
                        bar_index=i,
                        datetime=dt,
                        reliability="HIGH",
                        description="3-bar bearish reversal sequence at peak of move."
                    ))

        return patterns
