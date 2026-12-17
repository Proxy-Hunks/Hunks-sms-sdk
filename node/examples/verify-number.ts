import { HunksSMS } from '../src/index.js';

const hunks = new HunksSMS({ apiKey: process.env.HUNKS_API_KEY! });

const price = await hunks.virtualNumbers.price('wa', 187);
if (price.available === 0) throw new Error('Out of stock');
console.log(`WhatsApp costs $${price.userPrice}`);

const num = await hunks.virtualNumbers.buy('wa', 187);
console.log('Use this number:', num.phoneNumber);

try {
  const done = await hunks.virtualNumbers.waitForCode(num.activationId, { timeoutMs: 120_000, cancelOnTimeout: true });
  console.log('Code:', done.code);
} catch (e) {
  console.log('No code, activation cancelled and refunded.', e);
}
