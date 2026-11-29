import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKUP_DIR,
  ICONS_DIR,
  INVENTORY_PATH,
  PREFS_PATH,
  ROOT_DIR,
  loadEnv,
} from './env.js';
import { LGTVClient } from './tv-client.js';
import { scanTV } from './scan-tv.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

let sharedClient = null;

async function getConnectedClient() {
  const env = loadEnv();
  if (!sharedClient) {
    sharedClient = new LGTVClient({
      ip: env.TV_IP,
      port: env.TV_PORT,
      clientKey: env.TV_CLIENT_KEY,
    });
  }
  if (!sharedClient.connected || !sharedClient.registered) {
    sharedClient.clientKey = env.TV_CLIENT_KEY;
    await sharedClient.connect({ timeoutMs: 8000 });
  }
  return sharedClient;
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch {
    // ignore
  }
  return fallback;
}

function loadPreferences() {
  return readJsonSafe(PREFS_PATH, {
    favorites: [],
    hidden: [],
    order: [],
    showWeather: true,
  });
}

function savePreferences(prefs) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const clean = {
    favorites: Array.isArray(prefs.favorites) ? prefs.favorites : [],
    hidden: Array.isArray(prefs.hidden) ? prefs.hidden : [],
    order: Array.isArray(prefs.order) ? prefs.order : [],
    showWeather: prefs.showWeather !== false,
  };
  fs.writeFileSync(PREFS_PATH, JSON.stringify(clean, null, 2), 'utf8');
  return clean;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('Body demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function serveFile(res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
}

