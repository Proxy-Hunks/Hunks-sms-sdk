from __future__ import annotations

import json
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional

from . import errors as E

DEFAULT_BASE_URL = "https://api.hunks-sms.xyz/api/v1/reseller"
VERSION = "0.1.0"


class Http:
    def __init__(self, api_key: str, base_url: Optional[str] = None, timeout: float = 30.0, max_retries: int = 2):
        if not api_key or not isinstance(api_key, str):
            raise E.HunksError("api_key is required")
        self.key = api_key
        self.base = (base_url or DEFAULT_BASE_URL).rstrip("/")
        self.timeout = timeout
        self.max_retries = max_retries

    def request(self, path: str, *, method: str = "GET", query: Optional[Dict[str, Any]] = None,
                body: Any = None, retry_unsafe: bool = False) -> Any:
        url = self.base + path
        q = {k: v for k, v in (query or {}).items() if v is not None}
        if q:
            url += "?" + urllib.parse.urlencode(q)
        idempotent = method != "POST" or retry_unsafe
        attempt = 0
        while True:
            try:
                return self._once(url, method, body)
            except E.HunksError as err:
                retriable = isinstance(err, E.RateLimitError) or (
                    idempotent and isinstance(err, (E.ServerError, E.ConnectionError)))
                if not retriable or attempt >= self.max_retries:
                    raise
                delay = getattr(err, "retry_after", None)
                if delay is None:
                    delay = min(0.5 * 2 ** attempt, 8.0) * (0.75 + random.random() * 0.5)
                attempt += 1
                time.sleep(delay)

    def _once(self, url: str, method: str, body: Any) -> Any:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers={
            "X-API-Key": self.key,
            "Accept": "application/json",
            "User-Agent": f"hunks-sms-python/{VERSION}",
            **({"Content-Type": "application/json"} if data is not None else {}),
        })
        status, headers, text = 0, {}, ""
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                status, headers, text = r.status, r.headers, r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            status, headers, text = e.code, e.headers, e.read().decode("utf-8", "replace")
        except TimeoutError as e:  # builtin, raised by socket timeouts
            raise E.TimeoutError(f"Request timed out after {self.timeout}s") from e
        except urllib.error.URLError as e:
            if isinstance(e.reason, TimeoutError) or "timed out" in str(e.reason):
                raise E.TimeoutError(f"Request timed out after {self.timeout}s") from e
            raise E.ConnectionError(f"Could not reach Hunks SMS: {e.reason}") from e
        except OSError as e:
            raise E.ConnectionError(f"Could not reach Hunks SMS: {e}") from e

        env = None
        try:
            env = json.loads(text) if text else None
        except ValueError:
            pass
        if 200 <= status < 300 and isinstance(env, dict) and env.get("status") == "success":
            return env.get("data")

        errs = (env or {}).get("errors") or [] if isinstance(env, dict) else []
        msg = errs[0].get("message") if errs and isinstance(errs[0], dict) and errs[0].get("message") else f"HTTP {status}"
        if status in (401, 403):
            raise E.AuthenticationError(msg, status, errs)
        if status == 404:
            raise E.NotFoundError(msg, status, errs)
        if status == 429:
            ra = None
            try:
                ra = float(headers.get("Retry-After")) if headers.get("Retry-After") else None
            except ValueError:
                pass
            raise E.RateLimitError(msg, status, errs, ra if ra and ra > 0 else None)
        if status == 402 or "insufficient balance" in msg.lower():
            raise E.InsufficientBalanceError(msg, status, errs)
        if 400 <= status < 500:
            raise E.ValidationError(msg, status, errs)
        raise E.ServerError(msg, status, errs)
