import { CodeTimeoutError, HunksError } from './errors.js';
import { Http } from './http.js';
import type {
  Activation, ActivationStatus, Balance, CancelResult, ClientOptions, Country, Page, PurchasedNumber,
  Rental, RentalAvailability, RentalMessage, RentedNumber, Service, ServicePrice, WebhookConfig, WebhookUpdate,
} from './types.js';

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true });
  });

const id = (v: string | number, what: string) => {
  const s = String(v ?? '').trim();
  if (!s) throw new HunksError(`${what} is required`);
  return encodeURIComponent(s);
};

class VirtualNumbers {
  constructor(private readonly http: Http) {}

  /** Countries that currently have stock. */
  async countries(): Promise<Country[]> {
    return (await this.http.request<{ countries: Country[] }>('/virtual-numbers/countries')).countries;
  }
  /** Services (WhatsApp, Telegram, ...) available in a country. */
  async services(country: number | string): Promise<Service[]> {
    return (await this.http.request<{ services: Service[] }>('/virtual-numbers/services', { query: { country } })).services;
  }
  /** Price and stock for one service in one country. */
  price(service: string, country: number | string): Promise<ServicePrice> {
    return this.http.request('/virtual-numbers/price', { query: { service, country } });
  }
  /** Buy a one-time number. Charged immediately; cancel within the window for a refund if no code arrives. Never auto-retried. */
  buy(service: string, country: number | string): Promise<PurchasedNumber> {
    return this.http.request('/virtual-numbers/buy', { method: 'POST', body: { service, country } });
  }
  status(activationId: string): Promise<ActivationStatus> {
    return this.http.request(`/virtual-numbers/status/${id(activationId, 'activationId')}`);
  }
  /** Cancel and refund an activation that has not received a code. */
  cancel(activationId: string): Promise<CancelResult> {
    return this.http.request(`/virtual-numbers/cancel/${id(activationId, 'activationId')}`, { method: 'POST', body: {}, retryUnsafe: false });
  }
  async history(opts: { limit?: number; offset?: number } = {}): Promise<Page<Activation> & { limit: number; offset: number }> {
    const d = await this.http.request<{ activations: Activation[]; total: number; limit: number; offset: number }>(
      '/virtual-numbers/history', { query: { limit: opts.limit, offset: opts.offset } });
    return { items: d.activations, total: d.total, limit: d.limit, offset: d.offset };
  }

  /**
   * Poll until the code arrives. Resolves with the completed status.
   * On timeout throws CodeTimeoutError (activation stays open; call `cancel` to refund)
   * unless `cancelOnTimeout` is true, in which case it cancels for you first.
   */
  async waitForCode(
    activationId: string,
    opts: { timeoutMs?: number; intervalMs?: number; cancelOnTimeout?: boolean; signal?: AbortSignal } = {},
  ): Promise<ActivationStatus> {
    const timeout = opts.timeoutMs ?? 120_000;
    const interval = Math.max(opts.intervalMs ?? 3_000, 1_000);
    const started = Date.now();
    for (;;) {
      const s = await this.status(activationId);
      if (s.status === 'completed' && s.code) return s;
      if (s.status === 'cancelled' || s.status === 'expired') {
        throw new HunksError(`Activation ${activationId} is ${s.status}`);
      }
      if (Date.now() - started + interval > timeout) {
        if (opts.cancelOnTimeout) await this.cancel(activationId).catch(() => undefined);
        throw new CodeTimeoutError(activationId, Date.now() - started);
      }
      await sleep(interval, opts.signal);
    }
  }
}

class Rentals {
  constructor(private readonly http: Http) {}

  /** Listings for a country (numbers are masked; each has a short-lived `token`). */
  available(country: string, opts: { limit?: number } = {}): Promise<RentalAvailability> {
    return this.http.request('/rental/available', { query: { country, limit: opts.limit } });
  }
  /** Rent a listed number with its token. Charged immediately. Never auto-retried. */
  rent(country: string, token: string): Promise<RentedNumber> {
    return this.http.request('/rental/numbers', { method: 'POST', body: { country, token } });
  }
  async list(): Promise<Page<Rental>> {
    const d = await this.http.request<{ rentals: Rental[]; total: number }>('/rental/numbers');
    return { items: d.rentals, total: d.total };
  }
  /** Inbound SMS for a rented number. The server allows 30 polls/min per key here. */
  async messages(rentalId: string): Promise<Page<RentalMessage>> {
    const d = await this.http.request<{ messages: RentalMessage[]; total: number }>(`/rental/messages/${id(rentalId, 'rentalId')}`);
    return { items: d.messages, total: d.total };
  }
  setAutoRenew(rentalId: string, autoRenew: boolean): Promise<{ rentalId: string; autoRenew: boolean }> {
    return this.http.request(`/rental/numbers/${id(rentalId, 'rentalId')}/auto-renew`, { method: 'PATCH', body: { autoRenew } });
  }
}

class Account {
  constructor(private readonly http: Http) {}
  balance(): Promise<Balance> {
    return this.http.request('/balance');
  }
}

class Webhook {
  constructor(private readonly http: Http) {}
  get(): Promise<WebhookConfig> {
    return this.http.request('/webhook');
  }
  /** Set URL / enable / rotate the secret. A new secret is only ever returned in this response. */
  update(u: WebhookUpdate): Promise<WebhookConfig> {
    return this.http.request('/webhook', { method: 'PATCH', body: u });
  }
  /** Send a `webhook.test` event to your endpoint. */
  test(): Promise<{ message: string }> {
    return this.http.request('/webhook/test', { method: 'POST', body: {} });
  }
}

export class HunksSMS {
  readonly virtualNumbers: VirtualNumbers;
  readonly rentals: Rentals;
  readonly account: Account;
  readonly webhook: Webhook;
  constructor(options: ClientOptions) {
    const http = new Http(options);
    this.virtualNumbers = new VirtualNumbers(http);
    this.rentals = new Rentals(http);
    this.account = new Account(http);
    this.webhook = new Webhook(http);
  }
}
