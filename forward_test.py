"""Persistent, execution-modelled forward paper-test ledger.

Signals are tracked for ICT, SMC, and hybrid shadow strategies. Market signals
fill at the next 4h open; limits fill on a later bar touch and expire after the
configured number of complete bars. No orders are sent to a broker.
"""

import csv
import logging
from pathlib import Path
from typing import Dict, List

import pandas as pd

logger = logging.getLogger(__name__)

MODES = ("ict", "smc", "hybrid")
VERSIONS = {"ict": "ict-v1", "smc": "smc-v1", "hybrid": "hybrid-v1"}
SPREAD_ESTIMATES = {
    "EURUSD": 0.00012,
    "GBPUSD": 0.00018,
    "USDJPY": 0.012,
    "GOLD (GC=F)": 0.30,
}
COMMISSION_PER_SIDE = 0.000035
RISK_PERCENT = 0.50
MAX_HOLD_BARS = 30

FIELDS = [
    "test_id", "version", "strategy", "symbol", "timeframe", "signal_time",
    "signal_bar_time", "direction", "side", "entry_type", "signal_price",
    "planned_entry", "stop_loss", "target_price", "expires_after_bars",
    "fill_time", "fill_price", "risk_price", "mark_time", "mark_price",
    "unrealized_r", "unrealized_return_pct", "exit_time", "exit_price",
    "exit_reason", "status", "bars_held", "gross_r", "net_r",
    "net_return_pct", "spread_estimate", "created_at",
]


