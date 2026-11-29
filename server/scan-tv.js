import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { LGTVClient } from './tv-client.js';
import { BACKUP_DIR, ICONS_DIR, INVENTORY_PATH, loadEnv } from './env.js';

async function safeRequest(client, uri, payload = {}) {
  try {
    const data = await client.request(uri, payload, { timeoutMs: 8000 });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function sanitizeFilename(str) {
  return String(str).replace(/[^a-zA-Z0-9._-]/g, '_');
}

function fetchBuffer(urlStr, tvIp, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      return reject(err);
    }
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const req = lib.get(
      {
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        rejectUnauthorized: parsed.hostname !== tvIp,
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return fetchBuffer(new URL(res.headers.location, urlStr).toString(), tvIp, timeoutMs)
            .then(resolve)
            .catch(reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            buffer: Buffer.concat(chunks),
            contentType: res.headers['content-type'] || '',
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', reject);
  });
}

async function cacheIcon(url, baseName, tvIp) {
  if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return null;
  }
  try {
    const { buffer, contentType } = await fetchBuffer(url, tvIp, 4000);
    let ext = '.png';
    if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = '.jpg';
    else if (contentType.includes('webp')) ext = '.webp';
    else if (contentType.includes('svg')) ext = '.svg';

    const fileName = `${sanitizeFilename(baseName)}${ext}`;
    const filePath = path.join(ICONS_DIR, fileName);
    if (buffer.length > 0) {
      fs.writeFileSync(filePath, buffer);
      return `/icons/${fileName}`;
    }
  } catch {
    return null;
  }
  return null;
}

export async function scanTV({ timeoutMs = 45000 } = {}) {
  const env = loadEnv();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.mkdirSync(ICONS_DIR, { recursive: true });

  const client = new LGTVClient({
    onPrompt: () => {
      console.log('');
      console.log('==============================================================');
      console.log(`  AVISO EN TU TELEVISOR LG (${env.TV_IP}):`);
      console.log('  Por favor presiona "ACEPTAR" con el control remoto en el TV.');
      console.log('==============================================================');
      console.log('');
    },
  });

  console.log(`Conectando al televisor LG en ${client.url}...`);
  await client.connect({ timeoutMs });
  console.log('Conectado y autenticado correctamente.');

  // 1. Información del sistema y software (solo lectura)
  const systemInfo = await safeRequest(client, 'ssap://system/getSystemInfo');
  const swInfo = await safeRequest(client, 'ssap://com.webos.service.update/getCurrentSWInformation');

  // 2. Aplicaciones (launchPoints visibles en Home + lista completa de apps)
  const launchPointsRes = await safeRequest(client, 'ssap://com.webos.applicationManager/listLaunchPoints');
  const allAppsRes = await safeRequest(client, 'ssap://com.webos.applicationManager/listApps');
  const foregroundApp = await safeRequest(client, 'ssap://com.webos.applicationManager/getForegroundAppInfo');

  // 3. Entradas externas / puertos HDMI, AV, etc.
  const externalInputsRes = await safeRequest(client, 'ssap://tv/getExternalInputList');

  // 4. Audio y estado actual
  const volumeRes = await safeRequest(client, 'ssap://audio/getVolume');
  const audioStatusRes = await safeRequest(client, 'ssap://audio/getStatus');
  const soundOutputRes = await safeRequest(client, 'ssap://com.webos.service.apiadapter/audio/getSoundOutput');

  // 5. Respaldo de propiedades/configuraciones de solo lectura
  const settingsCategories = ['picture', 'sound', 'network', 'option', 'time', 'commercial'];
  const settingsBackup = {};
  for (const category of settingsCategories) {
    const res = await safeRequest(client, 'ssap://settings/getSystemSettings', {
      category,
      keys: [],
    });
    if (res.ok) {
      settingsBackup[category] = res.data;
    }
  }

  // Intentar claves comunes específicas en picture y sound
  const pictureKeys = await safeRequest(client, 'ssap://settings/getSystemSettings', {
    category: 'picture',
    keys: ['pictureMode', 'backlight', 'contrast', 'brightness', 'color', 'sharpness', 'energySaving'],
  });
  if (pictureKeys.ok) settingsBackup.pictureCommon = pictureKeys.data;

  const soundKeys = await safeRequest(client, 'ssap://settings/getSystemSettings', {
    category: 'sound',
    keys: ['soundMode', 'soundOutput', 'avSync', 'balance'],
  });
  if (soundKeys.ok) settingsBackup.soundCommon = soundKeys.data;

  const optionKeys = await safeRequest(client, 'ssap://settings/getSystemSettings', {
    category: 'option',
    keys: ['country', 'smartServiceCountryCode3', 'audioGuidance', 'localeInfo', 'eulaStatus'],
  });
  if (optionKeys.ok) settingsBackup.optionCommon = optionKeys.data;

  const networkKeys = await safeRequest(client, 'ssap://settings/getSystemSettings', {
    category: 'network',
    keys: ['deviceName', 'wolwowlOnOff'],
  });
  if (networkKeys.ok) settingsBackup.networkCommon = networkKeys.data;

  client.close();

  // Normalizar apps y descargar iconos en caché local
  const launchPoints = launchPointsRes.ok ? launchPointsRes.data?.launchPoints || [] : [];
  const allApps = allAppsRes.ok ? allAppsRes.data?.apps || [] : [];
  const appMetaMap = new Map();
  for (const app of allApps) {
    appMetaMap.set(app.id, app);
  }

  const normalizedApps = [];
  for (const lp of launchPoints) {
    const meta = appMetaMap.get(lp.id) || {};
    const iconUrl = lp.largeIcon || lp.icon || meta.largeIcon || meta.icon || '';
    const cachedIcon = await cacheIcon(iconUrl, `app_${lp.id}`, env.TV_IP);
    normalizedApps.push({
      id: lp.id,
      launchPointId: lp.launchPointId || lp.id,
      title: lp.title || meta.title || lp.id,
      iconColor: lp.iconColor || meta.iconColor || '#1c1c1e',
      bgColor: lp.bgColor || meta.bgColor || '#1c1c1e',
      iconOriginal: iconUrl,
      iconLocal: cachedIcon,
      systemApp: Boolean(lp.systemApp ?? meta.systemApp),
      removable: Boolean(lp.removable ?? meta.removable),
      version: meta.version || null,
      vendor: meta.vendor || null,
      type: meta.type || null,
      visible: lp.visible !== false,
    });
  }

  // Normalizar entradas externas (HDMI, etc.)
  const rawDevices = externalInputsRes.ok ? externalInputsRes.data?.devices || [] : [];
  const normalizedInputs = [];
  for (const dev of rawDevices) {
    const cachedIcon = await cacheIcon(dev.icon, `input_${dev.id}`, env.TV_IP);
    normalizedInputs.push({
      id: dev.id,
      label: dev.label || dev.id,
      port: dev.port ?? null,
      appId: dev.appId || null,
      connected: Boolean(dev.connected),
      favorite: Boolean(dev.favorite),
      iconOriginal: dev.icon || '',
      iconLocal: cachedIcon,
      subList: dev.subList || [],
      raw: dev,
    });
  }

  const inventory = {
    scannedAt: new Date().toISOString(),
    tv: {
      ip: env.TV_IP,
      port: Number(env.TV_PORT),
      mac: env.TV_MAC || '',
      systemInfo: systemInfo.ok ? systemInfo.data : { error: systemInfo.error },
      swInfo: swInfo.ok ? swInfo.data : { error: swInfo.error },
    },
    state: {
      foregroundApp: foregroundApp.ok ? foregroundApp.data : null,
      volume: volumeRes.ok ? volumeRes.data : null,
      audioStatus: audioStatusRes.ok ? audioStatusRes.data : null,
      soundOutput: soundOutputRes.ok ? soundOutputRes.data : null,
    },
    counts: {
      launchPoints: normalizedApps.length,
      allApps: allApps.length,
      externalInputs: normalizedInputs.length,
    },
    apps: normalizedApps,
    inputs: normalizedInputs,
    settingsBackup,
    rawBackup: {
      launchPoints: launchPointsRes.ok ? launchPointsRes.data : null,
      allApps: allAppsRes.ok ? allAppsRes.data : null,
      externalInputs: externalInputsRes.ok ? externalInputsRes.data : null,
    },
  };

  fs.writeFileSync(INVENTORY_PATH, JSON.stringify(inventory, null, 2), 'utf8');
  console.log(`Respaldo guardado en: ${INVENTORY_PATH}`);
  console.log(
    `Resumen -> Modelo: ${inventory.tv.swInfo?.model_name || inventory.tv.systemInfo?.modelName || 'LG webOS'} | ` +
      `Apps visibles: ${inventory.counts.launchPoints} | ` +
      `Apps totales: ${inventory.counts.allApps} | ` +
      `Puertos/Entradas: ${inventory.counts.externalInputs}`
  );
  return inventory;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  scanTV({ timeoutMs: 180000 }).catch((err) => {
    console.error('Error escaneando el televisor:', err.message);
    process.exit(1);
  });
}
