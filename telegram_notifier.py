"""
Telegram Alert Dispatcher:
Formats high-confluence validated trading setups into clean, structured Markdown messages
and sends them to your Telegram Channel via the Telegram Bot API.
"""

import logging
from typing import Optional
import requests
from trade_signal import TradeSignal

logger = logging.getLogger(__name__)


class TelegramNotifier:
    def __init__(self, bot_token: str, chat_id: str):
        self.bot_token = bot_token
        self.chat_id = chat_id
        self.api_url = f"https://api.telegram.org/bot{self.bot_token}/sendMessage"

    @property
    def is_configured(self) -> bool:
        return bool(self.bot_token and self.chat_id and "your_bot_token" not in self.bot_token)

    def send_signal(self, signal: TradeSignal) -> bool:
        """
        Formats and dispatches the signal alert via Telegram.
        """
        message = self._format_signal_message(signal)

        if not self.is_configured:
            logger.info("Telegram credentials not configured. Printing formatted alert to terminal:\n")
            print("=" * 60)
            print(message)
            print("=" * 60)
            return True

        payload = {
            "chat_id": self.chat_id,
            "text": message,
            "parse_mode": "Markdown",
            "disable_web_page_preview": True
        }

        try:
            response = requests.post(self.api_url, json=payload, timeout=10)
            if response.status_code == 200:
                logger.info(f"Successfully dispatched Telegram alert for {signal.symbol}")
                return True
            else:
                logger.error(f"Telegram API error {response.status_code}: {response.text}")
                return False
        except Exception as e:
            logger.error(f"Failed to send Telegram alert: {e}")
            return False

    @staticmethod
    def _format_signal_message(signal: TradeSignal) -> str:
        direction_emoji = "🟢" if "LONG" in signal.direction else "🔴"
        structures_text = "\n".join([f"  • `{s}`" for s in signal.matched_structures]) or "  • None"
        candles_text = ", ".join(signal.candle_patterns) if signal.candle_patterns else "None (Pure Price Level)"
        entry_text = (f"Market now near `{signal.entry_price:.5f}`" if signal.entry_type == "MARKET"
                      else f"Future limit at `{signal.entry_price:.5f}`")
        ict_text = "\n".join([f"  • `{s}`" for s in signal.ict_features]) or "  • No additional ICT context on this candle"
        nearest_levels = sorted(signal.ict_levels.items(), key=lambda item: abs(item[1] - signal.current_price))[:6]
        level_text = "\n".join([f"  • `{name}: {price:.5f}`" for name, price in nearest_levels]) or "  • None"
        order_text = ("Market reference; act only while price remains near entry" if signal.entry_type == "MARKET"
                      else f"Limit expires after `{signal.expires_bars}` completed bars")

        return (
            f"*{direction_emoji} 4H RESEARCH SIGNAL*\n"
            f"━━━━━━━━━━━━━━━━━━━━━━\n"
            f"*Strategy:* `{signal.strategy_name}`\n"
            f"*Asset:* `{signal.symbol}`\n"
            f"*Timeframe:* `{signal.timeframe}`\n"
            f"*Bias:* *{signal.direction}*\n"
            f"*Current Price:* `{signal.current_price:.5f}`\n"
            f"*Entry:* {entry_text}\n"
            f"*Confluence Score:* `{signal.confluence_score}`\n\n"
            f"*Detected Structures:*\n"
            f"{structures_text}\n\n"
            f"*Candlestick Trigger:* `{candles_text}`\n\n"
            f"*ICT Context:*\n{ict_text}\n\n"
            f"*Nearest ICT Levels:*\n{level_text}\n\n"
            f"*Suggested Parameters:*\n"
            f"  • *Stop Loss:* `{signal.suggested_sl:.5f}`\n"
            f"  • *Target (2R):* `{signal.suggested_tp1:.5f}`\n"
            f"  • *Execution:* `{order_text}`\n\n"
            f"*Summary:* {signal.reason}\n"
            f"*Time:* `{signal.timestamp}`\n"
            f"━━━━━━━━━━━━━━━━━━━━━━\n"
            f"_Research signal only; order execution is manual._"
        )
