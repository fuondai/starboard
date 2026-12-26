import { createServer as createHttpServer, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { MODELS, PORT, PROVIDER, ROOT } from './config';
import { createProvider } from './ai/index';
import { createHub } from './hub';
import { soloRoutes } from './solo';
import { createStore } from './store/index';
import { certificate, lanAddresses } from './tls';
import { createLiveKit } from './voice/livekit';

const dev = process.argv.includes('--dev');
const lan = process.argv.includes('--lan');

const app = express();
app.disable('x-powered-by');
const server: Server = lan ? createHttpsServer(await certificate(), app) : createHttpServer(app);
const store = createStore();
const livekit = createLiveKit();
const provider = createProvider();
const hub = createHub({ provider, store, livekit });

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, provider: PROVIDER, voice: livekit ? 'livekit' : 'mesh', storage: store.kind, storageOk: store.ok });
});

app.use(soloRoutes(provider));

if (dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: join(ROOT, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server } },
  });
  app.use(vite.middlewares);
} else {
  const dist = join(ROOT, 'dist');
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('The web client is not built. Run: npm run build');
    process.exit(1);
  }
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.includes('.')) return next();
    res.sendFile(join(dist, 'index.html'));
  });
}

server.on('upgrade', (request, socket, head) => {
  if (request.url === '/ws') hub.upgrade(request, socket, head);
});
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT in .env to another number.` : error.message);
  process.exit(1);
});

server.listen(PORT, process.env.HOST || (lan ? '0.0.0.0' : '127.0.0.1'), () => {
  const scheme = lan ? 'https' : 'http';
  console.log(`Starboard is running at ${scheme}://localhost:${PORT}`);
  if (lan) for (const ip of lanAddresses()) console.log(`On another device in this network: https://${ip}:${PORT} (accept the certificate warning)`);
  console.log(`Voice: ${livekit ? 'LiveKit Cloud' : 'direct WebRTC mesh'}. Storage: ${store.kind}.`);
  if (PROVIDER === 'none') console.log('No GEMINI_API_KEY in .env: rooms, voice, typing and chat work; speech to text and translation are off.');
  else if (PROVIDER === 'fake') console.log('TEST MODE: simulated AI (STARBOARD_PROVIDER=fake).');
  else console.log(`Models: ${MODELS.live} (fallback ${MODELS.liveFallback}), ${MODELS.fast[0]}, summary ${MODELS.summary[0]}`);
});
