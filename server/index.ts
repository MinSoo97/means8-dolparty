import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { existsSync } from 'node:fs';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import {
  aiReady, BG_STYLES, CartoonError, cartoonImage, cartoonState, drawBaby, refundArtQuota, requestCartoon, restyleBackground, takeArtQuota,
} from './cartoon.ts';
import { Room } from './room.ts';
import { adminRoutes } from './admin.ts';
import { clientCache, precompressed } from './static.ts';
import { log } from './log.ts';
import { REMOTE_KEY_RE, type RemoteView } from '../shared/extras.ts';
import type { GameKind, HostMsg, PlayerMsg } from '../shared/games.ts';
import type { Foot, JoinPayload, JoinResult, PartyProfile, RaceConfig } from '../shared/types.ts';

try { process.loadEnvFile(); } catch { /* .env가 없으면 환경변수만 쓴다 */ }

const PORT = Number(process.env.PORT) || 3000;
const ROOM_TTL = 6 * 60 * 60 * 1000;
const root = process.cwd();
const isDev = !import.meta.url.endsWith('/dist/server.js');

const app = express();
const http = createServer(app);
const io = new Server(http, { maxHttpBufferSize: 1e6 });
const rooms = new Map<string, Room>();

// 얼굴 인식 모델: 외부 CDN 대신 우리 서버에서 내려준다
for (const name of ['face_detection', 'selfie_segmentation']) {
  app.use(`/vision/${name}`, precompressed(path.join(root, 'dist/vision', name), () => 'public, max-age=2592000'),
    express.static(path.join(root, 'node_modules/@mediapipe', name), { maxAge: '30d' }));
}

// localhost로 띄웠을 때 폰이 들어올 수 있는 주소를 알려 준다
app.get('/api/lan', (_req, res) => {
  const ip = Object.values(networkInterfaces()).flat()
    .find((n) => n && n.family === 'IPv4' && !n.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(n.address));
  res.json({ origin: ip ? `http://${ip.address}:${PORT}` : null });
});

app.get('/head/:code/:key', (req, res) => {
  const head = rooms.get(req.params.code)?.head(req.params.key);
  if (!head) return void res.sendStatus(404);
  res.type(head.type).set('Cache-Control', 'private, max-age=86400, immutable').send(head.bytes);
});

// ── AI 그림: 접수하고 번호표를 준 뒤, 폰이 몇 초마다 물어본다(화면이 꺼졌다 켜져도 이어진다)
app.get('/api/ai', (_req, res) => void res.json({ ready: aiReady() }));
app.post('/api/cartoon', express.json({ limit: '700kb' }), (req, res) => {
  const { code, person, photo } = (req.body ?? {}) as Record<string, unknown>;
  const room = rooms.get(String(code));
  if (!room || !allowsAi(room)) return void res.status(403).json({ error: '이 잔치에서는 AI 그림을 쓰지 않아요.' });
  const b64 = typeof photo === 'string' ? /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(photo)?.[1] : undefined;
  const bytes = b64 ? Buffer.from(b64, 'base64') : null;
  if (!bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 || !/^[\w-]{16,64}$/.test(String(person))) {
    return void res.status(400).json({ error: '사진을 다시 올려 주세요.' });
  }
  const r = requestCartoon(room.code, String(person), bytes);
  res.status('error' in r ? 429 : 202).json(r);
});
app.get('/api/cartoon/:id', (req, res) => {
  const s = cartoonState(req.params.id);
  if (!s) return void res.status(404).json({ error: '그림을 찾을 수 없어요. 다시 그려 주세요.' });
  res.set('Cache-Control', 'no-store').json(s);
});
app.get('/api/cartoon/:id/image', (req, res) => {
  const img = cartoonImage(req.params.id);
  if (!img) return void res.sendStatus(404);
  res.type('image/webp').set('Cache-Control', 'no-store').send(img);
});
// 게임 사진: 사회자가 올리고(방 토큰 필요) 폰이 내려받는다
app.post('/api/asset/:code', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '2mb' }), (req, res) => {
  const room = rooms.get(req.params.code);
  if (!room || room.token !== req.get('x-room-token')) return void res.sendStatus(403);
  const b = req.body as Buffer;
  const type = String(req.get('content-type'));
  const magic = Buffer.isBuffer(b) && b.length > 12 && (
    (b[0] === 0xff && b[1] === 0xd8) || b.subarray(1, 4).toString() === 'PNG' || b.subarray(8, 12).toString() === 'WEBP');
  if (!magic) return void res.status(400).json({ error: '사진 파일이 아니에요.' });
  // ?small=키 : 이미 올린 큰 사진에 폰용 작은 사진을 붙인다
  const smallOf = typeof req.query.small === 'string' ? req.query.small : '';
  if (smallOf) return void res.status(room.addSmallAsset(smallOf, type, b) ? 200 : 400).json({ ok: true });
  const url = room.addAsset(type, b);
  if (!url) return void res.status(413).json({ error: '사진이 너무 많아요.' });
  res.json({ url });
});
app.get('/pp/:code/:key', (req, res) => {
  const a = rooms.get(req.params.code)?.profilePhotoOf(req.params.key);
  if (!a) return void res.sendStatus(404);
  res.type(a.type).set('Cache-Control', 'private, max-age=86400, immutable').send(a.bytes);
});
app.get('/asset/:code/:key', (req, res) => {
  const a = rooms.get(req.params.code)?.asset(req.params.key, req.query.s === '1');
  if (!a) return void res.sendStatus(404);
  res.type(a.type).set('Cache-Control', 'private, max-age=86400, immutable').send(a.bytes);
});

