import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, existsSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { controlHost, controlPath, instanceId, readServiceState, runtime, stateFile, validPort } from './service-control.mjs';

import { promptBackendHash } from './password.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const logPath = join(runtime, 'server.log');

function controlRequest(state, method) {
  return new Promise((resolve, reject) => {
    const stopping = method === 'POST';
    const req = request({
      host: controlHost, port: state.controlPort, path: controlPath, method, agent: false,
      headers: stopping ? { Authorization: `Bearer ${state.token}` } : {},
      signal: AbortSignal.timeout(stopping ? 10000 : 1500),
    }, res => {
      res.resume();
      resolve(res.statusCode === 204 && res.headers['x-acm-instance'] === instanceId(state.token));
    });
    req.on('error', reject);
    req.end();
  });
}

async function isRunning(state) {
  if (!state) return false;
  try {
    return await controlRequest(state, 'HEAD');
  } catch (error) {
    if (error.code === 'ECONNREFUSED') return false;
    throw new Error('无法确认服务状态，请稍后重试。', { cause: error });
  }
}

async function start(port) {
  const passwordHash = await promptBackendHash();
  const token = randomBytes(32).toString('hex');
  const log = openSync(logPath, 'w', 0o600);
  let child;
  try {
    child = spawn(process.execPath, [join(root, 'server.mjs')], {
      cwd: root, detached: true, windowsHide: true,
      stdio: ['ignore', log, log, 'ipc'],
      env: { ...process.env, ACM_PORT: String(port), ACM_SERVICE_TOKEN: token },
    });
  } finally {
    closeSync(log);
  }

  try {
    child.send({ passwordHash });
    const timeout = AbortSignal.timeout(12000);
    const [ready] = await Promise.race([
      once(child, 'message', { signal: timeout }),
      once(child, 'exit', { signal: timeout }).then(() => []),
    ]);
    if (ready?.error === 'EADDRINUSE') throw Object.assign(new Error(), { code: ready.error });
    if (!validPort(ready?.controlPort)) throw new Error('Startup failed');
    const nextState = stateFile + '.tmp';
    writeFileSync(nextState, JSON.stringify({ token, controlPort: ready.controlPort }), { mode: 0o600 });
    renameSync(nextState, stateFile);
    console.log(`已启动 http://localhost:${port}`);
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      throw new Error(`端口 ${port} 已被占用，请用 --port 指定其他端口。`);
    }
    throw new Error('服务启动失败，请查看 .runtime/server.log。', { cause: error });
  } finally {
    // The child stays up only when its control information has been saved.
    if (child.connected) child.disconnect();
    child.unref();
  }
}

async function run() {
  const { positionals: [action, ...extra], values } = parseArgs({
    allowPositionals: true, options: { port: { type: 'string' } },
  });
  if (extra.length || !['start', 'stop'].includes(action) || (action === 'stop' && values.port !== undefined)) {
    throw new Error('用法：npm start [-- --port 3001] 或 npm stop');
  }

  if (action === 'stop' && !existsSync(runtime)) return;
  if (process.platform !== 'win32') process.umask(0o077);
  mkdirSync(runtime, { recursive: true, mode: 0o700 });
  // SQLite releases this lock even if a launcher exits unexpectedly.
  const lock = new DatabaseSync(join(runtime, 'service.sqlite'));
  try {
    lock.exec('PRAGMA busy_timeout = 25000; BEGIN IMMEDIATE');
    const state = readServiceState();
    const running = await isRunning(state);
    if (action === 'stop') {
      if (running) {
        if (!await controlRequest(state, 'POST').catch(() => false)) throw new Error('服务尚未确认退出，请稍后重试。');
        console.log('已停止');
      }
      rmSync(stateFile, { force: true });
      return;
    }
    if (running) return;
    const port = Number(values.port ?? (process.env.ACM_PORT || '3000'));
    if (!validPort(port)) throw new Error('端口须为 1 至 65535 的整数。');
    rmSync(stateFile, { force: true });
    await start(port);
  } finally {
    lock.close();
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
