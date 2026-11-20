"""
Main Execution Script: 4-Hour Forex & Gold Technical Structure Scanner.
Orchestrates:
1. Multi-pair loop (EURUSD, GBPUSD, USDJPY, XAUUSD)
2. Historical OHLCV fetching with per-pair isolation
3. Technical structure identification (S&R, FVG, Order Blocks)
4. Steve Nison candlestick recognition
5. Modular confluence evaluation
6. Telegram webhook notifications
"""

import time
import logging
from typing import Dict
import pandas as pd
from config import ScannerConfig
from data_core import DataCore
from signal_strategy import SweepConfluenceStrategy
from telegram_notifier import TelegramNotifier
from forward_test import ForwardTestLedger, MODES

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("ForexScanner")


class ForexScannerBot:
    def __init__(self, config: ScannerConfig):
        self.config = config
        if config.strategy_mode not in MODES:
            raise ValueError(f"STRATEGY_MODE must be one of: {', '.join(MODES)}")
        self.data_core = DataCore()
        self.strategy = SweepConfluenceStrategy(
            pivot_strength=config.sr_pivot_strength,
            entry_expiry_bars=config.signal_expiry_bars,
        )
        self.last_notified_bar: Dict[str, str] = {}
        self.notifier = TelegramNotifier(
            bot_token=config.telegram_bot_token,
            chat_id=config.telegram_chat_id
        )
        self.forward_ledger = ForwardTestLedger()

    def scan_symbol(self, display_name: str, symbol: str, frame=None, peer_frames=None):
        """Scans a single pair on the 4H timeframe with isolated error containment."""
        logger.info(f"Scanning {display_name} ({symbol}) on {self.config.timeframe}...")

        # 1. Fetch OHLCV data
        df = frame if frame is not None else self.data_core.fetch_ohlcv(
            symbol=symbol, timeframe=self.config.timeframe, limit=self.config.data_limit)

        if df is None or df.empty:
            logger.warning(f"Skipping {display_name}: No OHLCV data available.")
            return

        # Bar timestamps represent bar opens. Never evaluate or alert from a
        # still-forming candle, and reject stale CSV/history as a live signal.
        try:
            bar_delta = pd.to_timedelta(self.config.timeframe)
        except ValueError as exc:
            raise ValueError(f"Unsupported timeframe: {self.config.timeframe}") from exc
        now = pd.Timestamp.now(tz="UTC")
        last_open = pd.Timestamp(df['datetime'].iloc[-1])
        if last_open + bar_delta > now:
            df = df.iloc[:-1].reset_index(drop=True)
        if df.empty:
            logger.warning(f"Skipping {display_name}: no completed candle available.")
            return
        last_close_time = pd.Timestamp(df['datetime'].iloc[-1]) + bar_delta
        if now - last_close_time > bar_delta * 1.5:
            logger.warning(
                f"Skipping {display_name}: latest completed candle is stale "
                f"({last_close_time.isoformat()})."
            )
            return

        # Resolve prior paper trades, then log all three fixed strategy streams.
        self.forward_ledger.update_symbol(display_name, df)
        candidate_signals = {}
        for mode in MODES:
            try:
                candidate = self.strategy.evaluate(
                    display_name, self.config.timeframe, df,
                    peer_frames=peer_frames, mode=mode)
                if candidate:
                    added = self.forward_ledger.record(mode, candidate, self.config.timeframe)
                    if added:
                        candidate_signals[mode] = candidate
            except Exception:
                logger.exception("Forward candidate %s failed for %s", mode, display_name)
        signal = candidate_signals.get(self.config.strategy_mode)

        if signal:
            notification_key = f"{self.config.strategy_mode}:{display_name}"
            if self.last_notified_bar.get(notification_key) == signal.timestamp:
                logger.info("[%s] Signal for this completed candle was already sent.", display_name)
                return
            logger.info("Research candidate signal: %s %s %s %.6f", display_name, signal.direction, signal.entry_type, signal.entry_price)
            if self.notifier.send_signal(signal):
                self.last_notified_bar[notification_key] = signal.timestamp
        else:
            logger.info("[%s] No %s setup on the latest completed candle.", display_name, self.config.strategy_mode)

    def run_scan_cycle(self):
        """Executes one pass across all watchlist pairs."""
        logger.info("================ Starting 4H Scan Cycle ================")
        frames = {}
        for display_name, symbol in self.config.watchlist.items():
            try:
                frames[display_name] = self.data_core.fetch_ohlcv(
                    symbol=symbol, timeframe=self.config.timeframe, limit=self.config.data_limit)
            except Exception as e:
                logger.error("Data fetch failed for %s: %s", display_name, e)
        for display_name, symbol in self.config.watchlist.items():
            try:
                peers = {k: v for k, v in frames.items() if k != display_name and v is not None}
                self.scan_symbol(display_name, symbol, frame=frames.get(display_name), peer_frames=peers)
            except Exception as e:
                logger.error(f"Unexpected error while processing {display_name}: {e}", exc_info=True)
        logger.info("================ Scan Cycle Completed ================\n")

    def start_scheduler(self):
        """Starts continuous scanner running at interval."""
        logger.info(f"Bot initialized. Running scan every {self.config.scan_interval_minutes} minutes.")
        while True:
            try:
                self.run_scan_cycle()
            except Exception as e:
                logger.error(f"Top-level scheduler exception: {e}", exc_info=True)

            sleep_seconds = self.config.scan_interval_minutes * 60
            logger.info(f"Sleeping for {self.config.scan_interval_minutes} minutes until next cycle...")
            time.sleep(sleep_seconds)


if __name__ == "__main__":
    config = ScannerConfig()
    bot = ForexScannerBot(config)
    # Run an immediate scan cycle
    bot.run_scan_cycle()
