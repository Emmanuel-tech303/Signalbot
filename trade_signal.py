"""Signal schema shared by the strategy, tracker, and Telegram formatter."""

from dataclasses import dataclass, field
from typing import Dict, List


@dataclass
class TradeSignal:
    symbol: str
    timeframe: str
    direction: str
    current_price: float
    confluence_score: int
    matched_structures: List[str] = field(default_factory=list)
    candle_patterns: List[str] = field(default_factory=list)
    suggested_sl: float = 0.0
    suggested_tp1: float = 0.0
    suggested_tp2: float = 0.0
    reason: str = ""
    timestamp: str = ""
    entry_price: float = 0.0
    entry_type: str = "MARKET"
    expires_bars: int = 0
    strategy_name: str = "Technical Confluence"
    ict_features: List[str] = field(default_factory=list)
    ict_levels: Dict[str, float] = field(default_factory=dict)
