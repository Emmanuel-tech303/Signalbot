# Historical FX data attribution

The 4-hour CSV files in this folder were converted from the public `Yllvar/fx-historical-data` Parquet dataset. The dataset describes its bars as compiled from Dukascopy tick data, with UTC timestamps. Dataset card and license: <https://huggingface.co/datasets/Yllvar/fx-historical-data> (CC BY 4.0). Data ends on 2026-05-28 UTC; it is not a current live feed.

Files in this folder: EURUSD, GBPUSD, USDJPY, and XAUUSD. The `research_universe/` directory adds AUDUSD, NZDUSD, USDCAD, USDCHF, EURJPY, EURGBP, GBPJPY, AUDJPY, EURAUD, and XAGUSD. All files use `datetime,open,high,low,close,volume` and were converted from the same public dataset, sourced from Dukascopy tick data and distributed under CC BY 4.0. Retain attribution and license when redistributing. Historical vendor prices are not guaranteed to match future broker candles or fills.
