import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

export const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
export const stateFile = fileURLToPath(new URL('../.runtime/service.json', import.meta.url));
export const controlHost = '127.0.0.1';
export const controlPath = '/acm-service';
export const instanceId = token => createHash('sha256').update(token).digest('hex');
export const validPort = port => Number.isInteger(port) && port > 0 && port <= 65535;

export function readServiceState() {
  try {
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    if (state && typeof state.token === 'string' && /^[a-f0-9]{64}$/.test(state.token) &&
        validPort(state.controlPort)) return state;
    return null;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

export function createServiceControl(token, shutdown) {
  const id = instanceId(token);
  const control = createServer(async (req, res) => {
    if (req.url !== controlPath) {
      res.writeHead(404).end();
      return;
    }
    const headers = { 'X-ACM-Instance': id, 'Cache-Control': 'no-store' };
    if (req.method === 'HEAD') {
      res.writeHead(204, headers).end();
      return;
    }
    if (req.method !== 'POST' || req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(403).end();
      return;
    }
    try {
      await shutdown();
      res.writeHead(204, headers).end();
      control.close();
    } catch (error) {
      console.error(error);
      res.writeHead(500).end();
    }
  });
  return control;
}
