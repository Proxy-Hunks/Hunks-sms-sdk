import json
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

import hunks_sms as H
from hunks_sms import HunksSMS


class Mock:
    def __init__(self, handler):
        self.calls = []
        outer = self

        class R(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _do(self):
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else None
                from urllib.parse import urlparse, parse_qs
                u = urlparse(self.path)
                call = dict(method=self.command, path=u.path, query={k: v[0] for k, v in parse_qs(u.query).items()},
                            headers=self.headers, body=body)
                outer.calls.append(call)
                r = handler(call, len(outer.calls))
                if r.get("hang"):
                    time.sleep(1.0)
                    return
                status = r.get("status", 200)
                if "raw" in r:
                    payload = r["raw"].encode()
                elif status < 300:
                    payload = json.dumps({"status": "success", "data": r.get("data"), "errors": []}).encode()
                else:
                    payload = json.dumps({"status": "error", "data": None,
                                          "errors": r.get("errors", [{"message": "boom", "code": status}])}).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                for k, v in r.get("headers", {}).items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            do_GET = do_POST = do_PATCH = _do

        self.srv = HTTPServer(("127.0.0.1", 0), R)
        self.url = f"http://127.0.0.1:{self.srv.server_port}/api/v1/reseller"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def close(self):
        self.srv.shutdown()


@pytest.fixture
def mock():
    made = []

    def make(handler):
        m = Mock(handler)
        made.append(m)
        return m
    yield make
    for m in made:
        m.close()


def client(m, **kw):
    return HunksSMS("k_test", base_url=m.url, **kw)


def test_header_envelope_query(mock):
    m = mock(lambda c, n: {"data": {"serviceCode": "wa", "userPrice": 0.5, "available": 3}})
    p = client(m).virtual_numbers.price("wa", 187)
    assert p["userPrice"] == 0.5
    c = m.calls[0]
    assert c["headers"]["X-API-Key"] == "k_test"
    assert c["path"] == "/api/v1/reseller/virtual-numbers/price"
    assert c["query"] == {"service": "wa", "country": "187"}
    assert "hunks-sms-python" in c["headers"]["User-Agent"]


def test_list_payloads(mock):
    def h(c, n):
        if c["path"].endswith("/countries"):
            return {"data": {"countries": [{"id": 1}], "total": 1}}
        if c["path"].endswith("/services"):
            return {"data": {"services": [{"code": "wa"}], "total": 1}}
        return {"data": {"activations": [{"activationId": "a1"}], "total": 1, "limit": 20, "offset": 0}}
    m = mock(h)
    c = client(m)
    assert c.virtual_numbers.countries()[0]["id"] == 1
    assert c.virtual_numbers.services(1)[0]["code"] == "wa"
    hist = c.virtual_numbers.history(limit=20)
    assert hist["items"][0]["activationId"] == "a1"
    assert m.calls[2]["query"] == {"limit": "20"}


def test_buy_not_retried(mock):
    m = mock(lambda c, n: {"status": 500, "errors": [{"message": "Failed to buy number: x", "code": 500}]})
    with pytest.raises(H.ServerError):
        client(m).virtual_numbers.buy("wa", 187)
    assert len(m.calls) == 1
    assert m.calls[0]["body"] == {"service": "wa", "country": 187}


def test_get_retried(mock):
    m = mock(lambda c, n: {"status": 500} if n < 3 else {"data": {"balance": 4.2, "currency": "USD"}})
    assert client(m).account.balance()["balance"] == 4.2
    assert len(m.calls) == 3


def test_429_retry_after(mock):
    m = mock(lambda c, n: {"status": 429, "headers": {"Retry-After": "0.01"}, "errors": [{"message": "Too many"}]})
    with pytest.raises(H.RateLimitError) as ei:
        client(m, max_retries=1).virtual_numbers.buy("wa", 1)
    assert ei.value.retry_after == 0.01 and ei.value.status == 429
    assert len(m.calls) == 2


@pytest.mark.parametrize("status,msg,cls", [
    (401, "Invalid API key", H.AuthenticationError),
    (403, "Forbidden", H.AuthenticationError),
    (404, "No", H.NotFoundError),
    (400, "Insufficient balance", H.InsufficientBalanceError),
    (400, "Number is no longer available", H.ValidationError),
    (500, "Failed: Insufficient balance", H.InsufficientBalanceError),
])
def test_error_mapping(mock, status, msg, cls):
    m = mock(lambda c, n: {"status": status, "errors": [{"message": msg, "code": status, "customData": {"a": 1}}]})
    with pytest.raises(cls) as ei:
        client(m).rentals.rent("US", "t")
    assert ei.value.message == msg and ei.value.status == status
    assert ei.value.errors[0]["customData"] == {"a": 1}
    assert isinstance(ei.value, H.HunksError)


def test_non_json_503(mock):
    m = mock(lambda c, n: {"status": 503, "raw": "<html>H12</html>"})
    with pytest.raises(H.ServerError):
        client(m, max_retries=1).account.balance()
    assert len(m.calls) == 2


def test_timeout(mock):
    m = mock(lambda c, n: {"hang": True})
    with pytest.raises(H.TimeoutError):
        client(m, timeout=0.2, max_retries=0).account.balance()


def test_connection_refused():
    with pytest.raises(H.ConnectionError):
        HunksSMS("k", base_url="http://127.0.0.1:1/api", max_retries=0).account.balance()


def test_key_required_and_ids():
    with pytest.raises(H.HunksError):
        HunksSMS("")
    with pytest.raises(H.HunksError):
        HunksSMS("k").virtual_numbers.status("")


def test_id_encoded(mock):
    m = mock(lambda c, n: {"data": {"status": "waiting"}})
    client(m).virtual_numbers.status("a/b")
    assert m.calls[0]["path"].endswith("/status/a%2Fb")


def test_wait_for_code(mock):
    def h(c, n):
        if n < 3:
            return {"data": {"status": "waiting", "code": None}}
        return {"data": {"status": "completed", "code": "123456"}}
    m = mock(h)
    assert client(m).virtual_numbers.wait_for_code("a", interval=1, timeout=10)["code"] == "123456"
    assert len(m.calls) == 3


def test_wait_timeout_and_cancel(mock):
    def h(c, n):
        if "/cancel/" in c["path"]:
            return {"data": {"status": "cancelled", "refundAmount": 0.5}}
        return {"data": {"status": "waiting", "code": None}}
    m = mock(h)
    c = client(m)
    with pytest.raises(H.CodeTimeoutError) as ei:
        c.virtual_numbers.wait_for_code("a", interval=1, timeout=1.5)
    assert ei.value.activation_id == "a"
    assert not any("/cancel/" in x["path"] for x in m.calls)
    with pytest.raises(H.CodeTimeoutError):
        c.virtual_numbers.wait_for_code("a", interval=1, timeout=1.5, cancel_on_timeout=True)
    assert any("/cancel/" in x["path"] for x in m.calls)


def test_wait_cancelled(mock):
    m = mock(lambda c, n: {"data": {"status": "cancelled"}})
    with pytest.raises(H.HunksError, match="cancelled"):
        client(m).virtual_numbers.wait_for_code("a")


def test_rentals_and_webhook(mock):
    def h(c, n):
        p, meth = c["path"], c["method"]
        if p.endswith("/rental/available"):
            return {"data": {"numbers": [{"token": "tok"}], "total": 1, "country": "US"}}
        if meth == "POST" and p.endswith("/rental/numbers"):
            return {"data": {"rentalId": "r1"}}
        if meth == "GET" and p.endswith("/rental/numbers"):
            return {"data": {"rentals": [{"rentalId": "r1"}], "total": 1}}
        if "/rental/messages/" in p:
            return {"data": {"messages": [{"body": "hi"}], "total": 1}}
        if p.endswith("/auto-renew"):
            return {"data": {"rentalId": "r1", "autoRenew": True}}
        if p.endswith("/webhook/test"):
            return {"data": {"message": "Test event dispatched."}}
        return {"data": {"webhookUrl": "https://x.dev/h", "webhookEnabled": True, "webhookSecret": "whsec_new"}}
    m = mock(h)
    c = client(m)
    assert c.rentals.available("US", limit=5)["numbers"][0]["token"] == "tok"
    assert m.calls[0]["query"] == {"country": "US", "limit": "5"}
    assert c.rentals.rent("US", "tok")["rentalId"] == "r1"
    assert m.calls[1]["body"] == {"country": "US", "token": "tok"}
    assert c.rentals.list()["total"] == 1
    assert c.rentals.messages("r1")["items"][0]["body"] == "hi"
    assert c.rentals.set_auto_renew("r1", True)["autoRenew"] is True
    assert m.calls[4]["method"] == "PATCH" and m.calls[4]["body"] == {"autoRenew": True}
    w = c.webhook.update(webhook_url="https://x.dev/h", enabled=True, regenerate_secret=True)
    assert w["webhookSecret"] == "whsec_new"
    assert m.calls[5]["body"] == {"webhookUrl": "https://x.dev/h", "enabled": True, "regenerateSecret": True}
    c.webhook.update(webhook_url=None)
    assert m.calls[6]["body"] == {"webhookUrl": None}
    c.webhook.update(enabled=False)
    assert m.calls[7]["body"] == {"enabled": False}
    assert c.webhook.get()["webhookEnabled"] is True
    assert "dispatched" in c.webhook.test()["message"]
