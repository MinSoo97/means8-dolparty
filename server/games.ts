/**
 * 미니게임 진행 규칙. 화면과 무관하게 서버가 판정하고, 사회자·폰에는 각자 볼 것만 보낸다.
 * 연습용 친구(봇)도 여기서 직접 움직인다.
 */
import { randomInt } from 'node:crypto';
import {
  LOTTO_LINES, normalizeAnswer, type LottoStep, type LottoView, type Act, type GameKind, type HostMsg, type NextMove, type PickHost, type PickItem, type PickMe,
  type PickStep, type PlayerMsg, type QPublic, type QSetup, type RattleHost, type RattleMe, type RattleStep,
  type Reveal, type SurvivalHost, type SurvivalMe, type SurvivalStep, type TieRule,
} from '../shared/games.ts';

export interface GameCtx {
  /** 지금 접속해 있는 모든 참가자 */
  online(): string[];
  isBot(id: string): boolean;
  name(id: string): string;
  toHost(event: string, data: unknown): void;
  toPlayer(id: string, event: string, data: unknown): void;
}

const ACT_BURST = 4;
const ACT_PER_SEC = 6;

export abstract class MiniGame {
  abstract readonly kind: GameKind;
  protected readonly ctx: GameCtx;
  /** 시작할 때 있던 사람만 참가한다. 나중에 들어온 사람은 구경 */
  readonly ids: string[];
  private timers = new Set<NodeJS.Timeout>();
  private acts: Act[] = [];
  private bucket = new Map<string, { n: number; at: number }>();

  constructor(ctx: GameCtx) {
    this.ctx = ctx;
    this.ids = ctx.online();
    this.every(() => {
      if (!this.acts.length) return;
      this.ctx.toHost('game:acts', this.acts);
      this.acts = [];
    }, 150);
  }

  abstract hostView(): unknown;
  protected abstract playerView(id: string): unknown;
  host(_m: HostMsg): void {}
  player(_id: string, _m: PlayerMsg): void {}

  refresh(): void {
    this.refreshHost();
    for (const id of this.ctx.online()) this.sendMe(id);
  }
  refreshHost(): void {
    this.ctx.toHost('game:host', this.hostView());
  }
  sendMe(id: string): void {
    this.ctx.toPlayer(id, 'game:me', this.ids.includes(id) ? this.playerView(id) : { kind: this.kind, step: 'watch' });
  }

  /** 응원·재롱 버튼. 한 사람이 너무 빨리 눌러도 화면이 넘치지 않게 끊는다 */
  protected act(id: string, kind: number): boolean {
    const now = Date.now();
    const b = this.bucket.get(id) ?? { n: ACT_BURST, at: now };
    b.n = Math.min(ACT_BURST, b.n + ((now - b.at) / 1000) * ACT_PER_SEC);
    b.at = now;
    this.bucket.set(id, b);
    if (b.n < 1) return false;
    b.n -= 1;
    this.acts.push([id, kind]);
    return true;
  }

  protected later(f: () => void, ms: number): void {
    const t = setTimeout(() => { this.timers.delete(t); f(); }, ms);
    this.timers.add(t);
  }
  protected every(f: () => void, ms: number): void {
    this.timers.add(setInterval(f, ms).unref());
  }
  protected bots(): string[] {
    return this.ids.filter((id) => this.ctx.isBot(id));
  }

  dispose(): void {
    for (const t of this.timers) { clearTimeout(t); clearInterval(t); }
    this.timers.clear();
  }
}

// ───────── 이거일까 저거일까 나의 첫물건은 ─────────

export class PickGame extends MiniGame {
  readonly kind = 'pick' as const;
  private step: PickStep = 'vote';
  private votes = new Map<string, string>();
  private chosen: string | null = null;

  constructor(ctx: GameCtx, private items: PickItem[]) {
    super(ctx);
    for (const id of this.bots()) {
      this.later(() => this.player(id, { t: 'vote', id: pickRandom(items).id }), 800 + Math.random() * 7000);
    }
    this.every(() => {
      if (this.step !== 'cheer') return;
      for (const id of this.bots()) if (Math.random() < 0.18) this.player(id, { t: 'act', kind: 0 });
    }, 300);
  }