async function handleApi(req, res, urlObj) {
  const { pathname } = urlObj;

  if (req.method === 'GET' && pathname === '/api/inventory') {
    const env = loadEnv();
    const inventory = readJsonSafe(INVENTORY_PATH, null);
    const preferences = loadPreferences();
    let live = { connected: false, volume: null, foregroundApp: null };

    if (env.TV_CLIENT_KEY) {
      try {
        const client = await getConnectedClient();
        const [vol, fg] = await Promise.allSettled([
          client.request('ssap://audio/getVolume', {}, { timeoutMs: 2500 }),
          client.request('ssap://com.webos.applicationManager/getForegroundAppInfo', {}, { timeoutMs: 2500 }),
        ]);
        live = {
          connected: true,
          volume: vol.status === 'fulfilled' ? vol.value : null,
          foregroundApp: fg.status === 'fulfilled' ? fg.value : null,
        };
      } catch {
        live.connected = false;
      }
    }

    sendJson(res, 200, {
      paired: Boolean(env.TV_CLIENT_KEY),
      tvIp: env.TV_IP,
      tvPort: Number(env.TV_PORT),
      inventory,
      preferences,
      live,
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/scan') {
    try {
      if (sharedClient) {
        sharedClient.close();
        sharedClient = null;
      }
      const inventory = await scanTV({ timeoutMs: 60000 });
      sendJson(res, 200, { ok: true, inventory });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/preferences') {
    try {
      const body = await readBody(req);
      const saved = savePreferences(body);
      sendJson(res, 200, { ok: true, preferences: saved });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/launch') {
    try {
      const { id } = await readBody(req);
      if (!id) return sendJson(res, 400, { ok: false, error: 'Falta el id de la aplicación' });
      const client = await getConnectedClient();
      const result = await client.request('ssap://system.launcher/launch', { id });
      sendJson(res, 200, { ok: true, result });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/input') {
    try {
      const { inputId } = await readBody(req);
      if (!inputId) return sendJson(res, 400, { ok: false, error: 'Falta inputId' });
      const client = await getConnectedClient();
      const result = await client.request('ssap://tv/switchInput', { inputId });
      sendJson(res, 200, { ok: true, result });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/volume') {
    try {
      const { action, value } = await readBody(req);
      const client = await getConnectedClient();
      if (action === 'up') {
        await client.request('ssap://audio/volumeUp');
      } else if (action === 'down') {
        await client.request('ssap://audio/volumeDown');
      } else if (action === 'mute') {
        await client.request('ssap://audio/setMute', { mute: Boolean(value) });
      } else if (action === 'set' && typeof value === 'number') {
        await client.request('ssap://audio/setVolume', { volume: Math.max(0, Math.min(100, value)) });
      } else {
        return sendJson(res, 400, { ok: false, error: 'Acción de volumen inválida' });
      }
      const volume = await client.request('ssap://audio/getVolume').catch(() => null);
      sendJson(res, 200, { ok: true, volume });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/system') {
    try {
      const { action, message } = await readBody(req);
      const client = await getConnectedClient();
      if (action === 'settings') {
        await client.request('ssap://system.launcher/launch', { id: 'com.palm.app.settings' });
      } else if (action === 'home') {
        await client.request('ssap://system.launcher/launch', { id: 'com.webos.app.home' });
      } else if (action === 'storageManager') {
        await client.request('ssap://system.launcher/launch', { id: 'com.webos.app.storagemanager' });
      } else if (action === 'toast') {
        await client.request('ssap://system.notifications/createToast', {
          message: message || 'Home LG TV conectado',
        });
      } else if (action === 'screenOff') {
        await client.request('ssap://com.webos.service.tvpower/power/turnOffScreen');
      } else if (action === 'screenOn') {
        await client.request('ssap://com.webos.service.tvpower/power/turnOnScreen');
      } else {
        return sendJson(res, 400, { ok: false, error: 'Acción del sistema inválida' });
      }
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'GET' && pathname === '/api/spotify/state') {
    try {
      const data = await getLocalSpotifyState();
      sendJson(res, 200, data);
    } catch (err) {
      sendJson(res, 502, { configured: true, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/spotify/control') {
    try {
      const { action } = await readBody(req);
      const data = await controlLocalSpotify(action);
      sendJson(res, 200, data);
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'GET' && pathname === '/api/weather') {
    try {
      const geoRes = await fetch('https://ipwho.is/');
      const geo = await geoRes.json();
      const lat = geo?.latitude;
      const lon = geo?.longitude;
      const city = geo?.city || 'Mi ubicación';
      const wRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,relative_humidity_2m,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`
      );
      const w = await wRes.json();
      sendJson(res, 200, {
        city,
        temp: Math.round(w.current.temperature_2m),
        feelsLike: Math.round(w.current.apparent_temperature),
        humidity: Math.round(w.current.relative_humidity_2m),
        wind: Math.round(w.current.wind_speed_10m),
        code: w.current.weather_code,
        isDay: w.current.is_day !== 0,
        high: Math.round(w.daily.temperature_2m_max[0]),
        low: Math.round(w.daily.temperature_2m_min[0]),
      });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Ruta API no encontrada' });
}

let localSpotifyToken = '';
let localSpotifyExp = 0;

async function getLocalSpotifyToken() {
  const env = loadEnv();
  if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_REFRESH_TOKEN) return null;
  if (localSpotifyToken && Date.now() < localSpotifyExp - 60000) return localSpotifyToken;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: env.SPOTIFY_REFRESH_TOKEN,
    client_id: env.SPOTIFY_CLIENT_ID,
  });
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(data.error_description || 'Error renovando token Spotify');
  localSpotifyToken = data.access_token;
  localSpotifyExp = Date.now() + (data.expires_in || 3600) * 1000;
  return localSpotifyToken;
}

async function getLocalSpotifyState() {
  const token = await getLocalSpotifyToken();
  if (!token) return { configured: false, active: false, isPlaying: false, track: null };
  const res = await fetch('https://api.spotify.com/v1/me/player', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 204) return { configured: true, active: false, isPlaying: false, track: null };
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.item) return { configured: true, active: false, isPlaying: false, track: null };
  const item = data.item;
  const images = item.album?.images || [];
  return {
    configured: true,
    active: true,
    isPlaying: Boolean(data.is_playing),
    track: {
      id: item.id || '',
      name: item.name || '',
      artist: (item.artists || []).map((a) => a.name).join(', '),
      album: item.album?.name || '',
      image: images[1]?.url || images[0]?.url || '',
      progressMs: data.progress_ms || 0,
      durationMs: item.duration_ms || 0,
      device: data.device?.name || 'Spotify Connect',
    },
  };
}

async function controlLocalSpotify(action) {
  const token = await getLocalSpotifyToken();
  if (!token) throw new Error('Spotify no está configurado');
  const map = {
    play: ['PUT', 'https://api.spotify.com/v1/me/player/play'],
    pause: ['PUT', 'https://api.spotify.com/v1/me/player/pause'],
    next: ['POST', 'https://api.spotify.com/v1/me/player/next'],
    previous: ['POST', 'https://api.spotify.com/v1/me/player/previous'],
  };
  const entry = map[action];
  if (!entry) throw new Error('Acción Spotify inválida');
  await fetch(entry[1], { method: entry[0], headers: { Authorization: `Bearer ${token}` } });
  await new Promise((r) => setTimeout(r, 350));
  return getLocalSpotifyState();
}

const env = loadEnv();
const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = urlObj;

  if (pathname.startsWith('/api/')) {
    await handleApi(req, res, urlObj);
    return;
  }

  if (pathname.startsWith('/icons/')) {
    const safeName = path.basename(pathname);
    serveFile(res, path.join(ICONS_DIR, safeName));
    return;
  }

  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, relPath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  serveFile(res, fullPath);
});

server.listen(env.PORT, '0.0.0.0', () => {
  console.log(`Home LG TV listo en http://localhost:${env.PORT}`);
  console.log(`Televisor configurado: ${env.TV_IP}:${env.TV_PORT}`);
});
