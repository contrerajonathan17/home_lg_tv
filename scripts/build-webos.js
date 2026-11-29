import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  ICONS_DIR,
  INVENTORY_PATH,
  ROOT_DIR,
  loadEnv,
} from '../server/env.js';

const WEBOS_DIR = path.join(ROOT_DIR, 'webos');
const APP_DIR = path.join(WEBOS_DIR, 'app');
const SERVICE_DIR = path.join(WEBOS_DIR, 'service');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

// Generador PNG minimalista (estilo Apple oscuro con marco de pantalla + línea base)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createMinimalistIconPng(size) {
  const width = size;
  const height = size;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const cx = width / 2;
  const cy = height / 2;
  const pad = Math.round(size * 0.22);
  const stroke = Math.max(2, Math.round(size * 0.055));

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;

      // Degradado sobrio estilo Apple obsidian
      const dist = Math.hypot((x - cx) / width, (y - cy * 0.65) / height);
      const glow = Math.max(0, 1 - dist * 1.45);
      let r = Math.round(14 + glow * 26);
      let g = Math.round(16 + glow * 29);
      let b = Math.round(22 + glow * 36);
      let a = 255;

      // Marco de pantalla minimalista (centrado)
      const left = pad;
      const right = width - pad;
      const top = Math.round(size * 0.26);
      const bottom = Math.round(size * 0.66);

      const inOuter = x >= left && x <= right && y >= top && y <= bottom;
      const inInner =
        x >= left + stroke &&
        x <= right - stroke &&
        y >= top + stroke &&
        y <= bottom - stroke;

      // Base / soporte minimalista debajo del televisor
      const standY1 = Math.round(size * 0.74);
      const standY2 = standY1 + stroke;
      const standLeft = Math.round(size * 0.34);
      const standRight = Math.round(size * 0.66);
      const inStand = x >= standLeft && x <= standRight && y >= standY1 && y <= standY2;

      if ((inOuter && !inInner) || inStand) {
        r = 245;
        g = 245;
        b = 247;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildWebosBundle() {
  const env = loadEnv();
  if (!fs.existsSync(INVENTORY_PATH)) {
    throw new Error(`No existe ${INVENTORY_PATH}. Ejecuta primero "npm run scan".`);
  }
  if (!env.TV_CLIENT_KEY) {
    throw new Error('Falta TV_CLIENT_KEY en .env. Ejecuta primero "npm run scan".');
  }

  fs.rmSync(APP_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(APP_DIR, 'data'), { recursive: true });
  fs.mkdirSync(path.join(APP_DIR, 'icons'), { recursive: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // 1. Copiar appinfo.json
  fs.copyFileSync(path.join(WEBOS_DIR, 'appinfo.json'), path.join(APP_DIR, 'appinfo.json'));

  // 2. Generar iconos oficiales requeridos por webOS (80x80 y 130x130)
  fs.writeFileSync(path.join(APP_DIR, 'icon.png'), createMinimalistIconPng(80));
  fs.writeFileSync(path.join(APP_DIR, 'largeIcon.png'), createMinimalistIconPng(130));

  // 3. Copiar frontend (index.html, styles.css, app.js)
  for (const file of ['index.html', 'styles.css', 'app.js']) {
    fs.copyFileSync(path.join(PUBLIC_DIR, file), path.join(APP_DIR, file));
  }

  // 4. Empaquetar inventario respaldado como JS (evita restricciones file:// en webOS)
  const inventory = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8'));
  // Reducir tamaño quitando rawBackup gigante dentro del paquete web (mantiene respaldo intacto en backup/)
  const slimInventory = {
    ...inventory,
    rawBackup: undefined,
  };
  fs.writeFileSync(
    path.join(APP_DIR, 'data', 'inventory.js'),
    `window.__BUNDLED_INVENTORY__ = ${JSON.stringify(slimInventory)};\n`,
    'utf8'
  );

  // 5. Copiar iconos descargados de las apps y puertos HDMI
  if (fs.existsSync(ICONS_DIR)) {
    for (const file of fs.readdirSync(ICONS_DIR)) {
      const src = path.join(ICONS_DIR, file);
      if (fs.statSync(src).isFile()) {
        fs.copyFileSync(src, path.join(APP_DIR, 'icons', file));
      }
    }
  }

  // 6. Escribir config.json para el servicio JS local del TV (usa IP LAN del TV; el servicio también la autodetecta)
  fs.writeFileSync(
    path.join(SERVICE_DIR, 'config.json'),
    JSON.stringify(
      {
        tvHost: env.TV_IP || '192.168.0.4',
        tvPort: Number(env.TV_PORT || 3001),
        clientKey: env.TV_CLIENT_KEY,
        spotifyClientId: env.SPOTIFY_CLIENT_ID || '',
        spotifyRefreshToken: env.SPOTIFY_REFRESH_TOKEN || '',
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  console.log('Bundle webOS generado en:', APP_DIR);
  console.log('Servicio webOS configurado en:', SERVICE_DIR);
}

buildWebosBundle();
