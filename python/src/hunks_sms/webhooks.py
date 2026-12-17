from __future__ import annotations

import hashlib
import hmac
import json
import time
from typing import Any, Callable, Mapping, Union

from .errors import WebhookSignatureError


def _header(headers: Mapping[str, Any], name: str):
    for k, v in headers.items():
        if k.lower() == name:
            return v
    return None


def sign(secret: str, timestamp: Union[str, int], raw_body: Union[str, bytes]) -> str:
    """Hex HMAC-SHA256 of ``f"{timestamp}.{raw_body}"``, the scheme Hunks SMS uses."""
    body = raw_body.decode() if isinstance(raw_body, bytes) else raw_body
    return hmac.new(secret.encode(), f"{timestamp}.{body}".encode(), hashlib.sha256).hexdigest()


def construct_event(raw_body: Union[str, bytes], headers: Mapping[str, Any], secret: str, *,
                    tolerance_seconds: int = 300, now: Callable[[], float] = time.time) -> dict:
    """Verify a webhook and return the parsed event.

    Pass the RAW request body (not re-serialised JSON). Raises WebhookSignatureError.
    """
    ts = _header(headers, "x-webhook-timestamp")
    sig = _header(headers, "x-webhook-signature")
    if not ts or not sig:
        raise WebhookSignatureError("Missing X-Webhook-Timestamp or X-Webhook-Signature header")
    if not hmac.compare_digest(sign(secret, ts, raw_body), str(sig).lower()):
        raise WebhookSignatureError("Webhook signature does not match")
    if tolerance_seconds > 0:
        try:
            n = float(ts)
        except ValueError:
            n = None
        if n is not None:
            ts_s = n / 1000 if n >= 1e12 else n
            if abs(now() - ts_s) > tolerance_seconds:
                raise WebhookSignatureError("Webhook timestamp is outside the tolerance window (possible replay)")
    try:
        return json.loads(raw_body)
    except ValueError as e:
        raise WebhookSignatureError("Webhook body is not valid JSON") from e
