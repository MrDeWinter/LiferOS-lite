// LiferOS's MCP connection to the CRM (vite-plugins/connector/server.mjs), in the desktop suite:
//   POST /api/liferos/mcp                 AI apps on this computer (MCP, Streamable HTTP, answered as JSON)
//   POST /api/liferos/connector/<action>  LiferOS's own pages: connections, and the window that runs the calls
// The Business reaches the MCP endpoint through the connection Paperclip keeps to it (Settings → AI connections makes it).

import os from 'node:os';
import { handleMcp, handlePageAction, startConnector } from './connector/server.mjs';

const PAPERCLIP_API = `http://127.0.0.1:${Number(process.env.PAPERCLIP_PORT) || 3100}/api`;
const MCP_PATH = '/api/liferos/mcp';
const PAGE_PREFIX = '/api/liferos/connector/';
const BODY_LIMIT = 1024 * 1024;

const bare = (address) => String(address ?? '').replace(/^::ffff:/, '');

function fromThisComputer(req) {
  const address = bare(req.socket.remoteAddress);
  if (!address) return false;
  if (address === '::1' || address.startsWith('127.')) return true;
  return Object.values(os.networkInterfaces())
    .flat()
    .some((i) => i && bare(i.address) === address);
}

function sameOrigin(req) {
  try {
    return Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(Object.assign(new Error('too big'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** The Business's API (Paperclip, on this computer): its connection to LiferOS, and agents' names. */
async function paperclip(method, route, body) {
  let response;
  try {
    response = await fetch(`${PAPERCLIP_API}${route}`, {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new Error(error?.name === 'TimeoutError' ? 'The Business didn’t answer in time.' : 'The Business isn’t running. Open The Company to start it.');
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // not JSON: said by its status below
  }
  if (!response.ok) throw new Error(data?.error ?? data?.message ?? `The Business answered ${response.status}.`);
  return data;
}

export function connectorPlugin() {
  return {
    name: 'liferos-connector',
    configureServer(server) {
      startConnector({ port: server.config.server.port ?? null, paperclip });
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        if (url !== MCP_PATH && !url.startsWith(PAGE_PREFIX)) return next();
        const reply = (status, json, headers = {}) => {
          if (res.writableEnded) return;
          res.statusCode = status;
          for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
          if (json === undefined) return res.end();
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };

        // AI apps on this computer. A web page from elsewhere is refused (MCP asks servers to check Origin).
        if (url === MCP_PATH) {
          if (!fromThisComputer(req)) return reply(403, { error: 'LiferOS’s CRM connection only answers apps on this computer.' });
          if (req.headers.origin && !sameOrigin(req)) return reply(403, { error: 'LiferOS’s CRM connection doesn’t answer web pages.' });
          if (req.method !== 'POST') return reply(405, undefined, { Allow: 'POST' });
          let body;
          try {
            body = JSON.parse((await readBody(req)) || 'null');
          } catch (error) {
            return reply(error?.status === 413 ? 413 : 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That wasn’t readable JSON.' } });
          }
          const result = await handleMcp(req.headers, body);
          return reply(result.status, result.json, result.headers);
        }

        // LiferOS's own pages, on this computer.
        if (req.method !== 'POST') return reply(405, { error: 'Connections requests are sent with POST.' });
        if (!sameOrigin(req)) return reply(403, { error: 'Only LiferOS itself can manage its connections.' });
        if (!fromThisComputer(req)) return reply(403, { error: 'Connections are set up on the computer LiferOS runs on: open LiferOS there.' });
        let body;
        try {
          body = JSON.parse((await readBody(req)) || '{}');
        } catch {
          return reply(400, { error: 'The connections request wasn’t readable.' });
        }
        // A window that stops waiting (it reloads) mustn't be handed calls nobody will read.
        const gone = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) gone.abort();
        });
        const result = await handlePageAction(url.slice(PAGE_PREFIX.length), body, { signal: gone.signal });
        reply(result.status, result.json);
      });
    },
  };
}
