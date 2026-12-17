from __future__ import annotations

from typing import List, Optional


class HunksError(Exception):
    """Base class for every error raised by the SDK."""

    def __init__(self, message: str, status: Optional[int] = None, errors: Optional[List[dict]] = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.errors: List[dict] = errors or []


class AuthenticationError(HunksError):
    """401/403: API key missing, wrong or disabled."""


class ValidationError(HunksError):
    """400: bad parameters or a business rule (expired listing, unavailable number)."""


class InsufficientBalanceError(ValidationError):
    """The wallet cannot cover the purchase."""


class NotFoundError(HunksError):
    """404."""


class RateLimitError(HunksError):
    """429. ``retry_after`` is seconds, when the server sent Retry-After."""

    def __init__(self, message: str, status: Optional[int] = 429, errors: Optional[List[dict]] = None,
                 retry_after: Optional[float] = None):
        super().__init__(message, status, errors)
        self.retry_after = retry_after


class ServerError(HunksError):
    """5xx."""


class ConnectionError(HunksError):  # noqa: A001 - intentional, mirrors the Node SDK
    """No response (DNS, TLS, reset)."""


class TimeoutError(ConnectionError):  # noqa: A001
    """Request exceeded the timeout."""


class CodeTimeoutError(HunksError):
    """``wait_for_code`` ran out of time; the activation is still open (cancel it to refund)."""

    def __init__(self, activation_id: str, waited: float):
        super().__init__(f"No code arrived for activation {activation_id} within {round(waited)}s")
        self.activation_id = activation_id


class WebhookSignatureError(HunksError):
    """A webhook signature did not verify."""



