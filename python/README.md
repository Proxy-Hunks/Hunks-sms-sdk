# hunks-sms-virtual-numbers

Official Python SDK for the Hunks SMS virtual-numbers API: one-time numbers for SMS verification,
permanent rentals, wallet balance and signed webhooks.

- No dependencies (standard library only), Python 3.9+, typed package
- Typed errors, safe retries (never retries a purchase), timeouts
- `wait_for_code()` helper and webhook signature verification

```bash
pip install hunks-sms-virtual-numbers
```

Create an API key in your Hunks SMS dashboard and keep it server-side.

## One-time numbers

```python
from hunks_sms import HunksSMS

hunks = HunksSMS(os.environ["HUNKS_API_KEY"])

hunks.virtual_numbers.countries()
hunks.virtual_numbers.services(187)
hunks.virtual_numbers.price("wa", 187)

num = hunks.virtual_numbers.buy("wa", 187)                       # charged now
done = hunks.virtual_numbers.wait_for_code(
    num["activationId"], timeout=120, cancel_on_timeout=True)    # refund if no code
print(done["code"])
```

## Rentals

```python
listing = hunks.rentals.available("US")
rented = hunks.rentals.rent("US", listing["numbers"][0]["token"])  # token is short-lived
hunks.rentals.messages(rented["rentalId"])["items"]
hunks.rentals.set_auto_renew(rented["rentalId"], True)
```

## Balance and webhooks

```python
hunks.account.balance()                                           # {"balance": ..., "currency": "USD"}

cfg = hunks.webhook.update(webhook_url="https://example.com/hunks", enabled=True, regenerate_secret=True)
# cfg["webhookSecret"] is shown ONCE. Store it.
hunks.webhook.test()
```

Verify deliveries with the **raw** body:

```python
from hunks_sms import construct_event
event = construct_event(request.get_data(), request.headers, SECRET)   # raises WebhookSignatureError
```

Signature = hex HMAC-SHA256 of `f"{X-Webhook-Timestamp}.{raw_body}"` with your secret; deliveries older than 5 minutes are rejected (`tolerance_seconds`).

## Errors

`HunksError` (base: `.status`, `.errors`) → `AuthenticationError` (401/403), `ValidationError` (400) →
`InsufficientBalanceError`, `NotFoundError`, `RateLimitError` (`.retry_after`), `ServerError`,
`ConnectionError` → `TimeoutError`, `CodeTimeoutError`, `WebhookSignatureError`.

## Retries

GET/PATCH retry on 5xx and network errors (default 2, backoff). Any request retries on 429, honouring `Retry-After`.
`buy`, `rent` and `cancel` are **never** retried on 5xx/network errors, since a retry could charge twice.

`HunksSMS(api_key, base_url=None, timeout=30.0, max_retries=2)`. MIT licensed.
