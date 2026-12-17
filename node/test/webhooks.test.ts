import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { constructEvent, signWebhook, WebhookSignatureError } from '../src/index.js';

const secret = 'whsec_abc';
const body = JSON.stringify({ event: 'message.received', rentalId: 'r1', e164: '+1', from: 'X', body: 'code 1', receivedAt: 'now' });
const ts = String(Math.floor(Date.now() / 1000));
const good = { 'X-Webhook-Timestamp': ts, 'X-Webhook-Signature': createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex') };

test('matches the server algorithm and parses', () => {
  assert.equal(signWebhook(secret, ts, body), good['X-Webhook-Signature']);
  const ev = constructEvent(body, good, secret);
  assert.equal(ev.event, 'message.received');
});
test('header names are case-insensitive; Headers and Buffer work', () => {
  const h = new Headers(good);
  assert.equal(constructEvent(Buffer.from(body), h, secret).event, 'message.received');
  assert.equal(constructEvent(body, { 'x-webhook-timestamp': ts, 'x-webhook-signature': good['X-Webhook-Signature'] }, secret).event, 'message.received');
});
test('accepts millisecond timestamps', () => {
  const t = String(Date.now());
  const sig = signWebhook(secret, t, body);
  assert.ok(constructEvent(body, { 'X-Webhook-Timestamp': t, 'X-Webhook-Signature': sig }, secret));
});
test('rejects tampering, wrong secret, missing headers, bad hex, replay', () => {
  assert.throws(() => constructEvent(body + ' ', good, secret), WebhookSignatureError);
  assert.throws(() => constructEvent(body, good, 'other'), WebhookSignatureError);
  assert.throws(() => constructEvent(body, {}, secret), WebhookSignatureError);
  assert.throws(() => constructEvent(body, { ...good, 'X-Webhook-Signature': 'zz' }, secret), WebhookSignatureError);
  const old = String(Math.floor(Date.now() / 1000) - 3600);
  assert.throws(() => constructEvent(body, { 'X-Webhook-Timestamp': old, 'X-Webhook-Signature': signWebhook(secret, old, body) }, secret), /tolerance/);
  assert.ok(constructEvent(body, { 'X-Webhook-Timestamp': old, 'X-Webhook-Signature': signWebhook(secret, old, body) }, secret, { toleranceSeconds: 0 }));
});
