import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { EventEmitter } from 'node:events';
import { loadEnv, saveEnvKey } from './env.js';

const REGISTRATION_MANIFEST = {
  manifestVersion: 1,
  appVersion: '1.1',
  signed: {
    created: '20140509',
    appId: 'com.lge.test',
    vendorId: 'com.lge',
    localizedAppNames: {
      '': 'Home LG TV',
      'es-ES': 'Home LG TV',
    },
    localizedVendorNames: {
      '': 'Home LG TV',
    },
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

/**
 * Cliente WebSocket RFC 6455 ligero sobre net/tls (sin dependencias externas).
 * Permite conectar a wss://<TV_IP>:3001 aceptando el certificado local LGE TV SSG.
 */
class SimpleWebSocket extends EventEmitter {
  constructor(host, port, useTls) {
    super();
    this.host = host;
    this.port = Number(port);
    this.useTls = useTls;
    this.socket = null;
    this.upgraded = false;
    this.buffer = Buffer.alloc(0);
    this.fragmentOpcode = null;
    this.fragmentBuffers = [];
    this.readyState = 0; // 0=CONNECTING, 1=OPEN, 3=CLOSED
  }

  open() {
    const key = crypto.randomBytes(16).toString('base64');
    const onConnect = () => {
      const req = [
        'GET / HTTP/1.1',
        `Host: ${this.host}:${this.port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        '',
        '',
      ].join('\r\n');
      this.socket.write(req);
    };

    this.socket = this.useTls
      ? tls.connect({ host: this.host, port: this.port, rejectUnauthorized: false }, onConnect)
      : net.connect({ host: this.host, port: this.port }, onConnect);

    this.socket.on('data', (chunk) => this._onData(chunk));
    this.socket.on('error', (err) => {
      this.readyState = 3;
      this.emit('error', err);
    });
    this.socket.on('close', () => {
      this.readyState = 3;
      this.emit('close');
    });
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    if (!this.upgraded) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const headerText = this.buffer.subarray(0, headerEnd).toString('utf8');
      this.buffer = this.buffer.subarray(headerEnd + 4);
      if (!/^HTTP\/1\.1 101\b/i.test(headerText)) {
        const firstLine = headerText.split('\r\n')[0];
        this.emit('error', new Error(`Upgrade WebSocket rechazado: ${firstLine}`));
        this.close();
        return;
      }
      this.upgraded = true;
      this.readyState = 1;
      this.emit('open');
    }

    this._parseFrames();
  }

  _parseFrames() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        payloadLen = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      let maskKey = null;
      if (masked) {
        if (this.buffer.length < offset + 4) return;
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      if (this.buffer.length < offset + payloadLen) return;
      let payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i % 4];
        }
      }

      if (opcode === 0x8) {
        // Close frame
        this.close();
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        this._sendFrame(0xa, payload);
        continue;
      }
      if (opcode === 0xa) {
        // Pong
        continue;
      }

      if (opcode !== 0x0) {
        if (fin) {
          this.emit('message', payload.toString('utf8'));
        } else {
          this.fragmentOpcode = opcode;
          this.fragmentBuffers = [payload];
        }
      } else {
        this.fragmentBuffers.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragmentBuffers);
          this.fragmentOpcode = null;
          this.fragmentBuffers = [];
          this.emit('message', full.toString('utf8'));
        }
      }
    }
  }

  _sendFrame(opcode, dataBuf) {
    if (!this.socket || this.readyState !== 1) return;
    const len = dataBuf.length;
    const mask = crypto.randomBytes(4);
    let header;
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
      header.writeBigUInt64BE(BigInt(len), 2);
      mask.copy(header, 10);
    }

    const maskedPayload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) {
      maskedPayload[i] = dataBuf[i] ^ mask[i % 4];
    }
    this.socket.write(Buffer.concat([header, maskedPayload]));
  }

  send(text) {
    this._sendFrame(0x1, Buffer.from(String(text), 'utf8'));
  }

  close() {
    this.readyState = 3;
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {
        // ignore
      }
      this.socket = null;
    }
  }
}

export class LGTVClient {
  constructor(options = {}) {
    const env = loadEnv();
    this.ip = options.ip || env.TV_IP;
    this.port = Number(options.port || env.TV_PORT || 3001);
    this.clientKey = options.clientKey ?? env.TV_CLIENT_KEY ?? '';
    this.ws = null;
    this.connected = false;
    this.registered = false;
    this.reqCounter = 1;
    this.pending = new Map();
    this.onPrompt = options.onPrompt || (() => {});
  }

  get useTls() {
    return this.port === 3001;
  }

  get url() {
    return `${this.useTls ? 'wss' : 'ws'}://${this.ip}:${this.port}`;
  }

  connect({ timeoutMs = 45000 } = {}) {
    if (this.connected && this.registered && this.ws?.readyState === 1) {
      return Promise.resolve({ clientKey: this.clientKey });
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.close();
          reject(new Error(`Tiempo de espera agotado conectando al TV (${this.url})`));
        }
      }, timeoutMs);

      const finish = (err, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(val);
      };

      this.ws = new SimpleWebSocket(this.ip, this.port, this.useTls);

      this.ws.on('open', () => {
        this.connected = true;
        const payload = {
          forcePairing: false,
          pairingType: 'PROMPT',
          manifest: REGISTRATION_MANIFEST,
        };
        if (this.clientKey) {
          payload['client-key'] = this.clientKey;
        }
        this.ws.send(
          JSON.stringify({
            type: 'register',
            id: 'register_0',
            payload,
          })
        );
      });

      this.ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }

        if (msg.id === 'register_0') {
          if (msg.type === 'response' && msg.payload?.pairingType === 'PROMPT') {
            this.onPrompt();
            return;
          }
          if (msg.type === 'registered') {
            this.registered = true;
            const newKey = msg.payload?.['client-key'] || this.clientKey;
            if (newKey && newKey !== this.clientKey) {
              this.clientKey = newKey;
              saveEnvKey('TV_CLIENT_KEY', newKey);
            }
            finish(null, { clientKey: this.clientKey });
            return;
          }
          if (msg.type === 'error') {
            finish(new Error(`Registro rechazado por el TV: ${msg.error || JSON.stringify(msg.payload)}`));
            return;
          }
        }

        if (msg.id && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.type === 'error') {
            entry.reject(new Error(msg.error || JSON.stringify(msg.payload)));
          } else {
            entry.resolve(msg.payload ?? msg);
          }
        }
      });

      this.ws.on('error', (err) => {
        if (!settled) {
          finish(new Error(`Error WebSocket con TV ${this.url}: ${err.message}`));
        }
      });

      this.ws.on('close', () => {
        this.connected = false;
        this.registered = false;
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error('Conexión cerrada con el televisor'));
        }
        this.pending.clear();
        if (!settled) {
          finish(new Error('El televisor cerró la conexión antes de completar el registro'));
        }
      });

      this.ws.open();
    });
  }

  request(uri, payload = {}, { timeoutMs = 10000 } = {}) {
    if (!this.ws || this.ws.readyState !== 1 || !this.registered) {
      return Promise.reject(new Error('No conectado/registrado con el televisor'));
    }

    const id = `req_${this.reqCounter++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout en ${uri}`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(
        JSON.stringify({
          type: 'request',
          id,
          uri,
          payload,
        })
      );
    });
  }

  close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.registered = false;
  }
}
