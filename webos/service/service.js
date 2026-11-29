'use strict';

var fs = require('fs');
var os = require('os');
var path = require('path');
var tls = require('tls');
var http = require('http');
var https = require('https');
var querystring = require('querystring');
var crypto = require('crypto');
var EventEmitter = require('events').EventEmitter;
var Service = require('webos-service');

var service = new Service('com.local.homelgtv.service');

function detectLocalLanIp() {
  try {
    var ifaces = os.networkInterfaces();
    var names = Object.keys(ifaces);
    for (var i = 0; i < names.length; i++) {
      var list = ifaces[names[i]] || [];
      for (var j = 0; j < list.length; j++) {
        var addr = list[j];
        if (addr && addr.family === 'IPv4' && !addr.internal && addr.address) {
          return addr.address;
        }
      }
    }
  } catch (e) {
    // ignore
  }
  return null;
}

function loadConfig() {
  var lanIp = detectLocalLanIp();
  try {
    var raw = fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8');
    var parsed = JSON.parse(raw);
    if (lanIp) {
      parsed.tvHost = lanIp;
    }
    return parsed;
  } catch (e) {
    return { tvHost: lanIp || '192.168.0.4', tvPort: 3001, clientKey: '' };
  }
}

var MANIFEST = {
  manifestVersion: 1,
  appVersion: '1.1',
  signed: {
    created: '20140509',
    appId: 'com.lge.test',
    vendorId: 'com.lge',
    localizedAppNames: { '': 'Home LG TV', 'es-ES': 'Home LG TV' },
    localizedVendorNames: { '': 'Home LG TV' },
    permissions: [
      'TEST_SECURE',
      'CONTROL_INPUT_TEXT',
      'CONTROL_MOUSE_AND_KEYBOARD',
      'READ_INSTALLED_APPS',
      'READ_LGE_SDX',
      'READ_NOTIFICATIONS',
      'SEARCH',
      'WRITE_SETTINGS',
      'WRITE_NOTIFICATION_ALERT',
      'CONTROL_POWER',
      'READ_CURRENT_CHANNEL',
      'READ_RUNNING_APPS',
      'READ_UPDATE_INFO',
      'UPDATE_FROM_REMOTE_APP',
      'READ_LGE_TV_INPUT_EVENTS',
      'READ_TV_CURRENT_TIME',
    ],
    serial: '2f930e2d2cfe083771f68e4fe7bb07',
  },
  permissions: [
    'LAUNCH',
    'LAUNCH_WEBAPP',
    'APP_TO_APP',
    'CLOSE',
    'TEST_OPEN',
    'TEST_PROTECTED',
    'CONTROL_AUDIO',
    'CONTROL_DISPLAY',
    'CONTROL_INPUT_JOYSTICK',
    'CONTROL_INPUT_MEDIA_RECORDING',
    'CONTROL_INPUT_MEDIA_PLAYBACK',
    'CONTROL_INPUT_TV',
    'CONTROL_POWER',
    'READ_APP_STATUS',
    'READ_CURRENT_CHANNEL',
    'READ_INPUT_DEVICE_LIST',
    'READ_NETWORK_STATE',
    'READ_RUNNING_APPS',
    'READ_TV_CHANNEL_LIST',
    'WRITE_NOTIFICATION_TOAST',
    'READ_POWER_STATE',
    'READ_COUNTRY_INFO',
    'READ_SETTINGS',
    'READ_INSTALLED_APPS',
    'READ_UPDATE_INFO',
    'READ_LGE_SDX',
    'READ_NOTIFICATIONS',
    'READ_TV_CURRENT_TIME',
    'CONTROL_INPUT_TEXT',
    'CONTROL_MOUSE_AND_KEYBOARD',
    'CONTROL_TV_SCREEN',
  ],
  signatures: [
    {
      signatureVersion: 1,
      signature:
        'eyJhbGdvcml0aG0iOiJSU0EtU0hBMjU2Iiwia2V5SWQiOiJ0ZXN0LXNpZ25pbmctY2VydCIsInNpZ25hdHVyZVZlcnNpb24iOjF9.hrVRgjcwXVvE2OOSpDZ58hR+59aFNwYDyjQgKk3auukd7pcegmE2CzPCa0bJ0ZsRAcKkCTJrWo5iDzNhMBWRyaMOv5zWSrthlf7G128qvIlpMT0YNY+n/FaOHE73uLrS/g7swl3/qH/BGFG2Hu4RlL48eb3lLKqTt2xKHdCs6Cd4RMfJPYnzgvI4BNrFUKsjkcu+WD4OO2A27Pq1n50cMchmcaXadJhGrOqH5YmHdOCj5NSHzJYrsW0HPlpuAx/ECMeIZYDh6RMqaFM2DXzdKX9NmmyqzJ3o/0lkk/N97gfVRLW5hA29yeAwaCViZNCP8iC9aO0q9fQojoa7NQnAtw==',
    },
  ],
};