  hostView(): PickHost {
    return { kind: 'pick', step: this.step, items: this.items, votes: Object.fromEntries(this.votes), chosen: this.chosen };
  }
  protected playerView(id: string): PickMe {
    return { kind: 'pick', step: this.step, items: this.items, mine: this.votes.get(id) ?? null, chosen: this.chosen };
  }

  player(id: string, m: PlayerMsg): void {
    if (!this.ids.includes(id)) return;
    if (m.t === 'vote' && this.step === 'vote' && !this.votes.has(id) && this.items.some((i) => i.id === m.id)) {
      this.votes.set(id, m.id);
      this.refreshHost();
      this.sendMe(id);
    }
    if (m.t === 'act' && this.step === 'cheer' && this.votes.has(id)) this.act(id, 0);
  }

  host(m: HostMsg): void {
    if (m.t === 'close' && this.step === 'vote') {
      this.step = 'cheer';
      this.refresh();
    }
    // 잘못 눌렀으면 다시 고를 수 있다
    if (m.t === 'grab' && this.step !== 'vote' && this.items.some((i) => i.id === m.id)) {
      this.step = 'grab';
      this.chosen = m.id;
      this.refresh();
    }
  }
}

// ───────── 맞춰봐라 누가제일 잘아나 / 이때인가 많이컸네 우리아기 ─────────

/** 틀리면 탈락, 한 명 남을 때까지 이어 푸는 문제 게임 */
export class SurvivalGame extends MiniGame {
  readonly kind: 'quiz' | 'months';
  private step: SurvivalStep = 'ready';
  private qi = -1;
  private alive: string[];
  private answers = new Map<string, string>();
  private reveal: Reveal | null = null;
  private winners: string[] = [];

  constructor(ctx: GameCtx, kind: 'quiz' | 'months', private qs: QSetup[], private tie: TieRule) {
    super(ctx);
    this.kind = kind;
    this.alive = [...this.ids];
  }

  private get q(): QSetup | null {
    return this.qs[this.qi] ?? null;
  }

  private publicQ(): QPublic | null {
    const q = this.q;
    if (!q) return null;
    return { no: this.qi + 1, total: this.qs.length, text: q.text, img: q.img, mode: q.mode, options: q.options };
  }

  private nextMove(): NextMove | null {
    if (this.step !== 'reveal' || this.reveal?.allOut) return null;
    if (this.alive.length === 1) return 'winner';
    if (this.qi >= this.qs.length - 1) return this.tie === 'all' ? 'cowinners' : 'pick';
    return 'next';
  }

  hostView(): SurvivalHost {
    return {
      kind: this.kind, step: this.step, q: this.publicQ(),
      film: this.kind === 'months' ? this.qs.map((q) => q.img) : [],
      alive: this.alive,
      answered: this.step === 'ask' ? this.alive.filter((id) => this.answers.has(id)) : [],
      reveal: this.reveal, next: this.nextMove(), winners: this.winners, total: this.qs.length,
    };
  }

  protected playerView(id: string): SurvivalMe {
    const r = this.reveal;
    const tookPart = r ? r.right.includes(id) || r.out.includes(id) : false;
    return {
      kind: this.kind, step: this.step, q: this.publicQ(),
      alive: this.alive.includes(id), mine: this.answers.get(id) ?? null,
      outcome: this.step === 'reveal' && tookPart ? (r!.right.includes(id) ? 'right' : 'wrong') : null,
      label: this.step === 'reveal' ? r!.label : '',
      aliveCount: this.alive.length, winner: this.winners.includes(id), winnerNames: this.winners.map((w) => this.ctx.name(w)),
    };
  }

