import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Call { method: string; path: string; query: URLSearchParams; headers: http.IncomingHttpHeaders; body: any }
export type Handler = (c: Call, n: number) => { status?: number; data?: unknown; errors?: any[]; headers?: Record<string, string>; raw?: string; hang?: boolean };

export async function mock(handler: Handler) {
  const calls: Call[] = [];
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      const u = new URL(req.url!, 'http://x');
      const call: Call = { method: req.method!, path: u.pathname, query: u.searchParams, headers: req.headers, body: b ? JSON.parse(b) : undefined };
      calls.push(call);
      const r = handler(call, calls.length);
      if (r.hang) return;
      const status = r.status ?? 200;
      res.writeHead(status, { 'content-type': 'application/json', ...(r.headers ?? {}) });
      res.end(r.raw ?? JSON.stringify(status < 300
        ? { status: 'success', data: r.data, errors: [] }
        : { status: 'error', data: null, errors: r.errors ?? [{ message: 'boom', code: status, customData: null }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/reseller`;
  return { baseUrl, calls, close: () => { server.closeAllConnections(); server.close(); } };
}