function LocalWS(host, port) {
  EventEmitter.call(this);
  this.host = host;
  this.port = Number(port);
  this.socket = null;
  this.upgraded = false;
  this.readyState = 0;
  this.buffer = Buffer.alloc(0);
  this.fragments = [];
}
LocalWS.prototype = Object.create(EventEmitter.prototype);

LocalWS.prototype.open = function () {
  var self = this;
  var key = crypto.randomBytes(16).toString('base64');
  this.socket = tls.connect(
    { host: this.host, port: this.port, rejectUnauthorized: false },
    function () {
      var req = [
        'GET / HTTP/1.1',
        'Host: ' + self.host + ':' + self.port,
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Key: ' + key,
        'Sec-WebSocket-Version: 13',
        '',
        '',
      ].join('\r\n');
      self.socket.write(req);
    }
  );
  this.socket.on('data', function (chunk) {
    self._onData(chunk);
  });
  this.socket.on('error', function (err) {
    self.readyState = 3;
    self.emit('error', err);
  });
  this.socket.on('close', function () {
    self.readyState = 3;
    self.emit('close');
  });
};

LocalWS.prototype._onData = function (chunk) {
  this.buffer = Buffer.concat([this.buffer, chunk]);
  if (!this.upgraded) {
    var idx = this.buffer.indexOf('\r\n\r\n');
    if (idx === -1) return;
    var header = this.buffer.slice(0, idx).toString('utf8');
    this.buffer = this.buffer.slice(idx + 4);
    if (!/^HTTP\/1\.1 101\b/i.test(header)) {
      this.emit('error', new Error('Upgrade rechazado'));
      this.close();
      return;
    }
    this.upgraded = true;
    this.readyState = 1;
    this.emit('open');
  }
  this._parseFrames();
};

LocalWS.prototype._parseFrames = function () {
  while (this.buffer.length >= 2) {
    var b0 = this.buffer[0];
    var b1 = this.buffer[1];
    var fin = (b0 & 0x80) !== 0;
    var opcode = b0 & 0x0f;
    var masked = (b1 & 0x80) !== 0;
    var len = b1 & 0x7f;
    var offset = 2;

    if (len === 126) {
      if (this.buffer.length < 4) return;
      len = this.buffer.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (this.buffer.length < 10) return;
      len = this.buffer.readUInt32BE(2) * 4294967296 + this.buffer.readUInt32BE(6);
      offset = 10;
    }

    var maskKey = null;
    if (masked) {
      if (this.buffer.length < offset + 4) return;
      maskKey = this.buffer.slice(offset, offset + 4);
      offset += 4;
    }

    if (this.buffer.length < offset + len) return;
    var payload = Buffer.from(this.buffer.slice(offset, offset + len));
    this.buffer = this.buffer.slice(offset + len);

    if (maskKey) {
      for (var i = 0; i < payload.length; i++) {
        payload[i] ^= maskKey[i % 4];
      }
    }

    if (opcode === 0x8) {
      this.close();
      return;
    }
    if (opcode === 0x9) {
      this._sendFrame(0xa, payload);
      continue;
    }
    if (opcode === 0xa) continue;

    if (opcode !== 0x0) {
      if (fin) {
        this.emit('message', payload.toString('utf8'));
      } else {
        this.fragments = [payload];
      }
    } else {
      this.fragments.push(payload);
      if (fin) {
        var full = Buffer.concat(this.fragments);
        this.fragments = [];
        this.emit('message', full.toString('utf8'));
      }
    }
  }
};

