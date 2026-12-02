import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

export const backendPasswordMax = 18;

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummyHash = `scrypt:${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64, options);
  return `scrypt:${salt}:${key.toString('hex')}`;
}

export async function checkPassword(password, stored) {
  const [, salt, expected] = (stored || dummyHash).split(':');
  const key = await derive(password, salt, 64, options);
  return Boolean(stored) && timingSafeEqual(key, Buffer.from(expected, 'hex'));
}

export async function promptBackendHash() {
  const hidden = new Writable({ write(chunk, encoding, done) { done(); } });
  const input = createInterface({ input: process.stdin, output: hidden, terminal: Boolean(process.stdin.isTTY), historySize: 0 });
  process.stderr.write(`后台账号为 jnu，请设置本次登录密码（6–${backendPasswordMax} 位）：`);
  try {
    const password = await new Promise((resolve, reject) => {
      input.once('line', resolve);
      input.once('close', () => reject(new Error('密码输入已取消。')));
      input.once('SIGINT', () => input.close());
    });
    if (!password.trim() || password.length < 6 || password.length > backendPasswordMax) throw new Error(`密码须为 6 至 ${backendPasswordMax} 位。`);
    return await hashPassword(password);
  } finally {
    input.close();
    process.stderr.write('\n');
  }
}
