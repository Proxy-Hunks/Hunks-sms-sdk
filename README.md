# Hunks SMS SDKs

Open-source SDKs for the Hunks SMS virtual-numbers API (one-time verification numbers, rentals, balance, webhooks).

| Language | Package | Folder |
|---|---|---|
| Node.js / TypeScript | `@hunks-sms/virtual-numbers` | [`node/`](node) |
| Python | `hunks-sms-virtual-numbers` | [`python/`](python) |

Both target the live reseller API described in [`openapi.yaml`](openapi.yaml). Auth is the `X-API-Key` header; every response is `{status, data, errors[]}`.

Design rules shared by both SDKs: zero runtime dependencies, typed errors, no automatic retry of anything that spends money, `wait_for_code` helper, webhook signature verification.

Before publishing: confirm the npm scope `@hunks-sms`, the PyPI name and the GitHub org are yours; keep your server code and `.env` out of these repos.

MIT licensed.