  player(id: string, m: PlayerMsg): void {
    if (m.t !== 'answer' || this.step !== 'ask' || !this.alive.includes(id) || this.answers.has(id)) return;
    const q = this.q!;
    const v = String(m.value ?? '').trim().slice(0, 30);
    const ok = q.mode === 'text' ? v.length > 0
      : q.mode === 'choice' ? /^\d+$/.test(v) && Number(v) < q.options.length
      : /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 12;
    if (!ok) return;
    this.answers.set(id, v);
    this.refreshHost();
    this.sendMe(id);
  }

  host(m: HostMsg): void {
    const s = this.step;
    if (m.t === 'next' && (s === 'ready' || (s === 'reveal' && this.nextMove()))) return this.advance();
    if (m.t === 'reveal' && s === 'ask') return this.judge();
    if (m.t === 'revive' && s === 'reveal' && this.reveal?.allOut) return this.advance();
    if (m.t === 'restart' && s === 'reveal' && this.reveal?.allOut) {
      this.alive = [...this.ids];
      this.qi = -1;
      return this.ask();
    }
    if (m.t === 'pick' && s === 'pickOne' && this.alive.includes(m.id)) return this.finish([m.id]);
  }

  /** 다음 문제로 가거나, 남은 사람으로 끝낸다 */
  private advance(): void {
    if (this.step === 'ready') return this.ask();
    if (this.alive.length === 1) return this.finish(this.alive);
    if (this.qi >= this.qs.length - 1) {
      if (this.tie === 'all') return this.finish(this.alive);
      this.step = 'pickOne';
      return this.refresh();
    }
    this.ask();
  }

  private ask(): void {
    this.qi++;
    this.step = 'ask';
    this.answers.clear();
    this.reveal = null;
    this.refresh();
    const q = this.q!;
    for (const id of this.bots()) {
      if (!this.alive.includes(id)) continue;
      this.later(() => {
        const right = Math.random() < 0.55;
        const value = q.mode === 'text' ? (right ? q.answers[0]! : '모르겠어요')
          : q.mode === 'choice' ? String(right ? q.correct : Math.floor(Math.random() * q.options.length))
          : String(right ? q.month : 1 + Math.floor(Math.random() * 12));
        this.player(id, { t: 'answer', value });
      }, 1200 + Math.random() * 6000);
    }
  }

  private isRight(v: string | undefined): boolean {
    const q = this.q!;
    if (v === undefined) return false;
    if (q.mode === 'text') return q.answers.some((a) => normalizeAnswer(a) === normalizeAnswer(v));
    if (q.mode === 'choice') return Number(v) === q.correct;
    return Number(v) === q.month;
  }

  private judge(): void {
    const q = this.q!;
    const right = this.alive.filter((id) => this.isRight(this.answers.get(id)));
    const counts = q.options.map((_, i) => this.alive.filter((id) => this.answers.get(id) === String(i)).length);
    const label = q.mode === 'text' ? q.answers[0]!
      : q.mode === 'choice' ? `${q.correct + 1}번${q.options[q.correct]!.text ? ` ${q.options[q.correct]!.text}` : ''}`
      : `${q.month}개월`;
    const allOut = right.length === 0;
    // 모두 틀리면 일단 그대로 두고 사회자가 정한다
    this.reveal = { right, out: allOut ? [...this.alive] : this.alive.filter((id) => !right.includes(id)), allOut, label, correct: q.correct, counts };
    if (!allOut) this.alive = right;
    this.step = 'reveal';
    this.refresh();
  }

  private finish(winners: string[]): void {
    this.winners = [...winners];
    this.step = 'done';
    this.refresh();
  }
}

// ───────── 우쭈쭈 딸랑딸랑 여기보세요 ─────────

export class RattleGame extends MiniGame {
  readonly kind = 'rattle' as const;
  private step: RattleStep = 'ready';
  private seats: string[];
  private taps = new Map<string, number>();
  private recent = new Map<string, number>();
  private target: string | null = null;
  private reach = 0;
  private move = 0;
  private endsAt = 0;
  private winner: string | null = null;

