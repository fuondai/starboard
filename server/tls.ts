// Self-signed certificate for testing from a second device on the same network (npm run start:lan).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { generate } from 'selfsigned';
import { ROOT } from './config';

export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

export async function certificate(): Promise<{ key: string; cert: string }> {
  const dir = join(ROOT, '.cert');
  const file = join(dir, 'lan.json');
  const hosts = lanAddresses().sort().join(',');
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (saved.hosts === hosts && saved.expires > Date.now()) return saved;
  }
  const expires = Date.now() + 300 * 24 * 3600 * 1000;
  const pems = await generate([{ name: 'commonName', value: 'localhost' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate: new Date(expires),
    extensions: [
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' },
          ...lanAddresses().map((ip) => ({ type: 7 as const, ip })),
        ],
      },
    ],
  });
  const saved = { hosts, expires, key: pems.private, cert: pems.cert };
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
  return saved;
}
