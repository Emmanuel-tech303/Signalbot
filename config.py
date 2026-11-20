"""
Config module for the 4H Forex Technical Scanner.
Loads environment variables and sets default constants.
"""

from dataclasses import dataclass, field
from typing import List, Dict
import os
from dotenv import load_dotenv

load_dotenv()


@dataclass
class ScannerConfig:
    telegram_bot_token: str = field(
        default_factory=lambda: os.getenv("TELEGRAM_BOT_TOKEN", "")
    )
    telegram_chat_id: str = field(
        default_factory=lambda: os.getenv("TELEGRAM_CHAT_ID", "")
    )
    timeframe: str = field(
        default_factory=lambda: os.getenv("TIMEFRAME", "4h")
    )
    data_limit: int = int(os.getenv("DATA_LIMIT", "250"))
    scan_interval_minutes: int = int(os.getenv("SCAN_INTERVAL_MINUTES", "240"))
    signal_expiry_bars: int = int(os.getenv("SIGNAL_EXPIRY_BARS", "6"))
    strategy_mode: str = os.getenv("STRATEGY_MODE", "hybrid").lower()

    # Yahoo Finance FX ticker mapping. Yahoo labels USD/JPY as JPY=X and
    # currently offers gold futures rather than an XAU/USD spot chart.
    watchlist: Dict[str, str] = field(default_factory=lambda: {
        "EURUSD": "EURUSD=X",
        "GBPUSD": "GBPUSD=X",
        "USDJPY": "JPY=X",
        "GOLD (GC=F)": "GC=F",
    })

    # Strategy sensitivity settings
    sr_tolerance_pct: float = 0.0020        # 0.20% zone threshold around swing pivots
    sr_lookback_bars: int = 50              # Bars lookback for swing pivot detection
    sr_pivot_strength: int = 3              # Left/right bars required for a swing high/low
    fvg_min_size_pct: float = 0.0005        # Minimum gap size (0.05%) to qualify as valid FVG
    min_confluence_score: int = int(os.getenv("MIN_CONFLUENCE_SCORE", "2"))
    require_candle_confirmation: bool = os.getenv("REQUIRE_CANDLE_CONFIRMATION", "true").lower() == "true"