LocalWS.prototype._sendFrame = function (opcode, dataBuf) {
  if (!this.socket || this.readyState !== 1) return;
  var len = dataBuf.length;
  var mask = crypto.randomBytes(4);
  var header;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | len;
    mask.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeUInt32BE(Math.floor(len / 4294967296), 2);
    header.writeUInt32BE(len >>> 0, 6);
    mask.copy(header, 10);
  }
  var maskedBuf = Buffer.allocUnsafe(len);
  for (var i = 0; i < len; i++) {
    maskedBuf[i] = dataBuf[i] ^ mask[i % 4];
  }
  this.socket.write(Buffer.concat([header, maskedBuf]));
};

LocalWS.prototype.send = function (text) {
  this._sendFrame(0x1, Buffer.from(String(text), 'utf8'));
};

LocalWS.prototype.close = function () {
  this.readyState = 3;
  if (this.socket) {
    try {
      this.socket.destroy();
    } catch (e) {
      // ignore
    }
    this.socket = null;
  }
};

// Cliente SSAP persistente hacia 127.0.0.1:3001 (el propio TV)
var ws = null;
var registered = false;
var connectingPromise = null;
var reqId = 1;
var pending = {};

function ensureConnected() {
  if (ws && ws.readyState === 1 && registered) {
    return Promise.resolve();
  }
  if (connectingPromise) return connectingPromise;

  var cfg = loadConfig();
  connectingPromise = new Promise(function (resolve, reject) {
    var settled = false;
    var timer = setTimeout(function () {
      if (!settled) {
        settled = true;
        connectingPromise = null;
        if (ws) ws.close();
        reject(new Error('Timeout conectando a SSAP local'));
      }
    }, 8000);

    function done(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      connectingPromise = null;
      if (err) reject(err);
      else resolve();
    }

    ws = new LocalWS(cfg.tvHost || '192.168.0.4', cfg.tvPort || 3001);

    ws.on('open', function () {
      var payload = {
        forcePairing: false,
        pairingType: 'PROMPT',
        manifest: MANIFEST,
      };
      if (cfg.clientKey) {
        payload['client-key'] = cfg.clientKey;
      }
      ws.send(JSON.stringify({ type: 'register', id: 'reg_0', payload: payload }));
    });

    ws.on('message', function (raw) {
      var msg;
      try {
        msg = JSON.parse(raw);
      } catch (e) {
        return;
      }
      if (msg.id === 'reg_0') {
        if (msg.type === 'registered') {
          registered = true;
          done(null);
        } else if (msg.type === 'error') {
          done(new Error(msg.error || 'Registro rechazado'));
        }
        return;
      }
      if (msg.id && pending[msg.id]) {
        var entry = pending[msg.id];
        delete pending[msg.id];
        clearTimeout(entry.timer);
        if (msg.type === 'error') {
          entry.reject(new Error(msg.error || 'Error SSAP'));
        } else {
          entry.resolve(msg.payload || msg);
        }
      }
    });

    ws.on('error', function (err) {
      registered = false;
      done(err);
    });

    ws.on('close', function () {
      registered = false;
      Object.keys(pending).forEach(function (k) {
        clearTimeout(pending[k].timer);
        pending[k].reject(new Error('Conexión SSAP cerrada'));
        delete pending[k];
      });
      done(new Error('Conexión SSAP cerrada'));
    });

    ws.open();
  });

  return connectingPromise;
}

function ssapRequest(uri, payload) {
  return ensureConnected().then(function () {
    return new Promise(function (resolve, reject) {
      var id = 'r_' + reqId++;
      var timer = setTimeout(function () {
        delete pending[id];
        reject(new Error('Timeout en ' + uri));
      }, 8000);
      pending[id] = { resolve: resolve, reject: reject, timer: timer };
      ws.send(
        JSON.stringify({
          type: 'request',
          id: id,
          uri: uri,
          payload: payload || {},
        })
      );
    });
  });
}

