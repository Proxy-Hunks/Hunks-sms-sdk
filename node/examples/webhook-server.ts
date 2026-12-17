import express from 'express';
import { constructEvent } from '../src/index.js';

const app = express();
// IMPORTANT: verify against the raw body, not parsed JSON.
app.post('/hunks', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = constructEvent(req.body, req.headers, process.env.HUNKS_WEBHOOK_SECRET!);
    if (event.event === 'message.received') console.log('SMS:', (event as any).body);
    res.sendStatus(200);
  } catch {
    res.sendStatus(400);
  }
});
app.listen(3000);