  constructor(ctx: GameCtx, private seconds: number) {
    super(ctx);
    this.seats = shuffled(this.ids);
    this.every(() => {
      if (this.step !== 'play') return;
      for (const id of this.bots()) if (Math.random() < 0.22) this.player(id, { t: 'act', kind: Math.floor(Math.random() * 4) });
    }, 300);
  }

  hostView(): RattleHost {
    return { kind: 'rattle', step: this.step, seats: this.seats, target: this.target, reach: this.reach, move: this.move, winner: this.winner };
  }
  protected playerView(id: string): RattleMe {
    return {
      kind: 'rattle', step: this.step, near: this.target === id && this.reach > 0.3, winner: this.winner === id,
      winnerName: this.winner ? this.ctx.name(this.winner) : '',
    };
  }

  player(id: string, m: PlayerMsg): void {
    if (m.t !== 'act' || this.step !== 'play' || !this.ids.includes(id)) return;
    const kind = Math.floor(Number(m.kind));
    if (!(kind >= 0 && kind < 4) || !this.act(id, kind)) return;
    this.taps.set(id, (this.taps.get(id) ?? 0) + 1);
    this.recent.set(id, (this.recent.get(id) ?? 0) + 1);
  }

  host(m: HostMsg): void {
    if (m.t !== 'go' || this.step !== 'ready' || this.seats.length === 0) return;
    this.step = 'play';
    this.endsAt = Date.now() + this.seconds * 1000;
    this.refresh();
    this.wander();
  }

  /**
   * 아기가 다음에 기어갈 사람. 대부분은 가려다 말고 방향을 바꾸고, 가끔 코앞까지 간다.
   * 끝날 때가 가까우면 더 자주 망설인다. 최근에 열심히 누른 사람에게 끌리지만 결국은 운
   */
  private wander(): void {
    if (this.step !== 'play') return;
    const left = this.endsAt - Date.now();
    if (left <= 0) return this.choose();
    const pool = this.seats.length > 1 ? this.seats.filter((id) => id !== this.target) : this.seats;
    const hurry = left < 4500;
    const reach = hurry ? 0.3 + Math.random() * 0.25 : Math.random() < 0.3 ? 0.92 : 0.35 + Math.random() * 0.3;
    this.moveTo(weighted(pool, (id) => 1 + (this.recent.get(id) ?? 0) * 0.5), reach);
    for (const [k, v] of this.recent) this.recent.set(k, v * 0.3);
    const wait = hurry ? 650 + Math.random() * 300 : reach > 0.9 ? 2300 + Math.random() * 700 : 1200 + Math.random() * 900;
    this.later(() => this.wander(), Math.min(wait, Math.max(300, left)));
  }

  private moveTo(id: string, reach: number): void {
    const old = this.target;
    this.target = id;
    this.reach = reach;
    this.move++;
    this.refreshHost();
    for (const p of new Set([old, id])) if (p) this.sendMe(p);
  }

  private choose(): void {
    // 많이 누를수록 조금 유리하다(최대 두 배)
    this.winner = weighted(this.seats, (id) => 1 + Math.min(this.taps.get(id) ?? 0, 80) / 80);
    this.target = this.winner;
    this.reach = 1;
    this.move++;
    this.step = 'done';
    this.refresh();
  }
}

// ───────── 행운의아기 나에게도 행운의번호를 ─────────

