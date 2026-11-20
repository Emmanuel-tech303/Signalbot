"""Yahoo Finance OHLCV adapter with UTC 4-hour aggregation.

Yahoo exposes hourly intraday candles (about two years of history). We build
UTC 4-hour bars from those same hourly candles for both scanning and research.
"""

import logging
from typing import Optional
from urllib.parse import quote

import pandas as pd
import requests

logger = logging.getLogger(__name__)

YAHOO_TICKERS = {
    "EURUSD": "EURUSD=X",
    "EUR/USD": "EURUSD=X",
    "GBPUSD": "GBPUSD=X",
    "GBP/USD": "GBPUSD=X",
    "USDJPY": "JPY=X",       # Yahoo names USD/JPY by the quote currency.
    "USD/JPY": "JPY=X",
    "GOLD (GC=F)": "GC=F",   # Yahoo currently provides gold futures, not XAU/USD spot.
    "GC=F": "GC=F",
}
YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{}"


class DataCore:
    def __init__(self, timeout: int = 20):
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": "Mozilla/5.0 (compatible; ForexSignalResearch/1.0)"})

    def fetch_ohlcv(self, symbol: str, timeframe: str = "4h", limit: Optional[int] = 250,
                    period: str = "730d") -> pd.DataFrame:
        """Fetch Yahoo hourly candles and aggregate them to 4h UTC bars."""
        ticker = YAHOO_TICKERS.get(symbol, symbol)
        if timeframe.lower() not in ("4h", "4hr", "240m"):
            raise ValueError("Yahoo adapter currently builds 4-hour bars only")
        url = YAHOO_CHART_URL.format(quote(ticker, safe=""))
        try:
            response = self.session.get(url, params={"range": period, "interval": "1h", "events": "history"}, timeout=self.timeout)
            response.raise_for_status()
            payload = response.json()
        except requests.RequestException as exc:
            raise RuntimeError(f"Yahoo Finance request failed for {ticker}: {exc}") from exc
        except ValueError as exc:
            raise RuntimeError(f"Yahoo Finance returned invalid JSON for {ticker}") from exc

        chart = payload.get("chart", {})
        if chart.get("error"):
            raise RuntimeError(f"Yahoo Finance error for {ticker}: {chart['error'].get('description', 'unknown error')}")
        result = (chart.get("result") or [None])[0]
        if not result or not result.get("timestamp"):
            raise RuntimeError(f"Yahoo Finance returned no hourly candles for {ticker}")
        quote_data = result.get("indicators", {}).get("quote", [{}])[0]
        frame = pd.DataFrame({
            "datetime": pd.to_datetime(result["timestamp"], unit="s", utc=True),
            "open": quote_data.get("open", []),
            "high": quote_data.get("high", []),
            "low": quote_data.get("low", []),
            "close": quote_data.get("close", []),
            "volume": quote_data.get("volume", []),
        })
        frame = frame.dropna(subset=["open", "high", "low", "close"])
        frame["volume"] = pd.to_numeric(frame["volume"], errors="coerce").fillna(0)
        frame = frame.sort_values("datetime").drop_duplicates("datetime").set_index("datetime")

        bars = frame.resample("4h", origin="epoch", label="left", closed="left").agg({
            "open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum",
        })
        # Skip thin bins at market/weekend boundaries and empty periods.
        counts = frame["close"].resample("4h", origin="epoch", label="left", closed="left").count()
        bars = bars[counts >= 3].dropna(subset=["open", "high", "low", "close"]).reset_index()
        bars = self._validate(bars)
        if limit is not None and limit > 0:
            bars = bars.tail(limit).reset_index(drop=True)
        logger.info("Fetched %d Yahoo 4h bars for %s (%s)", len(bars), symbol, ticker)
        return bars

    @staticmethod
    def _validate(df: pd.DataFrame) -> pd.DataFrame:
        columns = ["datetime", "open", "high", "low", "close", "volume"]
        missing = set(columns) - set(df.columns)
        if missing:
            raise ValueError(f"OHLCV data missing columns: {sorted(missing)}")
        df = df[columns].copy()
        df["datetime"] = pd.to_datetime(df["datetime"], utc=True, errors="raise")
        for col in columns[1:]:
            df[col] = pd.to_numeric(df[col], errors="raise")
        if df.isna().any().any():
            raise ValueError("OHLCV data contains missing values")
        if (df[["open", "high", "low", "close"]] <= 0).any().any():
            raise ValueError("OHLC prices must be positive")
        if (df["high"] < df[["open", "low", "close"]].max(axis=1)).any():
            raise ValueError("OHLC high is below another candle price")
        if (df["low"] > df[["open", "high", "close"]].min(axis=1)).any():
            raise ValueError("OHLC low is above another candle price")
        if df["datetime"].duplicated().any() or not df["datetime"].is_monotonic_increasing:
            raise ValueError("OHLC timestamps must be unique and increasing")
        return df.reset_index(drop=True)
