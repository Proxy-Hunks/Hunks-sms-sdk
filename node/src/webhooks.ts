import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebhookSignatureError } from './errors.js';
import type { WebhookEvent } from './types.js';

type HeaderBag = Record<string, string | string[] | undefined> | Headers;

function header(h: HeaderBag, name: string): string | undefined {
  if (typeof Headers !== 'undefined' && h instanceof Headers) return h.get(name) ?? undefined;
  const bag = h as Record<string, string | string[] | undefined>;
  const key = Object.keys(bag).find((k) => k.toLowerCase() === name.toLowerCase());
  const v = key ? bag[key] : undefined;
  return Array.isArray(v) ? v[0] : v;
}

/** Hex HMAC-SHA256 of `${timestamp}.${rawBody}`, the scheme Hunks SMS uses. */
export function sign(secret: string, timestamp: string | number, rawBody: string | Buffer): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody.toString()}`).digest('hex');
}

/**
 * Verify a webhook and return the parsed event. Pass the RAW request body
 * (not re-serialised JSON) and the request headers. Throws WebhookSignatureError.
 */
export function constructEvent(
  rawBody: string | Buffer,
  headers: HeaderBag,
  secret: string,
  opts: { toleranceSeconds?: number; now?: () => number } = {},
): WebhookEvent {
  const tolerance = opts.toleranceSeconds ?? 300;
  const ts = header(headers, 'x-webhook-timestamp');
  const sig = header(headers, 'x-webhook-signature');
  if (!ts || !sig) throw new WebhookSignatureError('Missing X-Webhook-Timestamp or X-Webhook-Signature header');

  const expected = Buffer.from(sign(secret, ts, rawBody), 'hex');
  const given = Buffer.from(sig, 'hex');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new WebhookSignatureError('Webhook signature does not match');
  }

  // Timestamp may be seconds or milliseconds; accept either.
  const n = Number(ts);
  if (Number.isFinite(n) && tolerance > 0) {
    const tsMs = n < 1e12 ? n * 1000 : n;
    const nowMs = (opts.now ?? Date.now)();
    if (Math.abs(nowMs - tsMs) > tolerance * 1000) {
      throw new WebhookSignatureError('Webhook timestamp is outside the tolerance window (possible replay)');
    }
  }
  try {
    return JSON.parse(rawBody.toString()) as WebhookEvent;
  } catch (e) {
    throw new WebhookSignatureError('Webhook body is not valid JSON', { cause: e });
  }
}
