from __future__ import annotations

import time
import urllib.parse
from typing import Any, Dict, List, Optional

from . import errors as E
from ._http import Http


def _id(v: Any, what: str) -> str:
    s = str(v if v is not None else "").strip()
    if not s:
        raise E.HunksError(f"{what} is required")
    return urllib.parse.quote(s, safe="")


class VirtualNumbers:
    def __init__(self, http: Http):
        self._h = http

    def countries(self) -> List[dict]:
        """Countries that currently have stock."""
        return self._h.request("/virtual-numbers/countries")["countries"]

    def services(self, country: Any) -> List[dict]:
        """Services (WhatsApp, Telegram, ...) available in a country."""
        return self._h.request("/virtual-numbers/services", query={"country": country})["services"]

    def price(self, service: str, country: Any) -> dict:
        """Price (``userPrice``, USD) and stock (``available``)."""
        return self._h.request("/virtual-numbers/price", query={"service": service, "country": country})

    def buy(self, service: str, country: Any) -> dict:
        """Buy a one-time number. Charged immediately. Never auto-retried."""
        return self._h.request("/virtual-numbers/buy", method="POST", body={"service": service, "country": country})

    def status(self, activation_id: str) -> dict:
        return self._h.request(f"/virtual-numbers/status/{_id(activation_id, 'activation_id')}")

    def cancel(self, activation_id: str) -> dict:
        """Cancel and refund an activation that has not received a code."""
        return self._h.request(f"/virtual-numbers/cancel/{_id(activation_id, 'activation_id')}", method="POST", body={})

    def history(self, limit: Optional[int] = None, offset: Optional[int] = None) -> Dict[str, Any]:
        d = self._h.request("/virtual-numbers/history", query={"limit": limit, "offset": offset})
        return {"items": d["activations"], "total": d["total"], "limit": d["limit"], "offset": d["offset"]}

    def wait_for_code(self, activation_id: str, *, timeout: float = 120.0, interval: float = 3.0,
                      cancel_on_timeout: bool = False) -> dict:
        """Poll until the code arrives and return the completed status.

        On timeout raises CodeTimeoutError (the activation stays open) unless
        ``cancel_on_timeout`` is true, in which case it is cancelled (refunded) first.
        """
        interval = max(interval, 1.0)
        started = time.monotonic()
        while True:
            s = self.status(activation_id)
            if s.get("status") == "completed" and s.get("code"):
                return s
            if s.get("status") in ("cancelled", "expired"):
                raise E.HunksError(f"Activation {activation_id} is {s['status']}")
            waited = time.monotonic() - started
            if waited + interval > timeout:
                if cancel_on_timeout:
                    try:
                        self.cancel(activation_id)
                    except E.HunksError:
                        pass
                raise E.CodeTimeoutError(activation_id, waited)
            time.sleep(interval)


class Rentals:
    def __init__(self, http: Http):
        self._h = http

    def available(self, country: str, limit: Optional[int] = None) -> dict:
        """Listings (masked numbers, each with a short-lived ``token``)."""
        return self._h.request("/rental/available", query={"country": country, "limit": limit})

    def rent(self, country: str, token: str) -> dict:
        """Rent a listed number. Charged immediately. Never auto-retried."""
        return self._h.request("/rental/numbers", method="POST", body={"country": country, "token": token})

    def list(self) -> Dict[str, Any]:
        d = self._h.request("/rental/numbers")
        return {"items": d["rentals"], "total": d["total"]}

    def messages(self, rental_id: str) -> Dict[str, Any]:
        """Inbound SMS. The server allows 30 polls/min per key."""
        d = self._h.request(f"/rental/messages/{_id(rental_id, 'rental_id')}")
        return {"items": d["messages"], "total": d["total"]}

    def set_auto_renew(self, rental_id: str, auto_renew: bool) -> dict:
        return self._h.request(f"/rental/numbers/{_id(rental_id, 'rental_id')}/auto-renew",
                               method="PATCH", body={"autoRenew": bool(auto_renew)})


class Account:
    def __init__(self, http: Http):
        self._h = http

    def balance(self) -> dict:
        return self._h.request("/balance")


class Webhook:
    def __init__(self, http: Http):
        self._h = http

    def get(self) -> dict:
        return self._h.request("/webhook")

    def update(self, *, webhook_url: Any = ..., enabled: Optional[bool] = None,
               regenerate_secret: Optional[bool] = None) -> dict:
        """Omit an argument to leave it unchanged; ``webhook_url=None`` removes the URL.
        A new secret is returned only in this response."""
        body: Dict[str, Any] = {}
        if webhook_url is not ...:
            body["webhookUrl"] = webhook_url
        if enabled is not None:
            body["enabled"] = enabled
        if regenerate_secret is not None:
            body["regenerateSecret"] = regenerate_secret
        return self._h.request("/webhook", method="PATCH", body=body)

    def test(self) -> dict:
        return self._h.request("/webhook/test", method="POST", body={})


class HunksSMS:
    def __init__(self, api_key: str, *, base_url: Optional[str] = None, timeout: float = 30.0, max_retries: int = 2):
        http = Http(api_key, base_url, timeout, max_retries)
        self.virtual_numbers = VirtualNumbers(http)
        self.rentals = Rentals(http)
        self.account = Account(http)
        self.webhook = Webhook(http)
