# @hunks-sms/virtual-numbers

Official Node.js / TypeScript SDK for the Hunks SMS virtual-numbers API.
One-time numbers for SMS verification, permanent rentals, wallet balance and signed webhooks.

- Zero runtime dependencies, Node 18+, ESM and CJS, full types
- Typed errors, safe retries (never retries a purchase), timeouts
- `waitForCode()` helper and webhook signature verification

```bash
npm install @hunks-sms/virtual-numbers
```

Create an API key in your Hunks SMS dashboard and keep it server-side. Never ship it in a browser or mobile app.

## One-time numbers

```ts
import { HunksSMS } from '@hunks-sms/virtual-numbers';

const hunks = new HunksSMS({ apiKey: process.env.HUNKS_API_KEY! });

const countries = await hunks.virtualNumbers.countries();
const services  = await hunks.virtualNumbers.services(187);
const price     = await hunks.virtualNumbers.price('wa', 187);

const num  = await hunks.virtualNumbers.buy('wa', 187);          // charged now
const done = await hunks.virtualNumbers.waitForCode(num.activationId, {
  timeoutMs: 120_000,
  cancelOnTimeout: true,                                          // refund if no code
});
console.log(done.code);
```

## Rentals

```ts
const { numbers } = await hunks.rentals.available('US');
const rented = await hunks.rentals.rent('US', numbers[0].token);  // token is short-lived
const { items } = await hunks.rentals.messages(rented.rentalId);
await hunks.rentals.setAutoRenew(rented.rentalId, true);
```

## Balance and webhooks

```ts
await hunks.account.balance();                                    // { balance, currency: 'USD' }

const cfg = await hunks.webhook.update({ webhookUrl: 'https://example.com/hunks', enabled: true, regenerateSecret: true });
// cfg.webhookSecret is shown ONCE. Store it.
await hunks.webhook.test();
```

Verify deliveries with the **raw** body:

```ts
import { constructEvent } from '@hunks-sms/virtual-numbers';
const event = constructEvent(rawBody, req.headers, process.env.HUNKS_WEBHOOK_SECRET!); // throws WebhookSignatureError
```

Signature = hex HMAC-SHA256 of `` `${X-Webhook-Timestamp}.${rawBody}` `` with your secret; deliveries older than 5 minutes are rejected (configurable).

## Errors

| Class | When |
|---|---|
| `AuthenticationError` | 401/403, bad or disabled key |
| `ValidationError` | 400, bad input or a business rule (expired listing) |
| `InsufficientBalanceError` | wallet too low (subclass of `ValidationError`) |
| `NotFoundError` | 404 |
| `RateLimitError` | 429; has `retryAfterMs` |
| `ServerError` | 5xx |
| `ConnectionError` / `TimeoutError` | no response |
| `CodeTimeoutError` | `waitForCode` ran out of time |

All extend `HunksError` (`status`, `errors[]`).

## Retries

`GET`/`PATCH` retry on 5xx and network errors (default 2, exponential backoff). Any request retries on 429, honouring `Retry-After`. `buy`, `rent` and `cancel` are **never** retried on 5xx/network errors, because a retry could charge twice.

## Options

`new HunksSMS({ apiKey, baseUrl?, timeoutMs? = 30000, maxRetries? = 2, fetch? })`

MIT licensed.
