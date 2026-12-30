# TimesFM forecasting service

God's Eye View uses Google's **TimesFM 2.5 (200M)** time-series model to forecast
market prices. The forecasts power the "30-DAY FORECAST" button in the market
analysis workspace and the 30-day forecast panel beside the globe. It runs
entirely on this computer and needs no API key or network calls after the first
model download.

## Install (once)

Python 3.11 or newer. From the LiferOS root:

```bash
python -m venv skills/timesfm/.venv
# Windows
skills/timesfm/.venv/Scripts/pip install torch --index-url https://download.pytorch.org/whl/cpu
skills/timesfm/.venv/Scripts/pip install "timesfm[torch]"
# macOS / Linux: use skills/timesfm/.venv/bin/pip instead
```

The first forecast downloads the model weights (about 800 MB) from Hugging Face
(`google/timesfm-2.5-200m-pytorch`) into the Hugging Face cache.

## How it runs

You don't start it yourself. The dev server
(`server/providers/intel/forecast.js`) checks `http://127.0.0.1:8765/health`
and, if nothing answers, starts `forecast_server.py` with the venv's Python.
Loading the model takes about 6 seconds (measured 2026-10-05). After that, each
forecast takes under half a second on a CPU. The loaded model holds about 2 GB,
so the service stops by itself after 10 minutes without a forecast; the next
one starts it again. Forecasts are kept for 6 hours, so this is rarely noticed.

To run it by hand (for example to warm it up):

```bash
skills/timesfm/.venv/Scripts/python skills/timesfm/forecast_server.py --warm
```

| Setting | Default | Meaning |
|---|---|---|
| `TIMESFM_PORT` | `8765` | Port the service listens on (localhost only) |
| `TIMESFM_IDLE_MINUTES` | `10` | Stops after this long without a forecast (`0`: never) |

## API

- `GET /health` returns `{ ok, model, loaded }`.
- `POST /forecast` with `{ "series": [[...numbers]], "horizon": 30 }` returns
  `{ model, point, low, high }`. `low` and `high` are the 10th and 90th
  percentiles, which together make the 80% range. Each series needs at least 16
  values. Up to 1,024 are used as context, and the horizon can be at most 256.

## Limits

TimesFM sees only past prices. It knows nothing about news, earnings or
events, so treat the result as a statistical baseline rather than a
prediction. The "Explain outlook (AI)" button adds headline context with
Claude, and that needs an Anthropic key.
