// Inference-only bridge for Llama App's origin-restricted agent server.
// Start with: npm run letter:connect
import http from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const origin = 'https://tech-b.munusshih.com';
const upstream = 'http://127.0.0.1:9931';
const port = 8080;
const routes = new Map([
  ['/v1/models', 'GET'],
  ['/v1/chat/completions', 'POST'],
]);

const server = http.createServer(async (request, response) => {
  const reply = (status, message) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: { message } }));
  };
  if (request.headers.origin && request.headers.origin !== origin) return reply(403, 'This bridge only allows the Tech B course site.');
  if (request.headers.origin) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
  }
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  const method = routes.get(path);
  if (!method) return reply(404, 'Only model discovery and chat completions are available.');
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'Access-Control-Allow-Methods': method + ', OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
    });
    return response.end();
  }
  if (request.method !== method) return reply(405, 'Unsupported method.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  response.on('close', () => { if (!response.writableFinished) controller.abort(); });
  try {
    let body;
    if (method === 'POST') {
      if (!request.headers['content-type']?.startsWith('application/json')) return reply(415, 'Use JSON.');
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 150000) return reply(413, 'Request too large.');
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks).toString();
      const input = JSON.parse(body);
      if (typeof input.model !== 'string' || !Array.isArray(input.messages)) return reply(400, 'A model and messages are required.');
    }
    // No browser Origin, cookies, or agent/tool endpoints are forwarded.
    const result = await fetch(upstream + path, {
      method,
      ...(body ? { body, headers: { 'Content-Type': 'application/json' } } : {}),
      signal: controller.signal,
    });
    response.writeHead(result.status, {
      'Content-Type': result.headers.get('content-type') || 'application/json',
      'Cache-Control': 'no-store',
    });
    if (result.body) await pipeline(Readable.fromWeb(result.body), response);
    else response.end();
  } catch (error) {
    if (response.destroyed) return;
    if (!response.headersSent) reply(502, 'Could not reach Llama App. Keep its local server running on port 9931.');
    else response.destroy(error);
  } finally { clearTimeout(timeout); }
});

server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => {
  console.log(`Local AI bridge: http://127.0.0.1:${port}`);
  console.log(`Allowed website: ${origin}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  server.close(); server.closeAllConnections();
});