service.register('launch', function (message) {
  var id = message.payload && message.payload.id;
  if (!id) {
    message.respond({ returnValue: false, errorText: 'Falta id' });
    return;
  }
  ssapRequest('ssap://system.launcher/launch', { id: id })
    .then(function (result) {
      message.respond({ returnValue: true, result: result });
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});

service.register('switchInput', function (message) {
  var inputId = message.payload && message.payload.inputId;
  if (!inputId) {
    message.respond({ returnValue: false, errorText: 'Falta inputId' });
    return;
  }
  ssapRequest('ssap://tv/switchInput', { inputId: inputId })
    .then(function (result) {
      message.respond({ returnValue: true, result: result });
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});

service.register('volume', function (message) {
  var p = message.payload || {};
  var req;
  if (p.action === 'up') req = ssapRequest('ssap://audio/volumeUp', {});
  else if (p.action === 'down') req = ssapRequest('ssap://audio/volumeDown', {});
  else if (p.action === 'mute') req = ssapRequest('ssap://audio/setMute', { mute: Boolean(p.value) });
  else if (p.action === 'set') req = ssapRequest('ssap://audio/setVolume', { volume: Number(p.value) });
  else {
    message.respond({ returnValue: false, errorText: 'Acción inválida' });
    return;
  }

  req
    .then(function () {
      return ssapRequest('ssap://audio/getVolume', {}).catch(function () {
        return null;
      });
    })
    .then(function (volume) {
      message.respond({ returnValue: true, volume: volume });
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});

service.register('system', function (message) {
  var action = message.payload && message.payload.action;
  var req;
  if (action === 'settings') {
    req = ssapRequest('ssap://system.launcher/launch', { id: 'com.palm.app.settings' });
  } else if (action === 'home') {
    req = ssapRequest('ssap://system.launcher/launch', { id: 'com.webos.app.home' });
  } else if (action === 'storageManager') {
    req = ssapRequest('ssap://system.launcher/launch', { id: 'com.webos.app.storagemanager' });
  } else if (action === 'screenOff') {
    req = ssapRequest('ssap://com.webos.service.tvpower/power/turnOffScreen', {});
  } else if (action === 'screenOn') {
    req = ssapRequest('ssap://com.webos.service.tvpower/power/turnOnScreen', {});
  } else if (action === 'toast') {
    req = ssapRequest('ssap://system.notifications/createToast', {
      message: (message.payload && message.payload.message) || 'Home LG TV',
    });
  } else {
    message.respond({ returnValue: false, errorText: 'Acción inválida' });
    return;
  }

  req
    .then(function () {
      message.respond({ returnValue: true });
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});

service.register('state', function (message) {
  Promise.all([
    ssapRequest('ssap://audio/getVolume', {}).catch(function () {
      return null;
    }),
    ssapRequest('ssap://com.webos.applicationManager/getForegroundAppInfo', {}).catch(function () {
      return null;
    }),
  ])
    .then(function (res) {
      message.respond({
        returnValue: true,
        volume: res[0],
        foregroundApp: res[1],
      });
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});

service.register('refresh', function (message) {
  Promise.all([
    ssapRequest('ssap://com.webos.applicationManager/listLaunchPoints', {}).catch(function () {
      return { launchPoints: [] };
    }),
    ssapRequest('ssap://tv/getExternalInputList', {}).catch(function () {
      return { devices: [] };
    }),
    ssapRequest('ssap://audio/getVolume', {}).catch(function () {
      return null;
    }),
  ])
    .then(function (res) {
      var lps = (res[0] && res[0].launchPoints) || [];
      var devs = (res[1] && res[1].devices) || [];
      var apps = lps
        .filter(function (lp) {
          return lp && lp.id && lp.id !== 'com.local.homelgtv';
        })
        .map(function (lp) {
          return {
            id: lp.id,
            launchPointId: lp.launchPointId || lp.id,
            title: lp.title || lp.id,
            iconColor: lp.iconColor || '#1c1c1e',
            bgColor: lp.bgColor || '#1c1c1e',
            iconOriginal: lp.largeIcon || lp.icon || '',
            systemApp: Boolean(lp.systemApp),
            removable: Boolean(lp.removable),
            visible: lp.visible !== false,
          };
        });
      var inputs = devs.map(function (d) {
        return {
          id: d.id,
          label: d.label || d.id,
          port: d.port || null,
          appId: d.appId || null,
          connected: Boolean(d.connected),
          iconOriginal: d.icon || '',
          raw: d,
        };
      });
      message.respond({
        returnValue: true,
        apps: apps,
        inputs: inputs,
        volume: res[2],
      });
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});

// ================= SPOTIFY WEB API (CONNECT / NOW PLAYING) =================
var spotifyToken = '';
var spotifyTokenExp = 0;

function httpsJson(options, bodyStr) {
  return new Promise(function (resolve, reject) {
    var req = https.request(options, function (res) {
      var chunks = [];
      res.on('data', function (c) {
        chunks.push(c);
      });
      res.on('end', function () {
        var text = Buffer.concat(chunks).toString('utf8');
        var data = null;
        if (text) {
          try {
            data = JSON.parse(text);
          } catch (e) {
            data = { raw: text };
          }
        }
        resolve({ status: res.statusCode || 0, data: data });
      });
    });
    req.setTimeout(7000, function () {
      req.destroy(new Error('Timeout conectando a Spotify'));
    });
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function getSpotifyAccessToken() {
  var cfg = loadConfig();
  if (!cfg.spotifyClientId || !cfg.spotifyRefreshToken) {
    return Promise.resolve(null);
  }
  if (spotifyToken && Date.now() < spotifyTokenExp - 60000) {
    return Promise.resolve(spotifyToken);
  }
  var form = querystring.stringify({
    grant_type: 'refresh_token',
    refresh_token: cfg.spotifyRefreshToken,
    client_id: cfg.spotifyClientId,
  });
  return httpsJson(
    {
      hostname: 'accounts.spotify.com',
      path: '/api/token',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(form),
      },
    },
    form
  ).then(function (res) {
    if (res.status !== 200 || !res.data || !res.data.access_token) {
      throw new Error((res.data && res.data.error_description) || 'Error renovando token de Spotify');
    }
    spotifyToken = res.data.access_token;
    spotifyTokenExp = Date.now() + (res.data.expires_in || 3600) * 1000;
    if (res.data.refresh_token && res.data.refresh_token !== cfg.spotifyRefreshToken) {
      try {
        cfg.spotifyRefreshToken = res.data.refresh_token;
        fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      } catch (e) {
        // ignore write error on read-only fs
      }
    }
    return spotifyToken;
  });
}

function spotifyApi(method, apiPath) {
  return getSpotifyAccessToken().then(function (token) {
    if (!token) return { configured: false };
    return httpsJson(
      {
        hostname: 'api.spotify.com',
        path: apiPath,
        method: method,
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Length': 0,
        },
      },
      ''
    ).then(function (res) {
      return { configured: true, status: res.status, data: res.data };
    });
  });
}

function fetchSpotifyState() {
  return spotifyApi('GET', '/v1/me/player').then(function (res) {
    if (!res.configured) {
      return { returnValue: true, configured: false, active: false, isPlaying: false, track: null };
    }
    if (res.status === 204 || !res.data || !res.data.item) {
      return { returnValue: true, configured: true, active: false, isPlaying: false, track: null };
    }
    var item = res.data.item;
    var artists = Array.isArray(item.artists)
      ? item.artists
          .map(function (a) {
            return a.name;
          })
          .join(', ')
      : '';
    var images = (item.album && item.album.images) || [];
    var cover = images[1] ? images[1].url : images[0] ? images[0].url : '';
    return {
      returnValue: true,
      configured: true,
      active: true,
      isPlaying: Boolean(res.data.is_playing),
      track: {
        id: item.id || '',
        name: item.name || '',
        artist: artists,
        album: (item.album && item.album.name) || '',
        image: cover,
        progressMs: res.data.progress_ms || 0,
        durationMs: item.duration_ms || 0,
        device: (res.data.device && res.data.device.name) || 'Spotify Connect',
      },
    };
  });
}

service.register('spotifyState', function (message) {
  fetchSpotifyState()
    .then(function (payload) {
      message.respond(payload);
    })
    .catch(function (err) {
      message.respond({ returnValue: false, configured: true, errorText: err.message });
    });
});

service.register('spotifyControl', function (message) {
  var action = message.payload && message.payload.action;
  var op;
  if (action === 'play') op = spotifyApi('PUT', '/v1/me/player/play');
  else if (action === 'pause') op = spotifyApi('PUT', '/v1/me/player/pause');
  else if (action === 'next') op = spotifyApi('POST', '/v1/me/player/next');
  else if (action === 'previous') op = spotifyApi('POST', '/v1/me/player/previous');
  else {
    message.respond({ returnValue: false, errorText: 'Acción Spotify inválida' });
    return;
  }

  op.then(function () {
    return new Promise(function (resolve) {
      setTimeout(resolve, 350);
    });
  })
    .then(fetchSpotifyState)
    .then(function (statePayload) {
      message.respond(statePayload);
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});

// ================= WIDGET DE CLIMA (OPEN-METEO, SIN API KEY) =================
var weatherCache = null;
var weatherCacheAt = 0;
var geoCache = null;

function httpGetJson(urlStr) {
  return new Promise(function (resolve, reject) {
    var parsed = new URL(urlStr);
    var lib = parsed.protocol === 'https:' ? https : http;
    var req = lib.get(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        headers: { 'User-Agent': 'HomeLGTV/1.0' },
        timeout: 7000,
      },
      function (res) {
        var chunks = [];
        res.on('data', function (c) {
          chunks.push(c);
        });
        res.on('end', function () {
          var text = Buffer.concat(chunks).toString('utf8');
          try {
            resolve(JSON.parse(text));
          } catch (e) {
            reject(new Error('Respuesta JSON inválida'));
          }
        });
      }
    );
    req.on('timeout', function () {
      req.destroy(new Error('Timeout consultando clima'));
    });
    req.on('error', reject);
  });
}

function getLocation() {
  if (geoCache) return Promise.resolve(geoCache);
  return httpGetJson('https://ipwho.is/')
    .then(function (d) {
      if (d && d.success && typeof d.latitude === 'number' && typeof d.longitude === 'number') {
        geoCache = { city: d.city || d.region || 'Mi ubicación', lat: d.latitude, lon: d.longitude };
        return geoCache;
      }
      throw new Error('ipwho fallback');
    })
    .catch(function () {
      return httpGetJson('http://ip-api.com/json/?fields=status,city,lat,lon').then(function (d) {
        if (d && d.status === 'success') {
          geoCache = { city: d.city || 'Mi ubicación', lat: d.lat, lon: d.lon };
          return geoCache;
        }
        throw new Error('No se pudo detectar ubicación');
      });
    });
}

function fetchWeather() {
  if (weatherCache && Date.now() - weatherCacheAt < 15 * 60 * 1000) {
    return Promise.resolve(weatherCache);
  }
  return getLocation().then(function (loc) {
    var url =
      'https://api.open-meteo.com/v1/forecast?latitude=' +
      encodeURIComponent(loc.lat) +
      '&longitude=' +
      encodeURIComponent(loc.lon) +
      '&current=temperature_2m,apparent_temperature,weather_code,relative_humidity_2m,wind_speed_10m,is_day' +
      '&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1';
    return httpGetJson(url).then(function (w) {
      var cur = (w && w.current) || {};
      var daily = (w && w.daily) || {};
      weatherCache = {
        returnValue: true,
        city: loc.city,
        temp: typeof cur.temperature_2m === 'number' ? Math.round(cur.temperature_2m) : null,
        feelsLike: typeof cur.apparent_temperature === 'number' ? Math.round(cur.apparent_temperature) : null,
        humidity: typeof cur.relative_humidity_2m === 'number' ? Math.round(cur.relative_humidity_2m) : null,
        wind: typeof cur.wind_speed_10m === 'number' ? Math.round(cur.wind_speed_10m) : null,
        code: typeof cur.weather_code === 'number' ? cur.weather_code : 0,
        isDay: cur.is_day !== 0,
        high:
          daily.temperature_2m_max && typeof daily.temperature_2m_max[0] === 'number'
            ? Math.round(daily.temperature_2m_max[0])
            : null,
        low:
          daily.temperature_2m_min && typeof daily.temperature_2m_min[0] === 'number'
            ? Math.round(daily.temperature_2m_min[0])
            : null,
        updatedAt: Date.now(),
      };
      weatherCacheAt = Date.now();
      return weatherCache;
    });
  });
}

service.register('weather', function (message) {
  fetchWeather()
    .then(function (data) {
      message.respond(data);
    })
    .catch(function (err) {
      message.respond({ returnValue: false, errorText: err.message });
    });
});
