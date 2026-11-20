# Historical FX data attribution

The 4-hour CSV files in this folder were converted from the public `Yllvar/fx-historical-data` Parquet dataset. The dataset describes its bars as compiled from Dukascopy tick data, with UTC timestamps. Dataset card and license: <https://huggingface.co/datasets/Yllvar/fx-historical-data> (CC BY 4.0). Data ends on 2026-05-28 UTC; it is not a current live feed.

Files: EURUSD, GBPUSD, USDJPY, and XAUUSD; columns are `datetime,open,high,low,close,volume`. Retain this attribution and the CC BY 4.0 license when redistributing these data files. Historical vendor prices are not guaranteed to match a future broker's candles or fills.
