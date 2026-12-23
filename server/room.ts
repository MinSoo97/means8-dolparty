import { createHash, randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import { Race } from '../shared/race.ts';
import { GAME_KINDS, type GameKind, type HostMsg, type PlayerMsg } from '../shared/games.ts';
import { LottoGame, MiniGame, parsePick, parseSurvival, PickGame, RattleGame, rattleSeconds, SurvivalGame, type GameCtx } from './games.ts';
import {
  MAX_PLAYERS, OUTFIT_COUNT, THEMES, type Theme,
  type Foot, type JoinPayload, type JoinResult, type MyRace, type PartyProfile,
  type Phase, type PlayerInfo, type RaceConfig, type RaceSnap, type RaceStart, type RankRow,
} from '../shared/types.ts';
import type { Message, MyMessage, RemoteView, Screen } from '../shared/extras.ts';
import { MSG_MAX, MSG_PER_PERSON } from '../shared/extras.ts';
import { log } from './log.ts';

const TICK = 1 / 30;
const SNAP_EVERY = 2; // 15Hz
const MINE_EVERY = 8; // 약 4Hz
/** GET READY가 떠 있는 시간. 끝나는 순간이 START */
export const READY_MS = 3200;

const BOT_NAMES = ['큰이모', '작은이모', '외삼촌', '큰아빠', '고모부', '할머니', '할아버지', '사촌형', '옆집이모', '아빠친구', '엄마친구', '막내삼촌'];

const BOT_MSGS = ['첫 생일 축하해! 건강하게만 자라렴', '우리 아기 벌써 돌이라니 시간 빠르다', '항상 웃는 날만 가득하길!', '이모가 많이 많이 사랑해', '엄마 아빠 1년 동안 정말 고생 많았어요', '튼튼하게 무럭무럭 자라라', '돌잡이 뭐 잡을지 너무 궁금해', '오늘 주인공 최고로 귀엽다'];
const MSG_LIMIT = 500;

const HEAD_RE = /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/;
const PHOTO_RE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;

interface Player extends PlayerInfo {
  socketId: string | null;
  lazy: number;
  /** 얼굴 그림 원본. 사회자 화면에는 주소만 보내고 한 번씩만 내려받게 한다 */
  headData: { key: string; type: string; bytes: Buffer } | null;
}

/** 잔치 하나. 모든 데이터는 메모리에만 있고 방이 사라지면 함께 지워진다 */
export class Room {
  readonly code: string;
  readonly token: string;
  hostSocket: string | null = null;
  touched = Date.now();
  private io: Server;
  private players = new Map<string, Player>();
  private profile: PartyProfile = { eventName: '', babyName: '', photo: '', ai: false, theme: 'jelly', face: 'sticker' };
  private phase: Phase = 'lobby';
  private race: Race | null = null;
  private start: RaceStart | null = null;
  private rows: RankRow[] = [];
  private timer: NodeJS.Timeout | null = null;
  private ready: NodeJS.Timeout | null = null;
  private game: MiniGame | null = null;
  /** 게임에 쓰는 사진(돌잡이 물건, 퀴즈, 개월 사진). 새 게임을 열 때 쓰지 않는 것은 지운다 */
  private assets = new Map<string, { type: string; bytes: Buffer; small?: { type: string; bytes: Buffer } }>();
  /** 아이 사진은 폰마다 한 번만 받도록 주소로 보낸다(예전에는 profile에 사진을 통째로 실었다) */
  private profilePhoto: { key: string; type: string; bytes: Buffer } | null = null;
  readonly createdAt = Date.now();
  private messages: Message[] = [];
  /** 사회자 화면이 지금 보여 주는 특별 화면(축하 메시지, 단체 사진) */
  private screen: Screen = '';
  /** 마지막 단체 사진 주소. 새 게임을 열어도 지우지 않는다 */
  private photo = '';
  /** 리모컨 짝 맞추기용 비밀 열쇠와 리모컨에 보여 줄 버튼 목록 */
  remoteKey = '';
  remoteView: RemoteView | null = null;
  private botTimers = new Set<NodeJS.Timeout>();

  constructor(io: Server, code: string, token: string) {
    this.io = io;
    this.code = code;
    this.token = token;
  }

  // ───────── 사회자 ─────────

  attachHost(socketId: string): void {
    this.hostSocket = socketId;
    this.sendPlayers();
    this.toHost('messages', this.messages);
    this.toHost('phase', this.phase);
    // 새로고침해도 진행 중이던 게임을 이어서 보여 준다
    if (this.start && this.phase !== 'lobby') this.toHost('race:start', this.start);
    if (this.phase === 'result') this.toHost('race:result', this.rows);
    if (this.game) this.game.refreshHost();
  }

  setProfile(p: Partial<PartyProfile> | null | undefined): void {
    const raw = typeof p?.photo === 'string' && p.photo.length < 300_000 && PHOTO_RE.exec(p.photo);
    let photo = '';
    if (raw) {
      const bytes = Buffer.from(p!.photo!.slice(p!.photo!.indexOf(',') + 1), 'base64');
      const key = createHash('sha1').update(bytes).digest('hex').slice(0, 16);
      if (this.profilePhoto?.key !== key) this.profilePhoto = { key, type: `image/${raw[1]}`, bytes };
      photo = `/pp/${this.code}/${key}`;
    } else this.profilePhoto = null;
    this.profile = { eventName: text(p?.eventName, 40), babyName: text(p?.babyName, 12), photo, ai: p?.ai === true, theme: THEMES.includes(p?.theme as Theme) ? p!.theme! : 'jelly', face: p?.face === 'pixel' ? 'pixel' : 'sticker' };
    this.io.to(this.channel).emit('profile', this.profile);
  }

  getProfile(): PartyProfile {
    return this.profile;
  }

  openRace(cfg: Partial<RaceConfig> | null | undefined): string | null {
    if (this.busy()) return '이미 게임이 진행 중이에요.';
    this.endGame();
    const ids = [...this.players.values()].filter((p) => p.online).map((p) => p.id);
    if (ids.length === 0) return '아직 입장한 사람이 없어요.';
    shuffle(ids);
    const config: RaceConfig = { length: num(cfg?.length, 120, 500, 260), curve: num(cfg?.curve, 0, 1.5, 1) };
    this.race = new Race(config, ids);
    this.start = { config, ids };
    this.rows = [];
    this.setPhase('intro');
    this.toHost('race:start', this.start);
    log('game', `달리기 열기 (${ids.length}명)`, this.code);
    return null;
  }

  go(): void {
    if (this.phase !== 'intro') return;
    this.setPhase('countdown');
    this.ready = setTimeout(() => this.run(), READY_MS);
  }

  toLobby(): void {
    this.stopTimers();
    this.endGame();
    this.race = null;
    this.start = null;
    this.setPhase('lobby');
    for (const p of [...this.players.values()]) if (!p.online) this.players.delete(p.id);
    this.sendPlayers();
  }

  setBots(count: number): void {
    if (this.phase !== 'lobby') return;
    for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
    this.clearBotTimers();
    if (this.messages.some((m) => m.by.startsWith('bot-'))) {
      this.messages = this.messages.filter((m) => !m.by.startsWith('bot-'));
      this.toHost('messages', this.messages);
    }
    const room = MAX_PLAYERS - this.players.size;
    for (let i = 0; i < Math.min(num(count, 0, 80, 0), room); i++) {
      const id = `bot-${i}`;
      const round = Math.floor(i / BOT_NAMES.length);
      this.players.set(id, {
        id, name: BOT_NAMES[i % BOT_NAMES.length]! + (round ? round + 1 : ''), tail: '0000', head: '',
        outfit: i % OUTFIT_COUNT, online: true, bot: true, socketId: null, headData: null, lazy: 0.1 + Math.random() * 0.45,
      });
    }
    this.sendPlayers();
  }

  kick(id: string): void {
    const p = this.players.get(id);
    if (!p || this.phase !== 'lobby') return;
    if (p.socketId) this.io.to(p.socketId).emit('kicked');
    this.players.delete(id);
    log('kick', `${p.name} 내보냄`, this.code);
    this.sendPlayers();
  }

  // ───────── 참가자 ─────────

  join(raw: JoinPayload, socketId: string): JoinResult {
    const name = text(raw?.name, 8);
    const tail = String(raw?.tail ?? '');
    const head = String(raw?.head ?? '');
    if (!name) return { ok: false, error: '이름을 입력해 주세요.' };
    if (!/^\d{4}$/.test(tail)) return { ok: false, error: '전화번호 뒤 4자리를 입력해 주세요.' };
    if (head && (head.length > 300_000 || !HEAD_RE.test(head))) return { ok: false, error: '사진을 다시 올려 주세요.' };

    const headData = head ? {
      key: randomUUID(), type: head.slice(5, head.indexOf(';')), bytes: Buffer.from(head.slice(head.indexOf(',') + 1), 'base64'),
    } : null;
    const look = { head: headData ? `/head/${this.code}/${headData.key}` : '', headData };
    const outfit = Math.floor(num(raw?.outfit, 0, OUTFIT_COUNT - 1, 0));
    // 이름+뒷자리가 같으면 같은 사람으로 보고 이어서 입장
    let p = [...this.players.values()].find((x) => !x.bot && x.name === name && x.tail === tail);
    if (p) {
      if (p.socketId && p.socketId !== socketId) this.io.to(p.socketId).emit('replaced');
      if (!p.online) log('join', `${name} 다시 입장`, this.code);
      Object.assign(p, { ...look, outfit, online: true, socketId });
    } else {
      if (this.players.size >= MAX_PLAYERS) return { ok: false, error: '자리가 모두 찼어요.' };
      p = { id: randomUUID().slice(0, 8), name, tail, ...look, outfit, online: true, bot: false, socketId, lazy: 0 };
      this.players.set(p.id, p);
      log('join', `${name} 입장 (${headData ? '캐릭터 있음' : '기본 얼굴'})`, this.code);
    }
    this.touched = Date.now();
    this.sendPlayers();
    return { ok: true, id: p.id, phase: this.phase };
  }

  head(key: string): { type: string; bytes: Buffer } | null {
    for (const p of this.players.values()) if (p.headData?.key === key) return p.headData;
    return null;
  }

  /** 입장 직후 폰 화면을 현재 상태에 맞춘다 */
  syncPlayer(id: string): void {
    this.game?.sendMe(id);
    if (this.race) this.sendMine(id);
    if (this.phase === 'result') this.sendResult(id);
    const s = this.players.get(id)?.socketId;
    if (s) { this.io.to(s).emit('screen', this.screen); this.io.to(s).emit('photo', this.photo); }
    this.sendMyMessages(id);
  }

  leave(id: string, socketId: string): void {
    const p = this.players.get(id);
    if (!p || p.socketId !== socketId) return;
    p.online = false;
    p.socketId = null;
    log('leave', `${p.name} 연결 끊김`, this.code);
    this.sendPlayers();
  }

  tap(id: string, foot: Foot): void {
    if (this.phase === 'racing' && (foot === 'L' || foot === 'R')) this.race?.tap(id, foot);
  }

  // ───────── 미니게임 ─────────

  /** 달리기가 한창일 때만 막는다. 미니게임끼리는 바로 바꿀 수 있다 */
  private busy(): boolean {
    return this.phase === 'countdown' || this.phase === 'racing';
  }

  openGame(kind: GameKind, setup: unknown): string | null {
    if (this.busy()) return '달리기가 끝난 뒤에 열 수 있어요.';
    if (!this.onlineIds().length) return '아직 입장한 사람이 없어요.';
    const asset = (url: unknown) => (typeof url === 'string' && this.assetKey(url) ? url : '');
    let game: MiniGame;
    if (kind === 'pick') {
      const items = parsePick(setup, asset);
      if (typeof items === 'string') return items;
      game = new PickGame(this.ctx, items);
    } else if (kind === 'quiz' || kind === 'months') {
      const s = parseSurvival(setup, kind, asset);
      if (typeof s === 'string') return s;
      game = new SurvivalGame(this.ctx, kind, s.qs, s.tie);
    } else if (kind === 'rattle') {
      game = new RattleGame(this.ctx, rattleSeconds());
    } else if (kind === 'lotto') {
      game = new LottoGame(this.ctx);
    } else {
      return '알 수 없는 게임이에요.';
    }
    // 이번 게임에서 쓰지 않는 사진은 지운다
    const used = JSON.stringify(setup ?? '');
    for (const key of this.assets.keys()) if (!used.includes(key) && !this.photo.includes(key)) this.assets.delete(key);
    this.stopTimers();
    this.endGame();
    this.race = null;
    this.start = null;
    this.game = game;
    this.setPhase('game');
    game.refresh();
    const names: Record<string, string> = { pick: '돌잡이', quiz: '퀴즈', months: '개월 맞히기', rattle: '딸랑이', lotto: '행운의 번호' };
    log('game', `${names[kind] ?? kind} 열기 (${game.ids.length}명)`, this.code);
    return null;
  }

  /** 게임 소개 화면을 폰에도 같이 띄운다 */
  call(kind: string): void {
    if ((GAME_KINDS as readonly string[]).includes(kind)) this.io.to(this.channel).emit('call', kind);
  }

  hostGame(m: HostMsg): void {
    this.touched = Date.now();
    this.game?.host(m);
  }

  playerGame(id: string, m: PlayerMsg): void {
    if (m && typeof m === 'object') this.game?.player(id, m);
  }

  addAsset(type: string, bytes: Buffer): string | null {
    let total = bytes.length;
    for (const a of this.assets.values()) total += a.bytes.length + (a.small?.bytes.length ?? 0);
    if (total > 60 * 1024 * 1024 || this.assets.size >= 120) return null;
    const key = randomUUID();
    this.assets.set(key, { type, bytes });
    return `/asset/${this.code}/${key}`;
  }

  asset(key: string, small = false): { type: string; bytes: Buffer } | null {
    const a = this.assets.get(key);
    return (small && a?.small) || a || null;
  }

  /** 폰에서 보는 작은 사진을 큰 사진에 붙인다(폰은 주소 뒤에 ?s=1) */
  addSmallAsset(key: string, type: string, bytes: Buffer): boolean {
    const a = this.assets.get(key);
    if (!a || bytes.length >= a.bytes.length) return false;
    a.small = { type, bytes };
    return true;
  }

  profilePhotoOf(key: string): { type: string; bytes: Buffer } | null {
    return this.profilePhoto?.key === key ? this.profilePhoto : null;
  }

  // ───────── 축하 메시지 · 단체 사진 ─────────

  addMessage(id: string, raw: unknown): string | null {
    const p = this.players.get(id);
    if (!p) return '먼저 입장해 주세요.';
    const body = text(raw, MSG_MAX);
    if (!body) return '메시지를 적어 주세요.';
    if (this.messages.filter((m) => m.by === id).length >= MSG_PER_PERSON) return `메시지는 한 사람이 ${MSG_PER_PERSON}개까지 남길 수 있어요.`;
    if (this.messages.length >= MSG_LIMIT) return '메시지가 가득 찼어요.';
    this.messages.push({ id: randomUUID().slice(0, 8), by: id, name: p.name, text: body, at: Date.now(), hidden: false });
    this.touched = Date.now();
    this.toHost('messages', this.messages);
    this.sendMyMessages(id);
    if (!p.bot) log('message', `${p.name} 축하 메시지 (${this.messages.length}번째)`, this.code);
    return null;
  }

  /** 사회자가 부적절한 메시지를 가리거나 다시 보인다 */
  hideMessage(id: string, hidden: boolean): void {
    const m = this.messages.find((x) => x.id === id);
    if (!m) return;
    m.hidden = hidden === true;
    this.toHost('messages', this.messages);
    this.sendMyMessages(m.by);
    log('message', `메시지 ${m.hidden ? '숨김' : '다시 보임'} (${m.name})`, this.code);
  }

  /** 서버가 다시 켜졌을 때 사회자 PC에 남아 있던 메시지를 되살린다 */
  restoreMessages(list: unknown): void {
    if (this.messages.length || !Array.isArray(list)) return;
    for (const raw of list.slice(0, MSG_LIMIT)) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const body = text(r.text, MSG_MAX);
      if (!body) continue;
      this.messages.push({
        id: text(r.id, 12) || randomUUID().slice(0, 8), by: text(r.by, 12), name: text(r.name, 8),
        text: body, at: Number(r.at) || Date.now(), hidden: r.hidden === true,
      });
    }
    if (this.messages.length) {
      log('message', `메시지 ${this.messages.length}개 되살림`, this.code);
      this.toHost('messages', this.messages);
    }
  }

  setScreen(s: unknown): void {
    const next: Screen = s === 'wall' || s === 'photo' ? s : '';
    if (next === this.screen) return;
    this.screen = next;
    this.io.to(this.channel).emit('screen', next);
    this.clearBotTimers();
    if (next) log('screen', next === 'wall' ? '축하 메시지 화면' : '단체 사진 화면', this.code);
    // 연습용 친구가 있으면 메시지를 몇 개 남겨 화면을 미리 볼 수 있게 한다
    if (next === 'wall') {
      const bots = [...this.players.values()].filter((p) => p.bot && !this.messages.some((m) => m.by === p.id));
      bots.slice(0, BOT_MSGS.length).forEach((b, i) => {
        const t = setTimeout(() => { this.botTimers.delete(t); this.addMessage(b.id, BOT_MSGS[i]); }, 800 + i * 1500);
        this.botTimers.add(t);
      });
    }
  }

  setPhoto(url: unknown): void {
    if (typeof url !== 'string' || !this.assetKey(url)) return;
    this.photo = url;
    this.io.to(this.channel).emit('photo', url);
    log('photo', `단체 사진 찍음 (${this.onlineIds().length}명)`, this.code);
  }

  private sendMyMessages(id: string): void {
    const s = this.players.get(id)?.socketId;
    if (!s) return;
    const mine: MyMessage[] = this.messages.filter((m) => m.by === id).map(({ id: mid, text: t, hidden }) => ({ id: mid, text: t, hidden }));
    this.io.to(s).emit('mymsgs', mine);
  }

  private clearBotTimers(): void {
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
  }

  /** 관리자 페이지에 보여 줄 요약(전화번호·사진은 빼고) */
  adminInfo() {
    const all = [...this.players.values()];
    const people = all.filter((p) => !p.bot);
    return {
      code: this.code, eventName: this.profile.eventName, createdAt: this.createdAt, touched: this.touched,
      host: !!this.hostSocket, remote: !!this.remoteKey, phase: this.phase, game: this.game?.kind ?? (this.race ? 'race' : ''), screen: this.screen,
      online: people.filter((p) => p.online).length, total: people.length, bots: all.length - people.length,
      withHead: people.filter((p) => p.head).length, messages: this.messages.length, hidden: this.messages.filter((m) => m.hidden).length,
      photo: !!this.photo, assets: this.assets.size,
    };
  }

  private assetKey(url: string): string | null {
    const m = new RegExp(`^/asset/${this.code}/([\\w-]{36})$`).exec(url);
    return m && this.assets.has(m[1]!) ? m[1]! : null;
  }

  private endGame(): void {
    this.game?.dispose();
    this.game = null;
  }

  private onlineIds(): string[] {
    return [...this.players.values()].filter((p) => p.online).map((p) => p.id);
  }

  private readonly ctx: GameCtx = {
    online: () => this.onlineIds(),
    isBot: (id) => this.players.get(id)?.bot ?? false,
    name: (id) => this.players.get(id)?.name ?? '',
    toHost: (e, d) => this.toHost(e, d),
    toPlayer: (id, e, d) => {
      const s = this.players.get(id)?.socketId;
      if (s) this.io.to(s).emit(e, d);
    },
  };

  // ───────── 진행 ─────────

  private run(): void {
    const race = this.race;
    if (!race) return;
    this.setPhase('racing');
    let n = 0;
    let last = performance.now();
    let acc = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      // 서버가 잠깐 밀려도 실제 시간만큼만 진행한다
      acc = Math.min(acc + (now - last) / 1000, 0.5);
      last = now;
      while (acc >= TICK && !race.over) {
        acc -= TICK;
        n++;
        if (n % 5 === 0) for (const p of this.players.values()) if (p.bot) race.botTap(p.id, p.lazy);
        race.step(TICK);
        if (n % SNAP_EVERY === 0) this.sendSnap(race);
        if (n % MINE_EVERY === 0) for (const p of this.players.values()) this.sendMine(p.id);
      }
      if (race.over) this.finish(race);
    }, 1000 / 60);
  }

  private finish(race: Race): void {
    this.stopTimers();
    this.touched = Date.now();
    this.sendSnap(race);
    this.rows = race.ranking();
    this.setPhase('result');
    log('game', `달리기 끝 (1등 ${this.players.get(this.rows[0]?.id ?? '')?.name ?? '-'})`, this.code);
    this.toHost('race:result', this.rows);
    for (const p of this.players.values()) this.sendResult(p.id);
  }

  private sendSnap(race: Race): void {
    const snap: RaceSnap = { t: Math.round(race.time * 1000), runners: race.snap(), closing: Math.ceil(race.closing) };
    this.toHost('race:snap', snap);
  }

  private sendMine(id: string): void {
    const p = this.players.get(id);
    const race = this.race;
    if (!p?.socketId || !race || !this.start?.ids.includes(id)) return;
    const mine: MyRace = {
      rank: race.ranking().findIndex((r) => r.id === id) + 1,
      total: race.runners.length,
      progress: race.progress(id),
      finished: race.isFinished(id),
      bump: race.isBumped(id),
    };
    this.io.to(p.socketId).emit('race:mine', mine);
  }

  private sendResult(id: string): void {
    const p = this.players.get(id);
    const row = this.rows.find((r) => r.id === id);
    if (p?.socketId && row) this.io.to(p.socketId).emit('race:result', { ...row, total: this.rows.length });
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.touched = Date.now();
    this.toHost('phase', phase);
    this.io.to(this.channel).emit('phase', phase);
  }

  private stopTimers(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.ready) clearTimeout(this.ready);
    this.timer = this.ready = null;
  }

  private sendPlayers(): void {
    const list: PlayerInfo[] = [...this.players.values()].map(
      ({ id, name, tail, head, outfit, online, bot }) => ({ id, name, tail, head, outfit, online, bot }),
    );
    this.toHost('players', list);
  }

  private toHost(event: string, data: unknown): void {
    if (this.hostSocket) this.io.to(this.hostSocket).emit(event, data);
  }

  /** 참가자 폰이 모인 채널 */
  get channel(): string {
    return `room:${this.code}`;
  }

  dispose(): void {
    this.stopTimers();
    this.clearBotTimers();
    this.messages = [];
    this.endGame();
    this.assets.clear();
    this.io.to(this.channel).emit('closed');
    this.players.clear();
  }
}

function text(v: unknown, max: number): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}
function num(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = Number(v);
  return v == null || !Number.isFinite(n) ? fallback : Math.min(hi, Math.max(lo, n));
}
function shuffle<T>(a: T[]): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
}
