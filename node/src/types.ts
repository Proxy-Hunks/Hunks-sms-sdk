export interface Country {
  [k: string]: unknown;
  id?: number;
  name?: string;
}
export interface Service {
  [k: string]: unknown;
  code?: string;
  name?: string;
}
export interface ServicePrice {
  serviceCode: string;
  countryId: number;
  /** Price in USD you will be charged. */
  userPrice: number;
  /** How many numbers are in stock. */
  available: number;
  currency: 'USD';
}
export interface PurchasedNumber {
  activationId: string;
  phoneNumber: string;
  price: number;
  /** Wallet balance after the purchase, USD. */
  balance: number;
  canGetAnotherSms: boolean;
  expiresIn: string;
  status: 'active';
  currency: 'USD';
}
export type ActivationState = 'waiting' | 'completed';
export interface ActivationStatus {
  activationId: string;
  status: ActivationState | 'cancelled' | 'expired' | string;
  code: string | null;
  fullText: string | null;
  verificationType: string | null;
  phoneNumber: string;
}
export interface CancelResult {
  activationId: string;
  status: 'cancelled';
  refundAmount: number;
  balance: number;
  currency: 'USD';
}
export interface Activation {
  activationId: string;
  phoneNumber: string;
  serviceCode: string;
  countryId: number;
  price: number;
  status: string;
  code: string | null;
  verificationType: string | null;
  canGetAnotherSms: boolean;
  refunded: boolean;
  source: string;
  createdAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
}
export interface Page<T> {
  items: T[];
  total: number;
}
export interface RentalListing {
  /** Masked number, e.g. +1 (415) ***-**23. */
  e164: string;
  /** Opaque, short-lived token: pass it to `rentals.rent`. */
  token: string;
  monthlyPrice: number;
  currency: string;
}
export interface RentalAvailability {
  numbers: RentalListing[];
  total: number;
  country: string;
}
export interface Rental {
  rentalId: string;
  e164: string;
  country: string;
  status: string;
  autoRenew: boolean;
  monthlyPrice: number;
  createdAt: string | null;
  expiresAt: string | null;
}
export interface RentedNumber {
  rentalId: string;
  e164: string;
  monthlyPrice: number;
  currency: string;
}
export interface RentalMessage {
  [k: string]: unknown;
}
export interface Balance {
  balance: number;
  currency: 'USD';
}
export interface WebhookConfig {
  webhookUrl: string | null;
  webhookEnabled: boolean;
  /** Masked unless it was just generated. */
  webhookSecret: string | null;
  hasSecret?: boolean;
}
export interface WebhookUpdate {
  /** https URL, or null to remove. */
  webhookUrl?: string | null;
  enabled?: boolean;
  /** Issue a new signing secret. It is returned once, in this call's response. */
  regenerateSecret?: boolean;
}

export type WebhookEvent =
  | { event: 'message.received'; rentalId: string; e164: string; from: string; body: string; receivedAt: string }
  | { event: 'webhook.test'; message: string; sentAt: string }
  | { event: string; [k: string]: unknown };

export interface ClientOptions {
  apiKey: string;
  /** Defaults to the production reseller API. */
  baseUrl?: string;
  /** Per-request timeout. Default 30000. */
  timeoutMs?: number;
  /** Retries for safe requests (GET, PATCH) and for 429. Default 2. */
  maxRetries?: number;
  /** Bring your own fetch (tests, proxies). */
  fetch?: typeof fetch;
}
