import {
  AuthenticationError, ConnectionError, HunksError, InsufficientBalanceError, NotFoundError,
  RateLimitError, ServerError, TimeoutError, ValidationError, type ApiErrorItem,
} from './errors.js';
import type { ClientOptions } from './types.js';

export const DEFAULT_BASE_URL = 'https://api.hunks-sms.xyz/api/v1/reseller';
const VERSION = '0.1.0';

interface Envelope<T> {
  status: 'success' | 'error';
  data: T | null;
  errors?: ApiErrorItem[];
}

export interface RequestOpts {
  method?: 'GET' | 'POST' | 'PATCH';
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  /** Allow retrying 5xx/network errors. Off for money-moving POSTs. */
  retryUnsafe?: boolean;
  signal?: AbortSignal;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Http {
  private readonly base: string;
  private readonly key: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly f: typeof fetch;

  constructor(o: ClientOptions) {
    if (!o.apiKey || typeof o.apiKey !== 'string') throw new HunksError('apiKey is required');
    this.key = o.apiKey;
    this.base = (o.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = o.timeoutMs ?? 30_000;
    this.maxRetries = o.maxRetries ?? 2;
    this.f = o.fetch ?? globalThis.fetch;
    if (!this.f) throw new HunksError('No global fetch found. Use Node 18+ or pass { fetch }.');
  }

  async request<T>(path: string, opts: RequestOpts = {}): Promise<T> {
    const method = opts.method ?? 'GET';
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const idempotent = method !== 'POST' || opts.retryUnsafe === true;

    let attempt = 0;
    for (;;) {
      try {
        return await this.once<T>(url, method, opts);
      } catch (err) {
        const retryAfter = err instanceof RateLimitError ? err.retryAfterMs : undefined;
        const retriable =
          err instanceof RateLimitError ||
          (idempotent && (err instanceof ServerError || err instanceof ConnectionError));
        if (!retriable || attempt >= this.maxRetries || opts.signal?.aborted) throw err;
        const backoff = retryAfter ?? Math.min(500 * 2 ** attempt, 8000) * (0.75 + Math.random() * 0.5);
        attempt++;
        await sleep(backoff);
      }
    }
  }

  private async once<T>(url: URL, method: string, o: RequestOpts): Promise<T> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(new Error('timeout')), this.timeoutMs);
    o.signal?.addEventListener('abort', () => ctl.abort(o.signal?.reason), { once: true });
    let res: Response;
    try {
      res = await this.f(url, {
        method,
        headers: {
          'X-API-Key': this.key,
          Accept: 'application/json',
          'User-Agent': `hunks-sms-node/${VERSION}`,
          ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
        signal: ctl.signal,
      });
    } catch (e) {
      if (o.signal?.aborted) throw e;
      if (ctl.signal.aborted) throw new TimeoutError(`Request timed out after ${this.timeoutMs}ms`, { cause: e });
      throw new ConnectionError(`Could not reach Hunks SMS: ${(e as Error).message}`, { cause: e });
    } finally {
      clearTimeout(timer);
    }

    let env: Envelope<T> | undefined;
    const text = await res.text();
    try { env = text ? (JSON.parse(text) as Envelope<T>) : undefined; } catch { /* non-JSON (proxy error page) */ }

    if (res.ok && env?.status === 'success') return env.data as T;

    const errors = env?.errors ?? [];
    const message = errors[0]?.message ?? `HTTP ${res.status}`;
    const base = { status: res.status, errors };
    if (res.status === 401 || res.status === 403) throw new AuthenticationError(message, base);
    if (res.status === 404) throw new NotFoundError(message, base);
    if (res.status === 429) {
      const ra = Number(res.headers.get('retry-after'));
      throw new RateLimitError(message, { ...base, retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined });
    }
    if (res.status === 402 || /insufficient balance/i.test(message)) throw new InsufficientBalanceError(message, base);
    if (res.status >= 400 && res.status < 500) throw new ValidationError(message, base);
    // The live API returns 500 for some client-side failures (e.g. "no numbers available"): surface the text.
    if (/insufficient balance/i.test(message)) throw new InsufficientBalanceError(message, base);
    throw new ServerError(message, base);
  }
}
