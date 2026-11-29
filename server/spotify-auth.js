import crypto from 'node:crypto';
import http from 'node:http';
import readline from 'node:readline';
import { loadEnv, saveEnvKey } from './env.js';

const REDIRECT_URI = 'http://127.0.0.1:8888/callback';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  const env = loadEnv();
  let clientId = process.argv[2] || env.SPOTIFY_CLIENT_ID;
  if (!clientId) {
    console.log('\n=== Configuración de Spotify Premium para Home LG TV ===');
    console.log('1. Entra en https://developer.spotify.com/dashboard y crea una app gratuita.');
    console.log(`2. En "Redirect URIs" agrega exactamente: ${REDIRECT_URI}`);
    console.log('3. Copia tu "Client ID" y pégalo aquí abajo.\n');
    clientId = await ask('Spotify Client ID: ');
  }
  if (!clientId) {
    console.error('Error: Client ID vacío.');
    process.exit(1);
  }

  const codeVerifier = base64Url(crypto.randomBytes(64));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const state = base64Url(crypto.randomBytes(16));

  const authUrl = new URL('https://accounts.spotify.com/authorize');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
  authUrl.searchParams.set('scope', SCOPES);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('code_challenge', codeChallenge);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, REDIRECT_URI);
    if (url.pathname !== '/callback') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const code = url.searchParams.get('code');
    const returnedState = url.searchParams.get('state');
    const error = url.searchParams.get('error');

    if (error || !code || returnedState !== state) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>Autorización cancelada o inválida.</h2>');
      server.close();
      process.exit(1);
    }

    try {
      const body = new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: codeVerifier,
      });

      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.refresh_token) {
        throw new Error(tokenData.error_description || JSON.stringify(tokenData));
      }

      saveEnvKey('SPOTIFY_CLIENT_ID', clientId);
      saveEnvKey('SPOTIFY_REFRESH_TOKEN', tokenData.refresh_token);

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<body style="background:#08090c;color:#f5f5f7;font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;"><div><h1>Spotify conectado</h1><p>Ya puedes cerrar esta ventana y volver a tu terminal para actualizar tu TV LG.</p></div></body>'
      );
      console.log('\nSpotify vinculado y guardado en .env correctamente.');
      console.log('Ahora ejecuta "npm run deploy:tv" para subir la barra de Spotify a tu LG OLED C4.');
      server.close();
      process.exit(0);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Error: ' + err.message);
      console.error('Error intercambiando token:', err.message);
      server.close();
      process.exit(1);
    }
  });

  server.listen(8888, '127.0.0.1', () => {
    console.log('\nAbre este enlace en tu navegador para autorizar Spotify:\n');
    console.log(authUrl.toString());
    console.log('\nEsperando autorización en http://127.0.0.1:8888/callback ...\n');
  });
}

main();
