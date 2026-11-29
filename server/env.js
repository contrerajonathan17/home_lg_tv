import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const ENV_PATH = path.join(ROOT_DIR, '.env');
export const BACKUP_DIR = path.join(ROOT_DIR, 'backup');
export const ICONS_DIR = path.join(BACKUP_DIR, 'icons');
export const INVENTORY_PATH = path.join(BACKUP_DIR, 'tv_inventory.json');
export const PREFS_PATH = path.join(BACKUP_DIR, 'preferences.json');

export function loadEnv() {
  const result = {
    TV_IP: '192.168.0.4',
    TV_PORT: '3001',
    TV_MAC: '',
    TV_CLIENT_KEY: '',
    SPOTIFY_CLIENT_ID: '',
    SPOTIFY_REFRESH_TOKEN: '',
    PORT: '8080',
  };

  if (fs.existsSync(ENV_PATH)) {
    const raw = fs.readFileSync(ENV_PATH, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      result[key] = val;
    }
  }

  return {
    TV_IP: process.env.TV_IP || result.TV_IP,
    TV_PORT: process.env.TV_PORT || result.TV_PORT,
    TV_MAC: process.env.TV_MAC || result.TV_MAC,
    TV_CLIENT_KEY: process.env.TV_CLIENT_KEY || result.TV_CLIENT_KEY,
    SPOTIFY_CLIENT_ID: process.env.SPOTIFY_CLIENT_ID || result.SPOTIFY_CLIENT_ID,
    SPOTIFY_REFRESH_TOKEN: process.env.SPOTIFY_REFRESH_TOKEN || result.SPOTIFY_REFRESH_TOKEN,
    PORT: Number(process.env.PORT || result.PORT || 8080),
  };
}

export function saveEnvKey(key, value) {
  let lines = [];
  if (fs.existsSync(ENV_PATH)) {
    lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
  }
  let found = false;
  const updated = lines.map((line) => {
    if (line.trim().startsWith(`${key}=`)) {
      found = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!found) {
    updated.push(`${key}=${value}`);
  }
  fs.writeFileSync(ENV_PATH, updated.filter((l, i, arr) => i < arr.length - 1 || l !== '').join('\n') + '\n', 'utf8');
}