/** 공을 던질 때마다 1~45 중 6개를 한 줄씩 공개한다. 모두가 같은 번호를 본다 */
export class LottoGame extends MiniGame {
  readonly kind = 'lotto' as const;
  private step: LottoStep = 'ready';
  private shown = 0;
  private lines: number[][] = Array.from({ length: LOTTO_LINES }, () => {
    const pool = Array.from({ length: 45 }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    return pool.slice(0, 6).sort((a, b) => a - b);
  });

  hostView(): LottoView {
    return { kind: 'lotto', step: this.step, lines: this.lines.slice(0, this.shown) };
  }
  protected playerView(): LottoView {
    return this.hostView();
  }
  /** 늦게 들어온 사람도 번호는 받아 가게 */
  sendMe(id: string): void {
    this.ctx.toPlayer(id, 'game:me', this.playerView());
  }

  host(m: HostMsg): void {
    if (m.t !== 'go' || this.step !== 'ready') return;
    this.step = 'throw';
    this.refresh();
    for (let i = 0; i < LOTTO_LINES; i++) {
      this.later(() => {
        this.shown = i + 1;
        if (this.shown === LOTTO_LINES) this.later(() => { this.step = 'done'; this.refresh(); }, 2600);
        this.refresh();
      }, 1800 + i * 3600);
    }
  }
}

// ───────── 도구 ─────────

function pickRandom<T>(a: T[]): T {
  return a[Math.floor(Math.random() * a.length)]!;
}
export function weighted<T>(a: T[], w: (x: T) => number): T {
  const ws = a.map(w);
  let r = Math.random() * ws.reduce((s, x) => s + x, 0);
  for (let i = 0; i < a.length; i++) if ((r -= ws[i]!) < 0) return a[i]!;
  return a[a.length - 1]!;
}
function shuffled<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
}

// ───────── 사회자가 보낸 준비 내용 검사 ─────────

const str = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
type AssetCheck = (url: unknown) => string;

export function parsePick(raw: unknown, asset: AssetCheck): PickItem[] | string {
  const list = Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : [];
  const items = list.slice(0, 12).map((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>;
    return { id: `i${i}`, name: str(o.name, 12), meaning: str(o.meaning, 20), icon: str(o.icon, 8) || '🎁', img: asset(o.img) };
  }).filter((i) => i.name);
  return items.length >= 2 ? items : '돌잡이 물건을 두 개 이상 넣어 주세요.';
}

export function parseSurvival(raw: unknown, kind: 'quiz' | 'months', asset: AssetCheck): { qs: QSetup[]; tie: TieRule } | string {
  const r = (raw ?? {}) as { questions?: unknown; tie?: unknown };
  const tie: TieRule = r.tie === 'host' ? 'host' : 'all';
  const list = Array.isArray(r.questions) ? r.questions.slice(0, 40) : [];
  const qs: QSetup[] = [];
  for (const x of list) {
    const o = (x ?? {}) as Record<string, unknown>;
    if (kind === 'months') {
      const month = Number(o.month);
      const img = asset(o.img);
      if (img && Number.isInteger(month) && month >= 1 && month <= 12) {
        qs.push({ text: '', img, mode: 'month', options: [], answers: [], correct: -1, month });
      }
      continue;
    }
    const text = str(o.text, 80);
    const img = asset(o.img);
    if (!text && !img) continue;
    if (o.mode === 'text') {
      const answers = (Array.isArray(o.answers) ? o.answers : []).map((a) => str(a, 30)).filter((a) => normalizeAnswer(a));
      if (answers.length) qs.push({ text, img, mode: 'text', options: [], answers: answers.slice(0, 10), correct: -1, month: 0 });
    } else {
      const options = (Array.isArray(o.options) ? o.options : []).slice(0, 6).map((p) => {
        const q = (p ?? {}) as Record<string, unknown>;
        return { text: str(q.text, 30), img: asset(q.img), sound: q.sound === true };
      });
      const correct = Number(o.correct);
      const usable = options.every((p) => p.text || p.img || p.sound);
      if (options.length >= 2 && usable && Number.isInteger(correct) && correct >= 0 && correct < options.length) {
        qs.push({ text, img, mode: 'choice', options, answers: [], correct, month: 0 });
      }
    }
  }
  if (!qs.length) return kind === 'months' ? '개월 수를 적은 아이 사진을 넣어 주세요.' : '정답까지 적은 문제를 하나 이상 넣어 주세요.';
  if (kind === 'months') return { qs: shuffled(qs), tie };
  return { qs, tie };
}

/** 몇 초 고민할지 아무도 모르게 20~30초 사이에서 고른다 */
export function rattleSeconds(): number {
  return 20 + Math.random() * 10;
}