// ── 부모용 AI 그림(꾸미기 화면). 결과를 바로 돌려준다
app.set('trust proxy', 1);
const HEX = /^#[0-9a-f]{6}$/i;
async function art(req: express.Request, res: express.Response, draw: () => Promise<{ image: Buffer }>, type: string) {
  if (!aiReady()) return void res.status(503).json({ error: '이 사이트에 AI 키가 등록되지 않았어요.' });
  const who = req.ip ?? 'unknown';
  const quota = takeArtQuota(who);
  if (quota) return void res.status(429).json({ error: quota });
  try {
    const { image } = await draw();
    log('ai', `부모용 그림 완성 (${type === 'image/webp' ? '아기 캐릭터' : '배경'})`);
    res.json({ image: `data:${type};base64,${image.toString('base64')}` });
  } catch (e) {
    refundArtQuota(who);
    log('ai', `부모용 그림 실패: ${(e as Error).message}`, '', 'warn');
    res.status(502).json({ error: e instanceof CartoonError ? e.message : '그림을 그리지 못했어요. 다시 해 주세요.' });
  }
}
app.post('/api/art/baby', express.json({ limit: '10kb' }), (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const description = String(b.description ?? '').replace(/[\s"]+/g, ' ').trim().slice(0, 120);
  const top = HEX.test(String(b.top)) ? String(b.top) : '#ffd34d';
  const bottom = HEX.test(String(b.bottom)) ? String(b.bottom) : '#e8476a';
  if (!description) return void res.status(400).json({ error: '어떤 아기인지 한 줄로 적어 주세요.' });
  void art(req, res, () => drawBaby(description, top, bottom, String(b.hat)), 'image/webp');
});
app.post('/api/art/background', express.json({ limit: '1500kb' }), (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const b64 = typeof b.photo === 'string' ? /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(b.photo)?.[1] : undefined;
  const style = String(b.style);
  if (!b64 || !(style in BG_STYLES)) return void res.status(400).json({ error: '사진을 다시 골라 주세요.' });
  void art(req, res, () => restyleBackground(Buffer.from(b64, 'base64'), style), 'image/jpeg');
});

const allowsAi = (room: Room) => aiReady() && room.getProfile().ai;

adminRoutes(app, rooms, (code) => {
  const room = rooms.get(code);
  if (!room) return false;
  if (room.hostSocket) io.to(room.hostSocket).emit('closed');
  room.dispose();
  rooms.delete(code);
  return true;
});

const remoteChannel = (key: string) => `remote:${key}`;
const roomByRemote = (key: string) => [...rooms.values()].find((r) => r.remoteKey === key) ?? null;
/** 사회자 화면이 보낸 버튼 목록을 검사한다 */
function cleanView(v: unknown): RemoteView | null {
  const r = (v ?? {}) as { title?: unknown; buttons?: unknown };
  if (!Array.isArray(r.buttons)) return null;
  const s = (x: unknown, n: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  return {
    title: s(r.title, 80),
    buttons: r.buttons.slice(0, 60).map((b) => {
      const x = (b ?? {}) as Record<string, unknown>;
      return { id: Math.floor(Number(x.id)) || 0, label: s(x.label, 40), main: x.main === true, group: s(x.group, 20) };
    }).filter((b) => b.id > 0 && b.label),
  };
}

io.on('connection', (socket) => {
  let hosting: Room | null = null;
  let playing: { room: Room; id: string } | null = null;

  socket.on('host:open', (req: { code?: string; token?: string; remoteKey?: string } | null, ack?: (r: { code: string; token: string }) => void) => {
    const code = String(req?.code ?? '');
    const token = String(req?.token ?? '');
    let room = rooms.get(code);
    if (!room || room.token !== token) {
      // 서버가 재시작됐다면 같은 번호로 방을 되살린다(이미 찍은 QR이 계속 유효)
      const reuse = !room && /^\d{4}$/.test(code) && token.length >= 20;
      const next = reuse ? code : newCode();
      room = new Room(io, next, reuse ? token : randomUUID());
      rooms.set(next, room);
      log('room', reuse ? '방 되살림(서버 재시작 후)' : '새 방 열림', next);
    } else {
      log('room', '사회자 화면 다시 연결', room.code);
    }
    hosting = room;
    ack?.({ code: room.code, token: room.token });
    room.attachHost(socket.id);
    setRemoteKey(room, req?.remoteKey);
  });
  /** 리모컨 열쇠는 한 방에만 붙는다. 같은 열쇠를 쓰던 옛 방에서는 뗀다 */
  const setRemoteKey = (room: Room, raw: unknown) => {
    const key = typeof raw === 'string' && REMOTE_KEY_RE.test(raw) ? raw : '';
    if (room.remoteKey && room.remoteKey !== key) io.to(remoteChannel(room.remoteKey)).emit('remote:host', false);
    for (const r of rooms.values()) if (r !== room && key && r.remoteKey === key) r.remoteKey = '';
    room.remoteKey = key;
    if (key) { io.to(remoteChannel(key)).emit('remote:host', true); io.to(remoteChannel(key)).emit('remote:view', room.remoteView); }
  };
  socket.on('host:remotekey', (key: string) => { if (hosting) setRemoteKey(hosting, key); });
  socket.on('host:remote', (v: unknown) => {
    if (!hosting) return;
    hosting.remoteView = cleanView(v);
    if (hosting.remoteKey) io.to(remoteChannel(hosting.remoteKey)).emit('remote:view', hosting.remoteView);
  });
  socket.on('host:screen', (s: string) => hosting?.setScreen(s));
  socket.on('host:photo', (url: string) => hosting?.setPhoto(url));
  socket.on('host:msghide', (r: { id?: string; hidden?: boolean } | null) => hosting?.hideMessage(String(r?.id ?? ''), r?.hidden === true));
  socket.on('host:msgrestore', (list: unknown) => hosting?.restoreMessages(list));
  socket.on('host:profile', (p: PartyProfile) => hosting?.setProfile({ ...p, ai: p?.ai === true && aiReady() }));
  socket.on('host:race', (cfg: RaceConfig, ack?: (err: string | null) => void) => {
    const err = hosting ? hosting.openRace(cfg) : '방이 없어요. 새로고침해 주세요.';
    ack?.(err);
  });
  socket.on('host:go', () => hosting?.go());
  socket.on('host:game', (req: { kind?: GameKind; setup?: unknown } | null, ack?: (err: string | null) => void) => {
    const err = hosting ? hosting.openGame(req?.kind as GameKind, req?.setup) : '방이 없어요. 새로고침해 주세요.';
    ack?.(err);
  });
  socket.on('host:call', (kind: string) => hosting?.call(String(kind)));
  socket.on('host:do', (m: HostMsg) => { if (m && typeof m === 'object') hosting?.hostGame(m); });
  socket.on('host:lobby', () => hosting?.toLobby());
  socket.on('host:bots', (n: number) => hosting?.setBots(n));
  socket.on('host:kick', (id: string) => hosting?.kick(String(id)));

  socket.on('party:peek', (code: string, ack?: (p: PartyProfile | null) => void) => {
    ack?.(rooms.get(String(code))?.getProfile() ?? null);
  });
  socket.on('player:join', (raw: JoinPayload, ack?: (r: JoinResult) => void) => {
    const room = rooms.get(String(raw?.code ?? ''));
    if (!room) return ack?.({ ok: false, error: '잔치를 찾을 수 없어요. QR코드를 다시 찍어 주세요.' });
    const result = room.join(raw, socket.id);
    if (result.ok) {
      if (playing && playing.id !== result.id) playing.room.leave(playing.id, socket.id);
      playing = { room, id: result.id };
      void socket.join(room.channel);
    }
    ack?.(result);
    if (result.ok) room.syncPlayer(result.id);
  });
  socket.on('player:tap', (foot: Foot) => playing?.room.tap(playing.id, foot));
  socket.on('player:game', (m: PlayerMsg) => playing?.room.playerGame(playing.id, m));
  socket.on('player:msg', (t: string, ack?: (err: string | null) => void) => {
    ack?.(playing ? playing.room.addMessage(playing.id, t) : '먼저 입장해 주세요.');
  });

  // 사회자 폰 리모컨: 열쇠만 맞으면 사회자 화면이 열리기 전에도 미리 붙어 기다린다
  let remoteKey = '';
  socket.on('remote:join', (key: string, ack?: (r: { ok: boolean; host: boolean; view: RemoteView | null }) => void) => {
    if (typeof key !== 'string' || !REMOTE_KEY_RE.test(key)) return ack?.({ ok: false, host: false, view: null });
    if (remoteKey) void socket.leave(remoteChannel(remoteKey));
    remoteKey = key;
    void socket.join(remoteChannel(key));
    const room = roomByRemote(key);
    log('remote', '리모컨 연결', room?.code ?? '');
    ack?.({ ok: true, host: !!room?.hostSocket, view: room?.hostSocket ? room.remoteView : null });
  });
  socket.on('remote:press', (id: number) => {
    const room = remoteKey ? roomByRemote(remoteKey) : null;
    if (room?.hostSocket) io.to(room.hostSocket).emit('remote:press', Math.floor(Number(id)) || 0);
  });

  socket.on('disconnect', () => {
    if (hosting?.hostSocket === socket.id) {
      hosting.hostSocket = null;
      log('room', '사회자 화면 연결 끊김', hosting.code, 'warn');
      if (hosting.remoteKey) io.to(remoteChannel(hosting.remoteKey)).emit('remote:host', false);
    }
    playing?.room.leave(playing.id, socket.id);
  });
});

function newCode(): string {
  for (;;) {
    const code = String(randomInt(1000, 10000));
    if (!rooms.has(code)) return code;
  }
}

setInterval(() => {
  for (const [code, room] of rooms) {
    if (!room.hostSocket && Date.now() - room.touched > ROOM_TTL) {
      room.dispose();
      rooms.delete(code);
      log('room', '오래 비어 있어 방을 정리함', code);
    }
  }
}, 10 * 60 * 1000).unref();

// 서버가 죽기 직전의 오류도 기록에 남긴다(동작은 바꾸지 않는다)
process.on('uncaughtExceptionMonitor', (e) => log('error', `서버 오류로 다시 시작: ${e?.message ?? String(e)}`, '', 'error'));

if (isDev) {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server: http }, allowedHosts: true }, appType: 'spa' });
  app.use(vite.middlewares);
} else {
  const client = path.join(root, 'dist/client');
  if (!existsSync(client)) throw new Error('먼저 npm run build 를 실행해 주세요.');
  app.use(precompressed(client, clientCache));
  app.use(express.static(client, { setHeaders: (res, file) => res.setHeader('Cache-Control', clientCache(file.slice(client.length).replace(/\\/g, '/'))) }));
  app.use((_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(client, 'index.html')));
}

http.listen(PORT, () => {
  console.log(`돌잔치 서버  http://localhost:${PORT}  (${isDev ? '개발' : '운영'})`);
  log('server', `서버 시작 (관리자 페이지 ${process.env.ADMIN_PASSWORD ? '켜짐' : '꺼짐'})`);
});
