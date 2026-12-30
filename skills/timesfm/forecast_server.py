"""
LiferOS forecasting service — Google TimesFM 2.5 (200M), running locally.

A tiny HTTP server on 127.0.0.1 (never exposed to the network) that loads
the model once and forecasts number series:

    GET  /health                   -> {"ok": true, "model": "..."}
    POST /forecast  {"series": [[...], ...], "horizon": 30}
                                   -> {"point": [[...]], "low": [[...]], "high": [[...]]}

`low`/`high` are the 10th and 90th percentile forecasts — the range the
model thinks is 80% likely. God's Eye View's dev server starts this on
first use (server/providers/intel/forecast.js), and it stops by itself after
TIMESFM_IDLE_MINUTES (10) without a forecast, because the loaded model holds
about 2 GB; the next forecast starts it again (about 6 seconds). You can also
run it by hand:

    skills/timesfm/.venv/Scripts/python skills/timesfm/forecast_server.py
"""

import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

PORT = int(os.environ.get("TIMESFM_PORT", "8765"))
MAX_CONTEXT = 1024
MAX_HORIZON = 256

_model = None
_model_lock = threading.Lock()
MODEL_NAME = "google/timesfm-2.5-200m-pytorch"

# Stops after this long without being asked anything (0: never), so the model's memory goes back.
IDLE_SECONDS = float(os.environ.get("TIMESFM_IDLE_MINUTES", "10")) * 60
_last_used = time.monotonic()
_busy = 0
_use_lock = threading.Lock()


def _using(delta):
    global _last_used, _busy
    with _use_lock:
        _busy += delta
        _last_used = time.monotonic()


def _stop_when_idle(server):
    while True:
        time.sleep(30)
        with _use_lock:
            idle = _busy == 0 and time.monotonic() - _last_used > IDLE_SECONDS
        if idle:
            server.shutdown()
            return


def get_model():
    """Load TimesFM once (first request downloads ~800 MB of weights)."""
    global _model
    with _model_lock:
        if _model is None:
            import timesfm

            model = timesfm.TimesFM_2p5_200M_torch.from_pretrained(MODEL_NAME)
            model.compile(
                timesfm.ForecastConfig(
                    max_context=MAX_CONTEXT,
                    max_horizon=MAX_HORIZON,
                    normalize_inputs=True,
                    use_continuous_quantile_head=True,
                    force_flip_invariance=True,
                    infer_is_positive=True,
                    fix_quantile_crossing=True,
                )
            )
            _model = model
        return _model


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):  # keep the dev console quiet
        pass

    def do_GET(self):
        if self.path == "/health":
            # The dev server asks this just before a forecast: it counts as being used.
            _using(0)
            self._send(200, {"ok": True, "model": MODEL_NAME, "loaded": _model is not None})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/forecast":
            self._send(404, {"error": "not found"})
            return
        _using(1)
        try:
            self._forecast()
        finally:
            _using(-1)

    def _forecast(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            request = json.loads(self.rfile.read(length) or b"{}")
            horizon = max(1, min(MAX_HORIZON, int(request.get("horizon", 30))))
            series = [np.asarray(s, dtype=np.float32)[-MAX_CONTEXT:] for s in request.get("series", [])]
            if not series or any(len(s) < 16 for s in series):
                self._send(400, {"error": "each series needs at least 16 values"})
                return
            point, quantiles = get_model().forecast(horizon=horizon, inputs=series)
            # quantiles[..., 0] is the mean; 1..9 are the 10th..90th percentiles.
            self._send(
                200,
                {
                    "model": MODEL_NAME,
                    "point": np.asarray(point).tolist(),
                    "low": np.asarray(quantiles)[:, :, 1].tolist(),
                    "high": np.asarray(quantiles)[:, :, 9].tolist(),
                },
            )
        except Exception as exc:  # report, don't crash the service
            self._send(500, {"error": f"{type(exc).__name__}: {exc}"})


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"TimesFM forecasting service on http://127.0.0.1:{PORT}", flush=True)
    if "--warm" in sys.argv:
        get_model()
        print("model loaded", flush=True)
    if IDLE_SECONDS > 0:
        threading.Thread(target=_stop_when_idle, args=(server,), daemon=True).start()
    server.serve_forever()


if __name__ == "__main__":
    main()
