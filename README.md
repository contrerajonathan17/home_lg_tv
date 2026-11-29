# Home LG TV

Interfaz **Home minimalista estilo Apple tvOS** para televisores **LG webOS**, diseñada para lanzar aplicaciones instaladas y cambiar entradas HDMI al instante, sin publicidad, con barra flotante de **Spotify Connect**, widget opcional de **clima** y respaldo local de apps, entradas y configuraciones del televisor.

## Características principales

- **Diseño minimalista estilo Apple tvOS**: Top Shelf dinámico con fondos temáticos por aplicación, dock translúcido de favoritos, reloj en vivo y navegación fluida con control remoto (flechas, OK, pulsación prolongada para reordenar, fijar en favoritos u ocultar apps).
- **Dos modos de ejecución**:
  - **App nativa webOS (`.ipk`) + servicio JS local (`luna://com.local.homelgtv.service`)**: se instala directamente en el televisor LG y se comunica por SSAP local sin depender de una PC encendida.
  - **Servidor web local (`Node.js`)**: permite controlar el TV y previsualizar/usar la interfaz desde cualquier navegador en la red local.
- **Respaldo e inventario del televisor (`npm run scan`)**: consulta mediante protocolo SSAP (`wss://<TV_IP>:3001`) la lista de apps instaladas, entradas externas (HDMI, TV en vivo), estado de audio y configuraciones, descargando además los íconos en caché local.
- **Barra flotante de Spotify Connect**: muestra portada, pista, artista, barra de progreso y controles de reproducción (anterior, play/pausa, siguiente) usando Spotify Web API con PKCE (sin almacenar `client_secret`).
- **Widget de clima sin API Key**: consulta geolocalización aproximada (`ipwho.is` / `ip-api.com`) y pronóstico actual mediante [Open-Meteo](https://open-meteo.com/).
- **Control rápido del televisor**: cambio de entradas HDMI, TV en vivo, acceso directo a Configuración, volumen y acciones de sistema.
- **Sin dependencias externas en runtime**: el servidor Node.js y el cliente WebSocket SSAP (`RFC 6455` sobre `net`/`tls`) utilizan únicamente módulos nativos de Node.js.

## Estructura del proyecto

```text
home_lg_tv/
├── public/                 # Frontend (HTML, CSS, JS) compartido entre modo web y webOS
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── data/inventory.js
├── server/                 # Servidor local Node.js y utilidades CLI
│   ├── index.js            # Servidor HTTP + API REST local
│   ├── tv-client.js        # Cliente WebSocket SSAP nativo (ws/wss)
│   ├── scan-tv.js          # Escaneo y respaldo del inventario/íconos del TV
│   ├── spotify-auth.js     # Asistente OAuth2 PKCE para Spotify Connect
│   └── env.js              # Carga y guardado de variables en .env
├── scripts/
│   └── build-webos.js      # Genera el bundle webOS (webos/app) y config del servicio
├── webos/
│   ├── appinfo.json        # Manifiesto de la aplicación webOS (com.local.homelgtv)
│   └── service/            # Servicio webOS local (puente SSAP, Spotify y clima)
│       ├── package.json
│       ├── services.json
│       └── service.js
├── .env.example            # Plantilla de variables de entorno
└── package.json
```

## Requisitos previos

- **Node.js** 18 o superior.
- Televisor **LG con webOS** conectado a la misma red local (con **LG Connect Apps** habilitado en la configuración de red del TV).
- *(Opcional, para instalar en el TV)* **Modo Desarrollador** activado en el TV y el dispositivo configurado en `@webos-tools/cli` (por ejemplo con nombre `lgtv` vía `ares-setup-device`).
- *(Opcional, para la barra de música)* Cuenta de **Spotify Premium** y una app creada en el [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).

## Instalación y configuración

1. Clona el repositorio e instala las dependencias de desarrollo:

   ```bash
   git clone https://github.com/contrerajonathan17/home_lg_tv.git
   cd home_lg_tv
   npm install
   ```

2. Crea tu archivo `.env` a partir de la plantilla:

   ```bash
   cp .env.example .env
   ```

3. Edita `.env` e indica la IP local de tu televisor (`TV_IP`).

## Uso

### 1. Emparejar y escanear el televisor

Ejecuta el escaneo inicial para emparejar tu equipo con el TV y respaldar sus apps, entradas HDMI e íconos en `backup/`:

```bash
npm run scan
```

> Al ejecutarse por primera vez, aparecerá un aviso en pantalla en tu televisor LG: presiona **Aceptar** con el control remoto. La clave `TV_CLIENT_KEY` se guardará automáticamente en `.env`.

### 2. Ejecutar en modo servidor web local

```bash
npm start
```

Abre `http://localhost:8080` en tu navegador (o el puerto definido en `PORT`).

### 3. (Opcional) Vincular Spotify Connect

1. En el [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), crea una app y agrega exactamente el Redirect URI:
   `http://127.0.0.1:8888/callback`
2. Ejecuta el asistente de vinculación:

   ```bash
   npm run spotify:auth
   ```

3. Autoriza el acceso en tu navegador; `SPOTIFY_CLIENT_ID` y `SPOTIFY_REFRESH_TOKEN` se guardarán automáticamente en `.env`.

### 4. Compilar, empaquetar e instalar en el televisor LG (webOS)

- **Generar el bundle webOS** (`webos/app` y `webos/service/config.json`):

  ```bash
  npm run build:webos
  ```

- **Empaquetar el archivo `.ipk`** en `dist/`:

  ```bash
  npm run package:ipk
  ```

- **Empaquetar, instalar y abrir en el TV** (requiere dispositivo `lgtv` configurado con `ares-setup-device`):

  ```bash
  npm run deploy:tv
  ```

## Variables de entorno

| Variable | Descripción | Valor por defecto |
| --- | --- | --- |
| `TV_IP` | Dirección IP local del televisor LG | `192.168.0.4` |
| `TV_PORT` | Puerto SSAP del televisor (`3001` TLS / `3000` WS) | `3001` |
| `TV_MAC` | Dirección MAC del televisor (opcional, para registro en respaldo) | *(opcional)* |
| `TV_CLIENT_KEY` | Clave de emparejamiento generada por `npm run scan` | *(vacío)* |
| `SPOTIFY_CLIENT_ID` | Client ID de tu app en Spotify Developer Dashboard | *(opcional)* |
| `SPOTIFY_REFRESH_TOKEN` | Refresh token generado con `npm run spotify:auth` | *(opcional)* |
| `PORT` | Puerto del servidor web local | `8080` |

## Privacidad y seguridad

- Los archivos `.env`, `webos/service/config.json`, `webos/app/`, `dist/` y `backup/` están excluidos en `.gitignore` para evitar exponer claves de emparejamiento, tokens de Spotify o datos del televisor (como número de serie e inventario local).
