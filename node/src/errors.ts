export interface ApiErrorItem {
  message: string;
  code?: number;
  customData?: unknown;
}

/** Base class for every error thrown by the SDK. */
export class HunksError extends Error {
  readonly status?: number;
  readonly errors: ApiErrorItem[];
  constructor(message: string, opts: { status?: number; errors?: ApiErrorItem[]; cause?: unknown } = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = new.target.name;
    this.status = opts.status;
    this.errors = opts.errors ?? [];
  }
}

/** 401 / 403: the API key is missing, wrong or disabled. */
export class AuthenticationError extends HunksError {}
/** 400: bad parameters, or a business rule (expired listing, unavailable number). */
export class ValidationError extends HunksError {}
/** The wallet cannot cover the purchase. */
export class InsufficientBalanceError extends ValidationError {}
/** 404. */
export class NotFoundError extends HunksError {}
/** 429. `retryAfterMs` is set when the server sent a Retry-After header. */
export class RateLimitError extends HunksError {
  readonly retryAfterMs?: number;
  constructor(message: string, opts: ConstructorParameters<typeof HunksError>[1] & { retryAfterMs?: number } = {}) {
    super(message, opts);
    this.retryAfterMs = opts.retryAfterMs;
  }
}
/** 5xx from the API. */
export class ServerError extends HunksError {}
/** The request never got a response (DNS, TLS, reset). */
export class ConnectionError extends HunksError {}
/** The request exceeded `timeoutMs`. */
export class TimeoutError extends ConnectionError {}
/** `waitForCode` ran out of time. The activation is still open; cancel it to get a refund. */
export class CodeTimeoutError extends HunksError {
  readonly activationId: string;
  constructor(activationId: string, waitedMs: number) {
    super(`No code arrived for activation ${activationId} within ${Math.round(waitedMs / 1000)}s`);
    this.activationId = activationId;
  }
}
/** A webhook signature did not verify. */
export class WebhookSignatureError extends HunksError {}
