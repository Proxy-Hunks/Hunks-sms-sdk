import hashlib
import hmac
import json
import time

import pytest

from hunks_sms import WebhookSignatureError, construct_event, sign_webhook

SECRET = "whsec_abc"
BODY = json.dumps({"event": "message.received", "rentalId": "r1", "body": "code 1"})


def hdrs(ts=None, body=BODY):
    ts = str(int(time.time())) if ts is None else str(ts)
    return {"X-Webhook-Timestamp": ts, "X-Webhook-Signature": hmac.new(SECRET.encode(), f"{ts}.{body}".encode(), hashlib.sha256).hexdigest()}


def test_matches_server_algorithm():
    h = hdrs()
    assert sign_webhook(SECRET, h["X-Webhook-Timestamp"], BODY) == h["X-Webhook-Signature"]
    assert construct_event(BODY, h, SECRET)["event"] == "message.received"


def test_bytes_lowercase_headers_and_ms_timestamp():
    h = {k.lower(): v for k, v in hdrs().items()}
    assert construct_event(BODY.encode(), h, SECRET)["rentalId"] == "r1"
    assert construct_event(BODY, hdrs(ts=int(time.time() * 1000)), SECRET)


def test_rejections():
    h = hdrs()
    for bad in (lambda: construct_event(BODY + " ", h, SECRET),
                lambda: construct_event(BODY, h, "other"),
                lambda: construct_event(BODY, {}, SECRET),
                lambda: construct_event(BODY, {**h, "X-Webhook-Signature": "zz"}, SECRET)):
        with pytest.raises(WebhookSignatureError):
            bad()
    old = hdrs(ts=int(time.time()) - 3600)
    with pytest.raises(WebhookSignatureError, match="tolerance"):
        construct_event(BODY, old, SECRET)
    assert construct_event(BODY, old, SECRET, tolerance_seconds=0)
