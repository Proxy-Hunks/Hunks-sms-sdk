# Backend findings (apiServer.js and mobileRoutes.js)

Found while building the SDKs against your live code. Ordered by urgency. None of this is in the SDK repos; keep this file private.

## Do today

1. **Rotate the Cryptomus API key and merchant ID.** Real values are hardcoded as defaults at the top of `mobileRoutes.js` (lines 5-6 in the newest file). Anyone who has seen that file (including every zip you have shared) has them. Rotate in the Cryptomus dashboard, set them only as Heroku config vars, and delete the fallback defaults so the server refuses to start without them.
2. **Rotate the Geonix API key.** A real default is hardcoded at `apiServer.js` line 23 (`GEONIX_API_KEY`). Same fix.
3. Before open-sourcing anything, search the whole repo history for these strings. The SDKs contain no secrets, but your server repo must stay private.

## Money safety (double-spend and lost money)

4. **`virtual-numbers/buy` and ISP `create-order` read the wallet, then write the new balance, with no transaction.** Two simultaneous requests can both pass the balance check and both spend the same money. Wrap read, check and debit in one Firestore transaction, as `purchaseRentalNumberForUser` already does.
5. **Failures after the debit do not always refund** in the buy and create-order paths. Anything that throws after the wallet is charged should refund in the same code path and write a ledger row.
6. **`create-order` waits 60 seconds inside the request.** Heroku cuts requests at 30 seconds (H12), so the client sees an error after being charged. Return an order id immediately and let the client poll.
7. **Rental purchase has no idempotency.** A client retry after a timeout can rent twice. Accept an `Idempotency-Key` header, store it per key for 24h, and replay the first result. (The SDKs deliberately never retry `buy`/`rent`/`cancel` for this reason; with this in place they could.)
8. **Auto-renew via API skips the $5 minimum-wallet rule** that the mobile route enforces. Apply the same check.

## API keys

9. **Keys are stored in plaintext as Firestore document ids**, the first 15 characters are logged on every request, and the full key is written into every `apiLogs` row. Store only a SHA-256 hash, look up by hash (keep a legacy fallback and migrate old keys), show the key once at creation, and log a short prefix only.
10. **The limiter runs before key validation.** Random keys each get their own bucket, and each bad key costs a Firestore read plus an `errors` write. Validate against a cheap in-memory negative cache first, and rate-limit unknown keys by IP.
11. **Rate limit is 100 requests per hour per key; you chose 300 per minute.** Change `apiLimiter` to a 60-second window with max 300, keep `pollLimiter` at 30/min for messages. Return `Retry-After` on 429 (the SDKs honour it).

## Reliability

12. **Rental listing tokens live in an in-memory Map** (`numberReservations`). With more than one dyno, or after a restart, a valid token fails with "expired". Use signed stateless tokens (HMAC of country, number id, price and expiry) or Firestore with a TTL.
13. **`rental/messages` calls Numbay live on every poll.** Read the stored `rentalMessages` instead (your inbound webhook already fills it), so polling is cheap and works if Numbay is down.
14. **Some client mistakes return HTTP 500** (for example "no numbers available"). Map known business errors to 400/409/402 so clients can tell them apart. The SDKs already detect "Insufficient balance" in either case.

## Security and cookies (your planned work)

15. `/session-login` sets the cookie with `sameSite: 'none'`. If the site and API share a parent domain, use `lax` (or `strict`) and a CSRF token on state-changing routes; keep `httpOnly` and `secure`.
16. Webhook signature is a plain HMAC over `timestamp.body`. The SDKs add a 5-minute replay window, so make sure every retry attempt is re-signed with a fresh timestamp, otherwise retries after 5 minutes will be rejected by SDK users.

## Not verified

Numbay response shapes and whether Numbay supports client idempotency keys; country/service item field names (the SDK types them loosely); the real behaviour of any of the above on your deployed Heroku app.