class ForwardTestLedger:
    def __init__(self, path: str = "data/forward_test_ledger.csv"):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists():
            self._write([])

    def _read(self) -> List[Dict[str, str]]:
        with self.path.open("r", newline="", encoding="utf-8") as handle:
            return list(csv.DictReader(handle))

    def _write(self, rows: List[Dict[str, str]]) -> None:
        with self.path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=FIELDS, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(rows)

    def update_symbol(self, symbol: str, bars: pd.DataFrame) -> None:
        """Resolve or refresh prior signals against all available later candles."""
        if bars is None or bars.empty:
            return
        rows = self._read()
        changed = False
        for row in rows:
            if row["symbol"] != symbol or row["status"] not in ("PENDING", "OPEN"):
                continue
            updated = self._resolve(row, bars)
            if updated != row:
                row.update(updated)
                changed = True
        if changed:
            self._write(rows)

    def record(self, strategy: str, signal, timeframe: str) -> bool:
        """Add one signal row, deduplicated by strategy/pair/completed candle."""
        if strategy not in VERSIONS:
            raise ValueError(f"Unsupported forward test strategy: {strategy}")
        rows = self._read()
        signal_stamp = pd.Timestamp(signal.timestamp)
        signal_stamp = signal_stamp.tz_localize("UTC") if signal_stamp.tzinfo is None else signal_stamp.tz_convert("UTC")
        signal_bar_time = signal_stamp.isoformat()
        test_id = f"{VERSIONS[strategy]}|{signal.symbol}|{signal_bar_time}"
        if any(row["test_id"] == test_id for row in rows):
            return False
        side = 1 if "LONG" in signal.direction else -1
        now = pd.Timestamp.now(tz="UTC").isoformat()
        rows.append({
            "test_id": test_id,
            "version": VERSIONS[strategy],
            "strategy": strategy,
            "symbol": signal.symbol,
            "timeframe": timeframe,
            "signal_time": signal.timestamp,
            "signal_bar_time": signal_bar_time,
            "direction": signal.direction,
            "side": str(side),
            "entry_type": signal.entry_type,
            "signal_price": f"{signal.current_price:.8f}",
            "planned_entry": f"{signal.entry_price:.8f}",
            "stop_loss": f"{signal.suggested_sl:.8f}",
            "target_price": f"{signal.suggested_tp1:.8f}",
            "expires_after_bars": str(signal.expires_bars),
            "fill_time": "", "fill_price": "", "risk_price": "",
            "mark_time": "", "mark_price": "", "unrealized_r": "",
            "unrealized_return_pct": "",
            "exit_time": "", "exit_price": "", "exit_reason": "",
            "status": "PENDING", "bars_held": "0", "gross_r": "",
            "net_r": "", "net_return_pct": "",
            "spread_estimate": f"{SPREAD_ESTIMATES.get(signal.symbol, 0.0002):.8f}",
            "created_at": now,
        })
        self._write(rows)
        return True

    @staticmethod
    def _resolve(row: Dict[str, str], bars: pd.DataFrame) -> Dict[str, str]:
        result = dict(row)
        frame = bars.copy()
        frame["datetime"] = pd.to_datetime(frame["datetime"], utc=True)
        signal_bar = pd.Timestamp(row["signal_bar_time"])
        future = frame.loc[frame["datetime"] > signal_bar].sort_values("datetime")
        if future.empty:
            return result

        side = int(row["side"])
        planned = float(row["planned_entry"])
        stop = float(row["stop_loss"])
        target = float(row["target_price"])
        expiry = max(1, int(row["expires_after_bars"] or 6))
        spread = float(row["spread_estimate"])
        entry_type = row["entry_type"].upper()
        fill = None
        fill_time = None
        fill_bar_number = 0
        entry_target = target
        bars_held = 0

        for age, bar in enumerate(future.itertuples(index=False), start=1):
            open_price, high, low, close = map(float, (bar.open, bar.high, bar.low, bar.close))
            bar_time = pd.Timestamp(bar.datetime).isoformat()
            if fill is None:
                if entry_type == "MARKET":
                    fill = open_price
                elif age <= expiry and low <= planned <= high:
                    fill = open_price if (side == 1 and open_price < planned) or (side == -1 and open_price > planned) else planned
                elif age > expiry:
                    result.update(status="EXPIRED", exit_reason="ORDER_EXPIRED", bars_held=str(age))
                    return result
                else:
                    continue

                if (side == 1 and fill <= stop) or (side == -1 and fill >= stop):
                    result.update(status="INVALID", exit_reason="GAP_PAST_STOP", fill_time=bar_time,
                                  fill_price=f"{fill:.8f}", bars_held=str(age))
                    return result
                risk = abs(fill - stop)
                if risk <= 0:
                    result.update(status="INVALID", exit_reason="ZERO_RISK", bars_held=str(age))
                    return result
                if entry_type == "MARKET":
                    entry_target = fill + side * 2.0 * risk
                fill_time, fill_bar_number = bar_time, age
                result.update(status="OPEN", fill_time=fill_time, fill_price=f"{fill:.8f}",
                              risk_price=f"{risk:.8f}", target_price=f"{entry_target:.8f}")
                bars_held = 1
            else:
                bars_held = age - fill_bar_number + 1

            # Gap-aware exits; if both stop and target are touched inside one
            # OHLC bar, assume the stop was reached first.
            exit_price, exit_reason = None, ""
            if side == 1 and open_price <= stop:
                exit_price, exit_reason = open_price, "GAP_STOP"
            elif side == -1 and open_price >= stop:
                exit_price, exit_reason = open_price, "GAP_STOP"
            elif side == 1 and open_price >= entry_target:
                exit_price, exit_reason = open_price, "GAP_TARGET"
            elif side == -1 and open_price <= entry_target:
                exit_price, exit_reason = open_price, "GAP_TARGET"
            elif side == 1 and low <= stop:
                exit_price, exit_reason = stop, "STOP"
            elif side == -1 and high >= stop:
                exit_price, exit_reason = stop, "STOP"
            elif side == 1 and high >= entry_target:
                exit_price, exit_reason = entry_target, "TARGET"
            elif side == -1 and low <= entry_target:
                exit_price, exit_reason = entry_target, "TARGET"
            elif age - fill_bar_number >= MAX_HOLD_BARS:
                exit_price, exit_reason = close, "TIME"

            if exit_price is not None:
                risk = abs(fill - stop)
                gross_r = side * (exit_price - fill) / risk
                transaction_cost = spread + (2 * COMMISSION_PER_SIDE * fill)
                net_r = (side * (exit_price - fill) - transaction_cost) / risk
                result.update(
                    status="CLOSED", fill_time=fill_time, fill_price=f"{fill:.8f}",
                    risk_price=f"{risk:.8f}", exit_time=bar_time,
                    exit_price=f"{exit_price:.8f}", exit_reason=exit_reason,
                    bars_held=str(bars_held), gross_r=f"{gross_r:.6f}",
                    net_r=f"{net_r:.6f}", net_return_pct=f"{net_r * RISK_PERCENT:.6f}",
                    target_price=f"{entry_target:.8f}",
                )
                return result

            # A limit filled during this bar has completed one bar of holding.
            result.update(status="OPEN", bars_held=str(bars_held), target_price=f"{entry_target:.8f}")

        if result["status"] == "OPEN" and fill is not None:
            last_bar = future.iloc[-1]
            mark = float(last_bar.close)
            risk = abs(fill - stop)
            estimated_cost = spread + (2 * COMMISSION_PER_SIDE * fill)
            unrealized_r = (side * (mark - fill) - estimated_cost) / risk
            result.update(
                mark_time=pd.Timestamp(last_bar.datetime).isoformat(),
                mark_price=f"{mark:.8f}",
                unrealized_r=f"{unrealized_r:.6f}",
                unrealized_return_pct=f"{unrealized_r * RISK_PERCENT:.6f}",
            )
        return result
