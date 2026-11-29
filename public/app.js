(function () {
  'use strict';

  const SERVICE_URI = 'luna://com.local.homelgtv.service';
  const LS_PREFS_KEY = 'home_lg_tv_prefs_v3';
  const LS_CACHE_KEY = 'home_lg_tv_live_cache_v1';
  const LONG_PRESS_MS = 1800;
  const COLS = 5;
  const DOCK_SIZE = 5;
  const BridgeCtor = window.WebOSServiceBridge || window.PalmServiceBridge || null;
  const IS_WEBOS = Boolean(BridgeCtor) && window.location.protocol === 'file:';

  const state = {
    paired: false,
    tvIp: '192.168.0.4',
    inventory: null,
    preferences: { favorites: [], hidden: [], order: [], showWeather: true },
    live: { connected: false, volume: null, foregroundApp: null },
    spotify: { configured: false, active: false, isPlaying: false, track: null },
    weather: null,
    showHidden: false,
    actionModalApp: null,
    lastFocusedBeforeModal: null,
    modalLockedUntilRelease: false,
    modalReadyAt: 0,
    movingAppId: null,
    moveBackupOrder: null,
    moveReadyAt: 0,
  };

  const PREFERRED_DEFAULT_APPS = [
    'youtube.leanback.v4',
    'netflix',
    'com.disney.disneyplus-prod',
    'com.apple.appletv',
    'amazon',
    'spotify-beehive',
    'com.webos.app.hdmi1',
  ];

  const APP_THEMES = {
    'youtube.leanback.v4': {
      kicker: 'VIDEO Y STREAMING',
      desc: 'Suscripciones, música, directos y videos en 4K HDR a 60 fps listos al instante.',
      badges: ['4K 60fps', 'HDR', 'Acceso directo'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 72% 24%, #6a1419 0%, #240c10 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #ffffff 0%, #eaecef 100%)',
      cards: [
        { tag: 'EN TENDENCIA', title: 'Videos 4K HDR', sub: 'Reproducción fluida en OLED' },
        { tag: 'SUSCRIPCIONES', title: 'Tus canales', sub: 'Retoma donde lo dejaste' },
      ],
    },
    netflix: {
      kicker: 'CINE Y SERIES',
      desc: 'Películas originales, series y documentales con Dolby Vision y modo Filmmaker.',
      badges: ['4K UHD', 'Dolby Vision', 'Sin anuncios en Home'],
      heroBg: 'radial-gradient(ellipse 80% 95% at 70% 22%, #7d0c14 0%, #26070a 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #16161a 0%, #09090b 100%)',
      cards: [
        { tag: 'CONTINUAR VIENDO', title: 'Tu lista y series', sub: 'Calibrado para OLED C4' },
        { tag: 'ESTRENOS', title: 'Cine en casa', sub: 'Dolby Vision · Audio ARC' },
      ],
    },
    'com.disney.disneyplus-prod': {
      kicker: 'DISNEY · PIXAR · MARVEL · STAR WARS',
      desc: 'Estrenos cinematográficos en IMAX Enhanced, Dolby Vision y sonido envolvente.',
      badges: ['IMAX Enhanced', 'Dolby Vision', '4K HDR'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 72% 22%, #13367a 0%, #0b1938 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #0d2b6b 0%, #071535 100%)',
      cards: [
        { tag: 'DESTACADO', title: 'Marvel & Star Wars', sub: 'Formato IMAX Enhanced' },
        { tag: 'FAMILIA', title: 'Pixar y Clásicos', sub: '4K Dolby Vision' },
      ],
    },
    'com.apple.appletv': {
      kicker: 'APPLE TV+',
      desc: 'Producciones Apple Originals, tu biblioteca de películas y cine en máxima fidelidad.',
      badges: ['Apple Originals', 'Dolby Vision', '4K HDR'],
      heroBg: 'radial-gradient(ellipse 82% 92% at 68% 24%, #4f3b1e 0%, #1d1610 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #1c1d22 0%, #0b0c0f 100%)',
      cards: [
        { tag: 'APPLE ORIGINALS', title: 'Series premiadas', sub: 'Alta tasa de bits en 4K' },
        { tag: 'BIBLIOTECA', title: 'Tus películas', sub: 'Dolby Vision y Atmos' },
      ],
    },
    amazon: {
      kicker: 'PRIME VIDEO',
      desc: 'Series originales, deportes en vivo y estrenos en 4K HDR10+.',
      badges: ['4K HDR', 'Prime Originals', 'Deportes'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 70% 22%, #0e4a73 0%, #092238 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #1b9cf0 0%, #0b63b8 100%)',
      cards: [
        { tag: 'PRIME ORIGINALS', title: 'Series y películas', sub: 'Calidad 4K Ultra HD' },
        { tag: 'EN VIVO', title: 'Eventos y deportes', sub: 'Acceso instantáneo' },
      ],
    },
    'spotify-beehive': {
      kicker: 'MÚSICA Y PODCASTS',
      desc: 'Tus playlists, álbumes y podcasts con barra flotante sincronizada en Spotify Connect.',
      badges: ['Spotify Premium', 'Barra en vivo', 'Barra Sony ARC'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 70% 22%, #115c2d 0%, #0b2616 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #18221b 0%, #0e1410 100%)',
      cards: [
        { tag: 'TU MÚSICA', title: 'Mix diarios', sub: 'Control desde el Home' },
        { tag: 'PODCASTS', title: 'Episodios recientes', sub: 'Reproducción continua' },
      ],
    },
    'com.webos.app.hdmi1': {
      kicker: 'PLAYSTATION 5 · HDMI 1',
      desc: 'Cambia directo al puerto nativo HDMI 1 con 120Hz, VRR, ALLM y Game Optimizer intactos.',
      badges: ['120Hz', 'VRR / ALLM', 'Game Optimizer'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 70% 22%, #153485 0%, #0c1738 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #1a3d9c 0%, #0d1d4d 100%)',
      cards: [
        { tag: 'MODO JUEGO', title: '120Hz + VRR', sub: 'Baja latencia OLED C4' },
        { tag: 'SIMPLINK', title: 'HDMI 1 Nativo', sub: 'HDR / HGiG activo' },
      ],
    },
    'com.pplus.webapp.prod-intl': {
      kicker: 'PARAMOUNT+',
      desc: 'Cine de taquilla, series exclusivas y deportes en alta definición.',
      badges: ['4K UHD', 'Series', 'Cine'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 70% 22%, #0d449c 0%, #081c45 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #0c53d6 0%, #062b7a 100%)',
    },
    'tv.twitch.tv.starshot.lg': {
      kicker: 'TRANSMISIONES EN VIVO',
      desc: 'Esports, gaming y creadores en directo a 1080p60.',
      badges: ['En vivo', '60fps', 'Gaming'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 70% 22%, #4e228f 0%, #1d0e38 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #8b46ff 0%, #5b22b8 100%)',
    },
    'com.mubi': {
      kicker: 'CINE DE AUTOR',
      desc: 'Selección curada de cine independiente y clásicos restaurados.',
      badges: ['Cine curado', 'HD / 4K', 'Filmmaker'],
      heroBg: 'radial-gradient(ellipse 82% 95% at 70% 22%, #1e2d6e 0%, #0e1430 52%, #07080b 100%)',
      tileBg: 'linear-gradient(155deg, #1b2868 0%, #0d1438 100%)',
    },
  };

  const els = {
    viewport: document.getElementById('viewport'),
    heroBackdrop: document.getElementById('hero-backdrop'),
    heroKicker: document.getElementById('hero-kicker'),
    heroTitle: document.getElementById('hero-title'),
    heroDesc: document.getElementById('hero-desc'),
    heroBadges: document.getElementById('hero-badges'),
    weatherWidget: document.getElementById('weather-widget'),
    weatherCity: document.getElementById('weather-city'),
    weatherIcon: document.getElementById('weather-icon'),
    weatherTemp: document.getElementById('weather-temp'),
    weatherCond: document.getElementById('weather-cond'),
    weatherDetails: document.getElementById('weather-details'),
    scrollCue: document.getElementById('scroll-cue'),
    btnToggleWeather: document.getElementById('btn-toggle-weather'),
    btnInputsMenu: document.getElementById('btn-inputs-menu'),
    btnLiveTv: document.getElementById('btn-live-tv'),
    btnTvSettings: document.getElementById('btn-tv-settings'),
    clock: document.getElementById('clock'),
    spotifyBar: document.getElementById('spotify-bar'),
    spotifyCover: document.getElementById('spotify-cover'),
    spotifyLiveDot: document.getElementById('spotify-live-dot'),
    spotifyTrack: document.getElementById('spotify-track'),
    spotifyArtist: document.getElementById('spotify-artist'),
    spotifyProgressFill: document.getElementById('spotify-progress-fill'),
    btnSpPrev: document.getElementById('btn-sp-prev'),
    btnSpToggle: document.getElementById('btn-sp-toggle'),
    spToggleIcon: document.getElementById('sp-toggle-icon'),
    btnSpNext: document.getElementById('btn-sp-next'),
    btnSpotifySetup: document.getElementById('btn-spotify-setup'),
    btnRescan: document.getElementById('btn-rescan'),
    btnInfo: document.getElementById('btn-info'),
    btnInitialScan: document.getElementById('btn-initial-scan'),
    scanHint: document.getElementById('scan-hint'),
    btnToggleHidden: document.getElementById('btn-toggle-hidden'),
    btnNativeHome: document.getElementById('btn-native-home'),
    btnScreenOff: document.getElementById('btn-screen-off'),
    emptyState: document.getElementById('empty-state'),
    mainContent: document.getElementById('main-content'),
    sectionFavorites: document.getElementById('section-favorites'),
    favoritesGrid: document.getElementById('favorites-grid'),
    appsGrid: document.getElementById('apps-grid'),
    appsCount: document.getElementById('apps-count'),
    inputsModal: document.getElementById('inputs-modal'),
    inputsModalList: document.getElementById('inputs-modal-list'),
    btnCloseInputs: document.getElementById('btn-close-inputs'),
    infoModal: document.getElementById('info-modal'),
    modalSubtitle: document.getElementById('modal-subtitle'),
    modalBody: document.getElementById('modal-body'),
    btnCloseModal: document.getElementById('btn-close-modal'),
    actionModal: document.getElementById('app-action-modal'),
    actionModalIcon: document.getElementById('action-modal-icon'),
    actionModalTitle: document.getElementById('action-modal-title'),
    actionModalSub: document.getElementById('action-modal-sub'),
    actionBtnMove: document.getElementById('action-btn-move'),
    actionBtnFav: document.getElementById('action-btn-fav'),
    actionBtnHide: document.getElementById('action-btn-hide'),
    actionBtnOpen: document.getElementById('action-btn-open'),
    actionBtnUninstall: document.getElementById('action-btn-uninstall'),
    actionBtnCancel: document.getElementById('action-btn-cancel'),
    moveBanner: document.getElementById('move-banner'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(msg, duration = 2400) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, duration);
  }

  function updateClock() {
    const now = new Date();
    els.clock.textContent = now.toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  function callLuna(uri, params = {}) {
    return new Promise((resolve, reject) => {
      if (!BridgeCtor) {
        reject(new Error('WebOSServiceBridge no disponible'));
        return;
      }
      const bridge = new BridgeCtor();
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          try {
            bridge.cancel();
          } catch {
            // ignore
          }
          reject(new Error(`Timeout en ${uri}`));
        }
      }, 10000);

      bridge.onservicecallback = (raw) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        let parsed = {};
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = { returnValue: false, errorText: raw };
        }
        if (parsed.returnValue === false) {
          reject(new Error(parsed.errorText || parsed.error || 'Error del servicio webOS'));
        } else {
          resolve(parsed);
        }
      };

      try {
        bridge.call(uri, JSON.stringify(params));
      } catch (err) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    });
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Error HTTP ${res.status}`);
    }
    return data;
  }

  function resolveIconSrc(localPath, originalUrl) {
    if (localPath) {
      return IS_WEBOS ? localPath.replace(/^\/+/, '') : localPath;
    }
    return originalUrl || '';
  }

  function loadLocalPrefs() {
    try {
      const raw = localStorage.getItem(LS_PREFS_KEY) || localStorage.getItem('home_lg_tv_prefs_v2');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
          hidden: Array.isArray(parsed.hidden) ? parsed.hidden : [],
          order: Array.isArray(parsed.order) ? parsed.order : [],
          showWeather: parsed.showWeather !== false,
        };
      }
    } catch {
      // ignore
    }
    return { favorites: [], hidden: [], order: [], showWeather: true };
  }

  function saveLocalPrefs(prefs) {
    try {
      localStorage.setItem(LS_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }

  // Lista unificada y ordenada de todas las apps visibles (posiciones 0..4 = Top 5 Dock; 5..N = filas inferiores)
  function getOrderedApps() {
    const allApps = (state.inventory?.apps || []).filter((a) => a && a.id !== 'com.local.homelgtv');
    const byId = new Map(allApps.map((a) => [a.id, a]));
    const hiddenSet = new Set(state.preferences.hidden);
    const seen = new Set();
    const orderedIds = [];

    // 1. Orden personalizado guardado por el usuario
    if (Array.isArray(state.preferences.order) && state.preferences.order.length > 0) {
      for (const id of state.preferences.order) {
        if (byId.has(id) && !seen.has(id)) {
          seen.add(id);
          orderedIds.push(id);
        }
      }
    } else {
      // 2. Si aún no hay orden personalizado, poner favoritos / preferidos primero
      const seed = [...(state.preferences.favorites || []), ...PREFERRED_DEFAULT_APPS];
      for (const id of seed) {
        if (byId.has(id) && !seen.has(id)) {
          seen.add(id);
          orderedIds.push(id);
        }
      }
    }

    // 3. Resto de apps nuevas o no listadas
    for (const app of allApps) {
      if (!seen.has(app.id)) {
        seen.add(app.id);
        orderedIds.push(app.id);
      }
    }

    const visibleApps = orderedIds
      .map((id) => byId.get(id))
      .filter((app) => app && (!hiddenSet.has(app.id) || state.showHidden));

    return {
      visibleApps,
      allOrderedIds: orderedIds,
      hiddenCount: allApps.filter((a) => hiddenSet.has(a.id)).length,
    };
  }

  function initials(title) {
    const words = String(title || '?').trim().split(/\s+/);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return String(title || '?').slice(0, 2).toUpperCase();
  }

  function createMonogram(title) {
    const div = document.createElement('div');
    div.className = 'tile-monogram';
    div.textContent = initials(title);
    return div;
  }

  function updateHeroForApp(app) {
    if (!app) return;
    const theme = APP_THEMES[app.id];
    const accentColor = app.bgColor && app.bgColor !== '#000000' ? app.bgColor : '#25344f';

    els.heroBackdrop.style.background =
      theme?.heroBg ||
      `radial-gradient(ellipse 82% 95% at 70% 24%, ${accentColor}99 0%, #141824 54%, #07080b 100%)`;

    els.heroKicker.textContent = theme?.kicker || (app.systemApp ? 'SISTEMA LG WEBOS' : 'APLICACIÓN');
    els.heroTitle.textContent = app.title;
    els.heroDesc.textContent =
      theme?.desc || 'Presiona OK para abrir al instante o mantén presionado OK 2 segundos para cambiar de sitio u ocultar.';

    const badges = theme?.badges || ['LG OLED C4', 'Apertura rápida', 'Sin publicidad'];
    els.heroBadges.innerHTML = badges.map((b) => `<span class="hero-badge">${b}</span>`).join('');
  }

  // ================= WIDGET OPCIONAL DE CLIMA (OPEN-METEO) =================
  function describeWeatherCode(code, isDay) {
    if (code === 0) return { label: isDay ? 'Despejado' : 'Noche despejada', kind: isDay ? 'sun' : 'moon' };
    if (code === 1 || code === 2) return { label: 'Parcialmente nublado', kind: isDay ? 'partly' : 'moonCloud' };
    if (code === 3) return { label: 'Nublado', kind: 'cloud' };
    if (code === 45 || code === 48) return { label: 'Niebla', kind: 'cloud' };
    if ([51, 53, 55, 56, 57, 61, 63, 65, 80, 81, 82].includes(code)) return { label: 'Lluvia', kind: 'rain' };
    if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: 'Nieve', kind: 'cloud' };
    if ([95, 96, 99].includes(code)) return { label: 'Tormenta eléctrica', kind: 'storm' };
    return { label: 'Clima actual', kind: isDay ? 'partly' : 'cloud' };
  }

  function getWeatherSvg(kind) {
    if (kind === 'sun') {
      return '<svg viewBox="0 0 64 64" width="64" height="64"><circle cx="32" cy="32" r="14" fill="#FFD60A"/><g stroke="#FFD60A" stroke-width="4" stroke-linecap="round"><line x1="32" y1="6" x2="32" y2="12"/><line x1="32" y1="52" x2="32" y2="58"/><line x1="6" y1="32" x2="12" y2="32"/><line x1="52" y1="32" x2="58" y2="32"/><line x1="13.6" y1="13.6" x2="17.8" y2="17.8"/><line x1="46.2" y1="46.2" x2="50.4" y2="50.4"/><line x1="50.4" y1="13.6" x2="46.2" y2="17.8"/><line x1="17.8" y1="46.2" x2="13.6" y2="50.4"/></g></svg>';
    }
    if (kind === 'moon' || kind === 'moonCloud') {
      return '<svg viewBox="0 0 64 64" width="64" height="64"><path d="M40 14a18 18 0 1 0 10 32.8A19 19 0 0 1 40 14z" fill="#E5E5EA"/></svg>';
    }
    if (kind === 'partly') {
      return '<svg viewBox="0 0 64 64" width="64" height="64"><circle cx="24" cy="24" r="11" fill="#FFD60A"/><path d="M22 48h25a11 11 0 0 0 1-22 14 14 0 0 0-27 3A9.5 9.5 0 0 0 22 48z" fill="#F2F2F7"/></svg>';
    }
    if (kind === 'rain') {
      return '<svg viewBox="0 0 64 64" width="64" height="64"><path d="M18 39h29a10 10 0 0 0 1-20 14 14 0 0 0-27 2A9 9 0 0 0 18 39z" fill="#D1D1D6"/><g stroke="#64D2FF" stroke-width="3.8" stroke-linecap="round"><line x1="23" y1="46" x2="19" y2="55"/><line x1="34" y1="46" x2="30" y2="55"/><line x1="45" y1="46" x2="41" y2="55"/></g></svg>';
    }
    if (kind === 'storm') {
      return '<svg viewBox="0 0 64 64" width="64" height="64"><path d="M18 38h29a10 10 0 0 0 1-20 14 14 0 0 0-27 2A9 9 0 0 0 18 38z" fill="#AEAEB2"/><polygon points="34,40 25,52 32,52 29,60 41,47 34,47" fill="#FFD60A"/></svg>';
    }
    return '<svg viewBox="0 0 64 64" width="64" height="64"><path d="M18 44h29a10.5 10.5 0 0 0 1-21 14.5 14.5 0 0 0-28 2A9.5 9.5 0 0 0 18 44z" fill="#E5E5EA"/></svg>';
  }

  function renderWeatherWidget() {
    const enabled = state.preferences.showWeather !== false;
    els.btnToggleWeather.textContent = enabled ? 'Clima: Activado' : 'Clima: Oculto';
    if (!enabled || !state.weather || state.weather.temp === null) {
      els.weatherWidget.classList.add('hidden');
      return;
    }
    const w = state.weather;
    const info = describeWeatherCode(w.code, w.isDay);
    els.weatherCity.textContent = w.city || 'Clima';
    els.weatherTemp.textContent = `${w.temp}°`;
    els.weatherCond.textContent = info.label;
    els.weatherIcon.innerHTML = getWeatherSvg(info.kind);

    const parts = [];
    if (w.high !== null && w.low !== null) parts.push(`Máx ${w.high}° · Mín ${w.low}°`);
    if (w.humidity !== null) parts.push(`Humedad ${w.humidity}%`);
    if (w.wind !== null) parts.push(`${w.wind} km/h`);
    els.weatherDetails.textContent = parts.join(' · ');
    els.weatherWidget.classList.remove('hidden');
  }

  async function fetchWeather() {
    if (state.preferences.showWeather === false) {
      renderWeatherWidget();
      return;
    }
    try {
      const data = IS_WEBOS ? await callLuna(`${SERVICE_URI}/weather`, {}) : await api('/api/weather');
      if (data && typeof data.temp === 'number') {
        state.weather = data;
        renderWeatherWidget();
      }
    } catch {
      // Silencioso si no hay red
    }
  }

  function toggleWeatherWidget() {
    const next = state.preferences.showWeather === false;
    state.preferences.showWeather = next;
    persistPreferences();
    renderWeatherWidget();
    if (next) {
      fetchWeather();
      showToast('Widget de clima activado', 1800);
    } else {
      showToast('Widget de clima ocultado (puedes activarlo abajo en Clima)', 2600);
    }
  }

  // ================= MODO CAMBIAR DE SITIO (REORDENAR APPS) =================
  function startMoveMode(appId) {
    const { visibleApps } = getOrderedApps();
    const visibleIds = visibleApps.map((a) => a.id);
    state.moveBackupOrder = [...(state.preferences.order || [])];
    state.preferences.order = visibleIds;
    state.movingAppId = appId;
    state.moveReadyAt = Date.now() + 350;
    els.moveBanner.classList.remove('hidden');
    render();
    focusTileById(appId);
  }

  function focusTileById(appId) {
    const tile = document.querySelector(`.tile[data-app-id="${CSS.escape(appId)}"]`);
    if (tile) {
      tile.focus();
      const idx = getAppTiles().indexOf(tile);
      if (idx >= 0 && idx < DOCK_SIZE) {
        els.viewport.scrollTop = 0;
      } else {
        tile.scrollIntoView({ block: 'center' });
      }
    }
  }

  function moveAppStep(direction) {
    if (!state.movingAppId) return;
    const { visibleApps } = getOrderedApps();
    const ids = visibleApps.map((a) => a.id);
    const idx = ids.indexOf(state.movingAppId);
    if (idx === -1) return;

    let targetIdx = idx;
    if (direction === 'ArrowLeft') targetIdx = Math.max(0, idx - 1);
    else if (direction === 'ArrowRight') targetIdx = Math.min(ids.length - 1, idx + 1);
    else if (direction === 'ArrowUp') targetIdx = Math.max(0, idx - COLS);
    else if (direction === 'ArrowDown') targetIdx = Math.min(ids.length - 1, idx + COLS);

    if (targetIdx === idx) return;

    const [moved] = ids.splice(idx, 1);
    ids.splice(targetIdx, 0, moved);
    state.preferences.order = ids;
    render();
    focusTileById(state.movingAppId);
  }

  function finishMoveMode(save) {
    const appId = state.movingAppId;
    state.movingAppId = null;
    els.moveBanner.classList.add('hidden');
    if (save) {
      state.moveBackupOrder = null;
      persistPreferences();
      render();
      showToast('Posición guardada', 1800);
    } else {
      if (Array.isArray(state.moveBackupOrder)) {
        state.preferences.order = state.moveBackupOrder;
      }
      state.moveBackupOrder = null;
      render();
      showToast('Movimiento cancelado', 1600);
    }
    if (appId) focusTileById(appId);
  }

  // ================= SPOTIFY BAR =================
  function renderSpotifyBar() {
    const sp = state.spotify;
    if (!sp || !sp.configured || !sp.active || !sp.track) {
      els.spotifyBar.classList.add('hidden');
      return;
    }
    const t = sp.track;
    els.spotifyBar.classList.remove('hidden');
    if (t.image) {
      els.spotifyCover.src = t.image;
      els.spotifyCover.classList.remove('hidden');
    } else {
      els.spotifyCover.classList.add('hidden');
    }
    els.spotifyTrack.textContent = t.name || 'Spotify';
    els.spotifyArtist.textContent = t.device ? `${t.artist} · ${t.device}` : t.artist;
    els.spotifyLiveDot.classList.toggle('paused', !sp.isPlaying);

    const pct = t.durationMs > 0 ? Math.min(100, Math.max(0, (t.progressMs / t.durationMs) * 100)) : 0;
    els.spotifyProgressFill.style.width = `${pct.toFixed(1)}%`;

    els.spToggleIcon.innerHTML = sp.isPlaying
      ? '<path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z"></path>'
      : '<path d="M8 5v14l11-7z"></path>';
  }

  async function pollSpotify() {
    if (document.hidden) return;
    try {
      const res = IS_WEBOS ? await callLuna(`${SERVICE_URI}/spotifyState`, {}) : await api('/api/spotify/state');
      state.spotify = {
        configured: Boolean(res.configured),
        active: Boolean(res.active),
        isPlaying: Boolean(res.isPlaying),
        track: res.track || null,
      };
      renderSpotifyBar();
    } catch {
      // Silencioso
    }
  }

  async function controlSpotify(action) {
    try {
      const res = IS_WEBOS
        ? await callLuna(`${SERVICE_URI}/spotifyControl`, { action })
        : await api('/api/spotify/control', { method: 'POST', body: JSON.stringify({ action }) });
      state.spotify = {
        configured: Boolean(res.configured),
        active: Boolean(res.active),
        isPlaying: Boolean(res.isPlaying),
        track: res.track || null,
      };
      renderSpotifyBar();
    } catch (err) {
      showToast(`Spotify: ${err.message}`, 3000);
    }
  }

  function openSpotifySetupModal() {
    const isLinked = Boolean(state.spotify.configured);
    els.modalSubtitle.textContent = isLinked
      ? 'Spotify Premium vinculado en tu televisor'
      : 'Vincula tu cuenta Spotify Premium';
    els.modalBody.innerHTML = `
      <div class="kv-grid">
        <div class="kv-item">
          <div class="kv-label">Estado</div>
          <div class="kv-val">${isLinked ? 'Conectado (Spotify Connect)' : 'Pendiente de vincular'}</div>
        </div>
        <div class="kv-item">
          <div class="kv-label">Reproducción actual</div>
          <div class="kv-val">${state.spotify.track ? `${state.spotify.track.name} — ${state.spotify.track.artist}` : 'Sin música activa'}</div>
        </div>
      </div>
      <div class="kv-item">
        <div class="kv-label">Cómo usar la barra flotante sin cortes</div>
        <div class="kv-val" style="line-height:1.55;font-weight:400;margin-top:6px;">
          Reproduce Spotify desde tu celular o Mac conectado a tu <strong>Sony Barra de Sonido (HT-S40R)</strong> por Bluetooth o Spotify Connect. La barra aparecerá automáticamente arriba en Home LG TV con carátula, título, progreso y controles.
        </div>
      </div>
    `;
    els.infoModal.classList.remove('hidden');
  }

  // ================= LONG-PRESS (2s OK) =================
  let holdTimer = null;
  let holdTargetBtn = null;
  let holdTriggered = false;
  let suppressTileClickUntil = 0;

  function cancelHold() {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (holdTargetBtn) {
      holdTargetBtn.classList.remove('holding');
      holdTargetBtn = null;
    }
  }

  function startHold(btn, app) {
    cancelHold();
    holdTriggered = false;
    holdTargetBtn = btn;
    btn.classList.add('holding');
    holdTimer = setTimeout(() => {
      holdTimer = null;
      holdTriggered = true;
      suppressTileClickUntil = Date.now() + 1200;
      const target = holdTargetBtn;
      if (holdTargetBtn) {
        holdTargetBtn.classList.remove('holding');
        holdTargetBtn = null;
      }
      openActionModal(app, target);
    }, LONG_PRESS_MS);
  }

  function openActionModal(app, returnFocusEl) {
    const { visibleApps } = getOrderedApps();
    const idx = visibleApps.findIndex((a) => a.id === app.id);
    const inDock = idx >= 0 && idx < DOCK_SIZE;
    const isHidden = state.preferences.hidden.includes(app.id);

    state.actionModalApp = app;
    state.lastFocusedBeforeModal = returnFocusEl || document.activeElement;
    state.modalLockedUntilRelease = true;
    state.modalReadyAt = Date.now() + 450;

    els.actionModalTitle.textContent = app.title;
    els.actionModalSub.textContent = 'Suelta el botón OK y elige una opción';
    els.actionModalIcon.innerHTML = '';
    const iconSrc = resolveIconSrc(app.iconLocal, app.iconOriginal);
    if (iconSrc) {
      const img = document.createElement('img');
      img.src = iconSrc;
      img.alt = app.title;
      els.actionModalIcon.appendChild(img);
    } else {
      els.actionModalIcon.textContent = initials(app.title);
    }

    els.actionBtnFav.textContent = inDock ? '★ Mover fuera del Top 5' : '★ Subir al Dock (Top 5)';
    els.actionBtnHide.textContent = isHidden ? 'Restaurar a este Home' : 'Quitar de este Home (ocultar)';

    els.actionModal.classList.remove('hidden');
    setTimeout(() => {
      if (!els.actionModal.classList.contains('hidden')) {
        els.actionBtnMove.focus();
      }
    }, 60);
  }

  function isModalActionAllowed() {
    return !state.modalLockedUntilRelease && Date.now() >= state.modalReadyAt;
  }

  function closeActionModal(restoreFocus = true) {
    els.actionModal.classList.add('hidden');
    state.actionModalApp = null;
    state.modalLockedUntilRelease = false;
    if (restoreFocus) {
      if (state.lastFocusedBeforeModal && document.body.contains(state.lastFocusedBeforeModal)) {
        state.lastFocusedBeforeModal.focus();
      } else {
        const first = document.querySelector('#favorites-grid .focusable') || document.querySelector('.focusable');
        if (first) first.focus();
      }
    }
    state.lastFocusedBeforeModal = null;
  }

  // ================= MODAL DE ENTRADAS DEL TV =================
  function openInputsModal() {
    const inputs = state.inventory?.inputs || [];
    state.lastFocusedBeforeModal = document.activeElement;
    els.inputsModalList.innerHTML = '';

    if (inputs.length === 0) {
      els.inputsModalList.innerHTML = '<div class="kv-item"><div class="kv-val">No se detectaron entradas externas.</div></div>';
    } else {
      for (const inp of inputs) {
        els.inputsModalList.appendChild(createInputCard(inp));
      }
    }

    els.inputsModal.classList.remove('hidden');
    setTimeout(() => {
      const first = els.inputsModalList.querySelector('.focusable-inputs') || els.btnCloseInputs;
      if (first) first.focus();
    }, 50);
  }

  function closeInputsModal() {
    els.inputsModal.classList.add('hidden');
    if (state.lastFocusedBeforeModal && document.body.contains(state.lastFocusedBeforeModal)) {
      state.lastFocusedBeforeModal.focus();
    } else {
      els.btnInputsMenu.focus();
    }
    state.lastFocusedBeforeModal = null;
  }

  function getTileBackground(app) {
    const theme = APP_THEMES[app.id];
    if (theme?.tileBg) return theme.tileBg;
    const c = app.iconColor || app.bgColor;
    if (c && c !== '#000000' && c !== '#1c1c1e') {
      return `linear-gradient(155deg, ${c} 0%, #15171e 110%)`;
    }
    return 'linear-gradient(155deg, #252934 0%, #14171f 100%)';
  }

  function createAppTile(app, { isHidden, isRunning }) {
    const btn = document.createElement('button');
    btn.className = 'tile focusable';
    if (isRunning) btn.classList.add('is-running');
    if (isHidden) btn.classList.add('is-hidden-app');
    if (state.movingAppId === app.id) btn.classList.add('is-moving');
    btn.dataset.appId = app.id;

    const artwork = document.createElement('div');
    artwork.className = 'tile-artwork';
    artwork.style.background = getTileBackground(app);

    if (state.movingAppId === app.id) {
      const badge = document.createElement('span');
      badge.className = 'moving-badge';
      badge.textContent = '⇄ Moviendo';
      artwork.appendChild(badge);
    } else if (isRunning) {
      const badge = document.createElement('span');
      badge.className = 'running-badge';
      badge.textContent = 'En uso';
      artwork.appendChild(badge);
    }

    const iconSrc = resolveIconSrc(app.iconLocal, app.iconOriginal);
    if (iconSrc) {
      const img = document.createElement('img');
      img.className = 'tile-icon';
      img.src = iconSrc;
      img.alt = app.title;
      img.loading = 'lazy';
      img.onerror = () => {
        img.replaceWith(createMonogram(app.title));
      };
      artwork.appendChild(img);
    } else {
      artwork.appendChild(createMonogram(app.title));
    }

    const title = document.createElement('span');
    title.className = 'tile-title';
    title.textContent = app.title;

    btn.appendChild(artwork);
    btn.appendChild(title);

    btn.addEventListener('focus', () => updateHeroForApp(app));
    btn.addEventListener('mouseenter', () => {
      if (!state.movingAppId) updateHeroForApp(app);
    });

    btn.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || state.movingAppId) return;
      startHold(btn, app);
    });
    btn.addEventListener('mouseup', cancelHold);
    btn.addEventListener('mouseleave', cancelHold);

    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        if (state.movingAppId) {
          if (Date.now() >= state.moveReadyAt) finishMoveMode(true);
          return;
        }
        if (!e.repeat && !holdTimer && !holdTriggered) {
          startHold(btn, app);
        }
      }
    });
    btn.addEventListener('keyup', (e) => {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        if (state.movingAppId) return;
        const stillWaiting = Boolean(holdTimer);
        const alreadyOpened = holdTriggered;
        cancelHold();
        holdTriggered = false;
        if (stillWaiting && !alreadyOpened && Date.now() >= suppressTileClickUntil) {
          launchApp(app);
        }
      }
    });

    btn.addEventListener('click', () => {
      if (state.movingAppId) {
        if (Date.now() >= state.moveReadyAt) finishMoveMode(true);
        return;
      }
      if (Date.now() < suppressTileClickUntil || holdTriggered) return;
      launchApp(app);
    });

    return btn;
  }

  function createInputCard(input) {
    const btn = document.createElement('button');
    btn.className = 'input-card focusable-inputs';
    btn.dataset.inputId = input.id;

    const left = document.createElement('div');
    left.className = 'input-card-left';

    const iconBox = document.createElement('div');
    iconBox.className = 'input-icon-box';
    const iconSrc = resolveIconSrc(input.iconLocal, input.iconOriginal);
    if (iconSrc) {
      const img = document.createElement('img');
      img.src = iconSrc;
      img.alt = input.label;
      img.onerror = () => {
        iconBox.innerHTML =
          '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h10" stroke-linecap="round"/></svg>';
      };
      iconBox.appendChild(img);
    } else {
      iconBox.innerHTML =
        '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h10" stroke-linecap="round"/></svg>';
    }

    const meta = document.createElement('div');
    meta.className = 'input-meta';
    const label = document.createElement('div');
    label.className = 'input-label';
    label.textContent = input.label || input.id;
    const sub = document.createElement('div');
    sub.className = 'input-id';
    sub.textContent = input.port ? `${input.id} · Puerto ${input.port}` : input.id;
    meta.appendChild(label);
    meta.appendChild(sub);

    left.appendChild(iconBox);
    left.appendChild(meta);

    const right = document.createElement('div');
    const plugged = Boolean(input.connected || input.raw?.hdmiPlugIn);
    const statusText = input.connected ? 'Activo' : plugged ? 'Conectado' : 'Libre';
    right.className = `input-state${plugged ? ' connected' : ''}`;
    right.innerHTML = `<span class="input-dot"></span><span>${statusText}</span>`;

    btn.appendChild(left);
    btn.appendChild(right);

    btn.addEventListener('click', () => {
      closeInputsModal();
      switchInput(input);
    });
    return btn;
  }

  function render() {
    const inv = state.inventory;
    if (!inv) {
      els.emptyState.classList.remove('hidden');
      els.mainContent.classList.add('hidden');
      return;
    }

    els.emptyState.classList.add('hidden');
    els.mainContent.classList.remove('hidden');

    const fgId = state.live.foregroundApp?.appId || inv?.state?.foregroundApp?.appId || null;
    const hiddenSet = new Set(state.preferences.hidden);
    const { visibleApps, hiddenCount } = getOrderedApps();

    const dockApps = visibleApps.slice(0, DOCK_SIZE);
    const gridApps = visibleApps.slice(DOCK_SIZE);

    els.favoritesGrid.innerHTML = '';
    for (const app of dockApps) {
      els.favoritesGrid.appendChild(
        createAppTile(app, {
          isHidden: hiddenSet.has(app.id),
          isRunning: fgId === app.id,
        })
      );
    }

    if (!state.movingAppId && dockApps[0]) {
      updateHeroForApp(dockApps[0]);
    } else if (state.movingAppId) {
      const mApp = visibleApps.find((a) => a.id === state.movingAppId);
      if (mApp) updateHeroForApp(mApp);
    }

    els.btnToggleHidden.classList.toggle('hidden', hiddenCount === 0);
    els.btnToggleHidden.textContent = state.showHidden
      ? `Ocultar (${hiddenCount})`
      : `Mostrar ocultas (${hiddenCount})`;

    els.appsGrid.innerHTML = '';
    for (const app of gridApps) {
      els.appsGrid.appendChild(
        createAppTile(app, {
          isHidden: hiddenSet.has(app.id),
          isRunning: fgId === app.id,
        })
      );
    }
    els.appsCount.textContent = `${gridApps.length} apps`;
    renderSpotifyBar();
    renderWeatherWidget();
  }

  async function persistPreferences() {
    saveLocalPrefs(state.preferences);
    if (IS_WEBOS) return;
    try {
      await api('/api/preferences', {
        method: 'POST',
        body: JSON.stringify(state.preferences),
      });
    } catch (err) {
      showToast(`Error guardando preferencias: ${err.message}`);
    }
  }

  function toggleDockPlacement(appId) {
    const { visibleApps } = getOrderedApps();
    const ids = visibleApps.map((a) => a.id);
    const idx = ids.indexOf(appId);
    if (idx === -1) return;
    const [item] = ids.splice(idx, 1);
    if (idx < DOCK_SIZE) {
      // Mover fuera del Top 5 (al inicio de la segunda fila)
      ids.splice(Math.min(DOCK_SIZE, ids.length), 0, item);
      showToast('Movida fuera del Top 5', 1800);
    } else {
      // Subir al primer lugar del Top 5 Dock
      ids.unshift(item);
      showToast('Subida al Dock (Top 5)', 1800);
    }
    state.preferences.order = ids;
    render();
    persistPreferences();
    focusTileById(appId);
  }

  function toggleHidden(appId) {
    const hidden = new Set(state.preferences.hidden);
    const nowHidden = !hidden.has(appId);
    if (nowHidden) hidden.add(appId);
    else hidden.delete(appId);
    state.preferences.hidden = [...hidden];
    render();
    persistPreferences();
    showToast(nowHidden ? 'App quitada de este Home' : 'App restaurada al Home', 2200);
  }

  async function launchApp(app) {
    showToast(`Abriendo ${app.title}…`, 1800);
    try {
      if (IS_WEBOS) {
        await callLuna(`${SERVICE_URI}/launch`, { id: app.id });
      } else {
        await api('/api/launch', {
          method: 'POST',
          body: JSON.stringify({ id: app.id }),
        });
      }
      state.live.foregroundApp = { appId: app.id };
    } catch (err) {
      showToast(`No se pudo abrir ${app.title}: ${err.message}`, 3500);
    }
  }

  async function switchInput(input) {
    showToast(`Cambiando a ${input.label || input.id}…`, 1800);
    try {
      if (IS_WEBOS) {
        await callLuna(`${SERVICE_URI}/switchInput`, { inputId: input.id });
      } else {
        await api('/api/input', {
          method: 'POST',
          body: JSON.stringify({ inputId: input.id }),
        });
      }
    } catch (err) {
      showToast(`Error cambiando entrada: ${err.message}`, 3500);
    }
  }

  async function triggerSystem(action, label) {
    showToast(label, 1800);
    try {
      if (IS_WEBOS) {
        await callLuna(`${SERVICE_URI}/system`, { action });
      } else {
        await api('/api/system', {
          method: 'POST',
          body: JSON.stringify({ action }),
        });
      }
    } catch (err) {
      showToast(`Error: ${err.message}`, 3200);
    }
  }

  function applyLiveRefreshData(res) {
    if (!state.inventory || !res) return;
    const bundledApps = window.__BUNDLED_INVENTORY__?.apps || [];
    const bundledInputs = window.__BUNDLED_INVENTORY__?.inputs || [];
    const existingAppMap = new Map([...bundledApps, ...(state.inventory.apps || [])].map((a) => [a.id, a]));
    const existingInpMap = new Map([...bundledInputs, ...(state.inventory.inputs || [])].map((i) => [i.id, i]));

    if (Array.isArray(res.apps) && res.apps.length > 0) {
      state.inventory.apps = res.apps
        .filter((a) => a && a.id !== 'com.local.homelgtv')
        .map((a) => ({
          ...a,
          iconLocal: existingAppMap.get(a.id)?.iconLocal || null,
        }));
      state.inventory.counts = state.inventory.counts || {};
      state.inventory.counts.launchPoints = state.inventory.apps.length;
    }
    if (Array.isArray(res.inputs) && res.inputs.length > 0) {
      state.inventory.inputs = res.inputs.map((i) => ({
        ...i,
        iconLocal: existingInpMap.get(i.id)?.iconLocal || null,
      }));
      state.inventory.counts = state.inventory.counts || {};
      state.inventory.counts.externalInputs = state.inventory.inputs.length;
    }
    if (res.volume) state.live.volume = res.volume;
    state.live.connected = true;

    try {
      localStorage.setItem(
        LS_CACHE_KEY,
        JSON.stringify({
          updatedAt: Date.now(),
          apps: state.inventory.apps,
          inputs: state.inventory.inputs,
        })
      );
    } catch {
      // ignore
    }
    render();
  }

  async function syncLiveAppsSilent() {
    if (!IS_WEBOS) return;
    try {
      const res = await callLuna(`${SERVICE_URI}/refresh`, {});
      applyLiveRefreshData(res);
    } catch {
      // ignore
    }
  }

  async function runScan() {
    if (els.btnInitialScan) els.btnInitialScan.disabled = true;
    try {
      if (IS_WEBOS) {
        showToast('Actualizando apps y puertos del TV…');
        const res = await callLuna(`${SERVICE_URI}/refresh`, {});
        applyLiveRefreshData(res);
        showToast('Apps y puertos actualizados');
      } else {
        await api('/api/scan', { method: 'POST' });
        await loadInventory();
        showToast('Inventario actualizado');
      }
    } catch (err) {
      showToast(`Error actualizando: ${err.message}`, 4000);
    } finally {
      if (els.btnInitialScan) els.btnInitialScan.disabled = false;
    }
  }

  async function loadInventory() {
    if (IS_WEBOS) {
      state.paired = true;
      const bundled = window.__BUNDLED_INVENTORY__ ? JSON.parse(JSON.stringify(window.__BUNDLED_INVENTORY__)) : null;
      state.inventory = bundled;

      try {
        const cachedRaw = localStorage.getItem(LS_CACHE_KEY);
        if (cachedRaw && state.inventory) {
          const cached = JSON.parse(cachedRaw);
          if (Array.isArray(cached.apps) && cached.apps.length > 0) state.inventory.apps = cached.apps;
          if (Array.isArray(cached.inputs) && cached.inputs.length > 0) state.inventory.inputs = cached.inputs;
        }
      } catch {
        // ignore
      }

      state.preferences = loadLocalPrefs();
      state.live.connected = true;
      render();
      setTimeout(() => {
        const first = getAppTiles()[0];
        if (first) first.focus();
      }, 60);

      syncLiveAppsSilent();
      pollSpotify();
      fetchWeather();
      return;
    }

    try {
      const data = await api('/api/inventory');
      state.paired = data.paired;
      state.tvIp = data.tvIp;
      state.inventory = data.inventory;
      state.preferences = {
        favorites: data.preferences?.favorites || [],
        hidden: data.preferences?.hidden || [],
        order: data.preferences?.order || [],
        showWeather: data.preferences?.showWeather !== false,
      };
      state.live = data.live || { connected: false, volume: null, foregroundApp: null };
      render();
      pollSpotify();
      fetchWeather();
    } catch (err) {
      showToast(`Error cargando datos: ${err.message}`, 3500);
    }
  }

  function openInfoModal() {
    const inv = state.inventory;
    if (!inv) {
      showToast('Aún no hay respaldo.');
      return;
    }
    const sw = inv.tv?.swInfo || {};
    const sys = inv.tv?.systemInfo || {};
    els.modalSubtitle.textContent = `Último respaldo: ${new Date(inv.scannedAt).toLocaleString('es-ES')}`;

    const summaryItems = [
      ['Modelo', sw.model_name || sys.modelName || '—'],
      ['IP Local', inv.tv?.ip || '—'],
      ['MAC', inv.tv?.mac || '—'],
      ['Apps Visibles', String(inv.counts?.launchPoints ?? 0)],
      ['Apps Totales', String(inv.counts?.allApps ?? 0)],
      ['Puertos / Entradas', String(inv.counts?.externalInputs ?? 0)],
    ];

    els.modalBody.innerHTML = `
      <div class="kv-grid">
        ${summaryItems
          .map(
            ([k, v]) => `
          <div class="kv-item">
            <div class="kv-label">${k}</div>
            <div class="kv-val">${v}</div>
          </div>`
          )
          .join('')}
      </div>
      <div>
        <div class="kv-label" style="margin-bottom:8px;">Configuraciones respaldadas (solo lectura)</div>
        <pre class="json-box">${JSON.stringify(inv.settingsBackup || {}, null, 2)}</pre>
      </div>
    `;
    els.infoModal.classList.remove('hidden');
  }

  function closeInfoModal() {
    els.infoModal.classList.add('hidden');
  }

  // ================= NAVEGACIÓN DETERMINÍSTICA POR ZONAS =================
  function isVisible(el) {
    return Boolean(el && el.offsetParent !== null && !el.classList.contains('hidden'));
  }

  function getTopBarItems() {
    return [
      els.btnInputsMenu,
      els.btnLiveTv,
      ...(els.spotifyBar.classList.contains('hidden') ? [] : [els.btnSpPrev, els.btnSpToggle, els.btnSpNext]),
      els.btnTvSettings,
    ].filter(isVisible);
  }

  function getAppTiles() {
    return [
      ...els.favoritesGrid.querySelectorAll('.tile'),
      ...els.appsGrid.querySelectorAll('.tile'),
    ].filter(isVisible);
  }

  function getFooterItems() {
    return [
      els.btnToggleHidden,
      els.btnToggleWeather,
      els.btnSpotifySetup,
      els.btnRescan,
      els.btnInfo,
      els.btnNativeHome,
      els.btnScreenOff,
    ].filter(isVisible);
  }

  function moveFocus(direction) {
    // 0. Modo mover aplicación
    if (state.movingAppId) {
      moveAppStep(direction);
      return;
    }

    // 1. Modal de Entradas
    if (!els.inputsModal.classList.contains('hidden')) {
      const items = [...els.inputsModal.querySelectorAll('.focusable-inputs')];
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (direction === 'ArrowDown' || direction === 'ArrowRight') {
        items[(idx + 1) % items.length].focus();
      } else if (direction === 'ArrowUp' || direction === 'ArrowLeft') {
        items[(idx - 1 + items.length) % items.length].focus();
      }
      return;
    }

    // 2. Modal de Opciones (Long-Press)
    if (!els.actionModal.classList.contains('hidden')) {
      const modalBtns = [...els.actionModal.querySelectorAll('.focusable-modal')];
      if (!modalBtns.length) return;
      const idx = modalBtns.indexOf(document.activeElement);
      if (direction === 'ArrowDown') {
        modalBtns[(idx + 1) % modalBtns.length].focus();
      } else if (direction === 'ArrowUp') {
        modalBtns[(idx - 1 + modalBtns.length) % modalBtns.length].focus();
      }
      return;
    }

    const topItems = getTopBarItems();
    const tiles = getAppTiles();
    const footerItems = getFooterItems();
    const current = document.activeElement;

    // ZONA A: Barra superior (izquierda/derecha SIEMPRE se quedan dentro de la barra superior)
    const topIdx = topItems.indexOf(current);
    if (topIdx !== -1) {
      if (direction === 'ArrowLeft') {
        if (topIdx > 0) topItems[topIdx - 1].focus();
        return;
      }
      if (direction === 'ArrowRight') {
        if (topIdx < topItems.length - 1) topItems[topIdx + 1].focus();
        return;
      }
      if (direction === 'ArrowDown') {
        if (tiles.length > 0) {
          // Bajar a una columna proporcional del Top 5 Dock
          const col =
            topIdx === 0
              ? 0
              : topIdx === topItems.length - 1
                ? Math.min(COLS - 1, tiles.length - 1)
                : Math.min(Math.round((topIdx / Math.max(1, topItems.length - 1)) * (COLS - 1)), tiles.length - 1);
          tiles[col].focus();
        }
        return;
      }
      if (direction === 'ArrowUp') {
        els.viewport.scrollTop = 0;
        return;
      }
    }

    // ZONA B: Matriz continua de aplicaciones (5 por fila; derecha al final continúa en la 1ra de la siguiente fila)
    const tileIdx = tiles.indexOf(current);
    if (tileIdx !== -1) {
      if (direction === 'ArrowRight') {
        if (tileIdx + 1 < tiles.length) {
          const next = tiles[tileIdx + 1];
          next.focus();
          if (tileIdx + 1 < DOCK_SIZE) els.viewport.scrollTop = 0;
          else next.scrollIntoView({ block: 'center' });
        }
        return;
      }
      if (direction === 'ArrowLeft') {
        if (tileIdx - 1 >= 0) {
          const prev = tiles[tileIdx - 1];
          prev.focus();
          if (tileIdx - 1 < DOCK_SIZE) els.viewport.scrollTop = 0;
          else prev.scrollIntoView({ block: 'center' });
        }
        return;
      }
      if (direction === 'ArrowDown') {
        if (tileIdx + COLS < tiles.length) {
          const below = tiles[tileIdx + COLS];
          below.focus();
          below.scrollIntoView({ block: 'center' });
        } else {
          const currentRow = Math.floor(tileIdx / COLS);
          const lastRow = Math.floor((tiles.length - 1) / COLS);
          if (currentRow < lastRow) {
            const lastTile = tiles[tiles.length - 1];
            lastTile.focus();
            lastTile.scrollIntoView({ block: 'center' });
          } else if (footerItems.length > 0) {
            footerItems[0].focus();
            footerItems[0].scrollIntoView({ block: 'nearest' });
          }
        }
        return;
      }
      if (direction === 'ArrowUp') {
        if (tileIdx - COLS >= 0) {
          const above = tiles[tileIdx - COLS];
          above.focus();
          if (tileIdx - COLS < DOCK_SIZE) els.viewport.scrollTop = 0;
          else above.scrollIntoView({ block: 'center' });
        } else if (topItems.length > 0) {
          // Desde el Top 5 Dock hacia la barra superior
          const col = tileIdx % COLS;
          const targetTop =
            col <= 0
              ? 0
              : col >= COLS - 1
                ? topItems.length - 1
                : Math.min(Math.round((col / (COLS - 1)) * (topItems.length - 1)), topItems.length - 1);
          topItems[targetTop].focus();
          els.viewport.scrollTop = 0;
        }
        return;
      }
    }

    // ZONA C: Pie de página
    const footIdx = footerItems.indexOf(current);
    if (footIdx !== -1) {
      if (direction === 'ArrowLeft') {
        if (footIdx > 0) footerItems[footIdx - 1].focus();
        return;
      }
      if (direction === 'ArrowRight') {
        if (footIdx < footerItems.length - 1) footerItems[footIdx + 1].focus();
        return;
      }
      if (direction === 'ArrowUp' && tiles.length > 0) {
        const lastTile = tiles[tiles.length - 1];
        lastTile.focus();
        lastTile.scrollIntoView({ block: 'center' });
        return;
      }
    }

    // Si nada tenía foco aún, enfocar primera app del Dock
    if (tiles.length > 0) {
      tiles[0].focus();
      els.viewport.scrollTop = 0;
    } else if (topItems.length > 0) {
      topItems[0].focus();
    }
  }

  // Desbloquear modal al soltar OK/Enter o puntero
  window.addEventListener('keyup', (e) => {
    if ((e.key === 'Enter' || e.keyCode === 13) && state.modalLockedUntilRelease) {
      state.modalLockedUntilRelease = false;
      state.modalReadyAt = Date.now() + 200;
      els.actionModalSub.textContent = 'Elige una opción con las flechas y presiona OK';
    }
  });
  window.addEventListener('mouseup', () => {
    if (state.modalLockedUntilRelease) {
      state.modalLockedUntilRelease = false;
      state.modalReadyAt = Date.now() + 200;
      els.actionModalSub.textContent = 'Elige una opción';
    }
  });

  // Rueda del Magic Remote LG
  window.addEventListener(
    'wheel',
    (e) => {
      if (
        !els.actionModal.classList.contains('hidden') ||
        !els.inputsModal.classList.contains('hidden') ||
        !els.infoModal.classList.contains('hidden')
      ) {
        return;
      }
      e.preventDefault();
      let delta = e.deltaY;
      if (!delta && typeof e.wheelDelta === 'number') {
        delta = -e.wheelDelta;
      }
      const step = delta > 0 ? Math.max(160, delta * 2.2) : Math.min(-160, delta * 2.2);
      els.viewport.scrollTop += step;
    },
    { passive: false }
  );

  // Top Bar actions
  els.btnInputsMenu.addEventListener('click', openInputsModal);
  els.btnLiveTv.addEventListener('click', () => launchApp({ id: 'com.webos.app.livetv', title: 'TV en Vivo' }));
  els.btnTvSettings.addEventListener('click', () => triggerSystem('settings', 'Abriendo Configuración del TV LG…'));

  // Spotify bar actions
  els.btnSpPrev.addEventListener('click', () => controlSpotify('previous'));
  els.btnSpNext.addEventListener('click', () => controlSpotify('next'));
  els.btnSpToggle.addEventListener('click', () => controlSpotify(state.spotify.isPlaying ? 'pause' : 'play'));

  // Modals
  els.btnCloseInputs.addEventListener('click', closeInputsModal);
  els.inputsModal.addEventListener('click', (e) => {
    if (e.target === els.inputsModal) closeInputsModal();
  });

  els.actionBtnMove.addEventListener('click', () => {
    if (!state.actionModalApp || !isModalActionAllowed()) return;
    const appId = state.actionModalApp.id;
    closeActionModal(false);
    startMoveMode(appId);
  });
  els.actionBtnFav.addEventListener('click', () => {
    if (!state.actionModalApp || !isModalActionAllowed()) return;
    const appId = state.actionModalApp.id;
    closeActionModal(false);
    toggleDockPlacement(appId);
  });
  els.actionBtnOpen.addEventListener('click', () => {
    if (!state.actionModalApp || !isModalActionAllowed()) return;
    const app = state.actionModalApp;
    closeActionModal(true);
    launchApp(app);
  });
  els.actionBtnHide.addEventListener('click', () => {
    if (!state.actionModalApp || !isModalActionAllowed()) return;
    const appId = state.actionModalApp.id;
    closeActionModal(true);
    toggleHidden(appId);
  });
  els.actionBtnUninstall.addEventListener('click', () => {
    if (!isModalActionAllowed()) return;
    closeActionModal(true);
    triggerSystem('storageManager', 'Abriendo Gestor de Apps / Memoria del TV LG…');
  });
  els.actionBtnCancel.addEventListener('click', () => {
    if (!isModalActionAllowed()) return;
    closeActionModal(true);
  });
  els.actionModal.addEventListener('click', (e) => {
    if (e.target === els.actionModal && isModalActionAllowed()) closeActionModal(true);
  });

  els.btnToggleHidden.addEventListener('click', () => {
    state.showHidden = !state.showHidden;
    render();
  });
  els.weatherWidget.addEventListener('click', toggleWeatherWidget);
  els.btnToggleWeather.addEventListener('click', toggleWeatherWidget);
  els.scrollCue.addEventListener('click', () => {
    els.mainContent.scrollIntoView({ block: 'start' });
    const tiles = getAppTiles();
    if (tiles[DOCK_SIZE]) tiles[DOCK_SIZE].focus();
  });
  els.btnSpotifySetup.addEventListener('click', openSpotifySetupModal);
  els.btnRescan.addEventListener('click', runScan);
  els.btnInitialScan.addEventListener('click', runScan);
  els.btnInfo.addEventListener('click', openInfoModal);
  els.btnCloseModal.addEventListener('click', closeInfoModal);
  els.infoModal.addEventListener('click', (e) => {
    if (e.target === els.infoModal) closeInfoModal();
  });
  els.btnNativeHome.addEventListener('click', () => triggerSystem('home', 'Abriendo Home nativo de LG…'));
  els.btnScreenOff.addEventListener('click', () => triggerSystem('screenOff', 'Apagando pantalla del TV…'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.keyCode === 461) {
      if (state.movingAppId) {
        e.preventDefault();
        finishMoveMode(false);
        return;
      }
      if (!els.inputsModal.classList.contains('hidden')) {
        e.preventDefault();
        closeInputsModal();
        return;
      }
      if (!els.actionModal.classList.contains('hidden')) {
        e.preventDefault();
        closeActionModal(true);
        return;
      }
      if (!els.infoModal.classList.contains('hidden')) {
        e.preventDefault();
        closeInfoModal();
        return;
      }
      return;
    }

    if (!els.actionModal.classList.contains('hidden') && (e.key === 'Enter' || e.keyCode === 13)) {
      if (!isModalActionAllowed()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    if (e.key === 'PageDown' || e.keyCode === 34 || e.keyCode === 428) {
      e.preventDefault();
      els.viewport.scrollTop += 340;
      return;
    }
    if (e.key === 'PageUp' || e.keyCode === 33 || e.keyCode === 427) {
      e.preventDefault();
      els.viewport.scrollTop -= 340;
      return;
    }

    const dirMap = {
      37: 'ArrowLeft',
      38: 'ArrowUp',
      39: 'ArrowRight',
      40: 'ArrowDown',
    };
    const arrowKey = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ? e.key
      : dirMap[e.keyCode] || null;

    if (arrowKey) {
      e.preventDefault();
      cancelHold();
      moveFocus(arrowKey);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      if (IS_WEBOS) syncLiveAppsSilent();
      pollSpotify();
    }
  });

  updateClock();
  setInterval(updateClock, 15000);
  setInterval(pollSpotify, 4000);
  setInterval(fetchWeather, 15 * 60 * 1000);
  loadInventory();
})();
