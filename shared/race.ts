/**
 * 달려라 달래줘라 안아줘라 — 달리기 규칙.
 * 화면과 무관한 순수 계산이라 서버가 판정하고, 사회자 화면은 트랙 모양(curvature)만 같이 쓴다.
 *
 * 좌표: s = 트랙 중심선을 따라간 거리, d = 중심선에서 벗어난 거리(+가 오른쪽), h = 몸 방향(+가 오른쪽)
 */
import type { Foot, RaceConfig, RunnerSnap } from './types.ts';

export const TRACK_HALF = 7;
export const ROW_SIZE = 14;
export const ROW_GAP = 1.3;

const WALL = TRACK_HALF - 0.6;
/** 좌우 번갈아 눌렀을 때 / 같은 쪽을 연달아 눌렀을 때 붙는 속도 */
const PUSH_ALT = 1.35;
const PUSH_SAME = 0.5;
const DRAG = 0.75;
const MAX_SPEED = 12;
/** 한 번 누를 때 몸이 돌아가는 각도(rad) */
const TURN_ALT = 0.09;
const TURN_SAME = 0.13;
const MAX_TURN = 0.75;
/** 손을 떼면 몸이 트랙 방향으로 되돌아오는 정도 */
const STRAIGHTEN = 1.1;
/** 커브에서 바깥으로 밀려나는 정도 */
const CURVE_PUSH = 1.0;
/** 한 사람이 1초에 인정받는 최대 터치 수(자동 클릭 방지) */
const MAX_TAPS_PER_SEC = 12;

/** 3등이 들어온 뒤 나머지에게 주는 시간(초) */
export const CLOSING_SECONDS = 12;
const TIME_LIMIT = 180;

/** 거리 s에서 트랙이 휘는 정도(+면 왼쪽 커브). 출발·결승 구간은 직선 */
export function curvature(s: number, cfg: RaceConfig): number {
  const from = 22;
  const to = cfg.length - 26;
  if (s <= from || s >= to) return 0;
  const u = s - from;
  const ease = Math.min(1, u / 12, (to - s) / 12);
  return cfg.curve * ease * (0.02 * Math.sin(u / 17) + 0.013 * Math.sin(u / 8.5 + 1.1));
}

interface Runner {
  id: string;
  s: number;
  d: number;
  h: number;
  v: number;
  /** 뒷줄에서 출발한 거리만큼 보정하는 배율 */
  boost: number;
  foot: Foot | null;
  tapBudget: number;
  bump: number;
  rank: number;
  time: number | null;
}

export class Race {
  readonly cfg: RaceConfig;
  readonly runners: Runner[];
  private byId = new Map<string, Runner>();
  private finishedCount = 0;
  time = 0;
  closing = -1;
  over = false;

  constructor(cfg: RaceConfig, ids: string[]) {
    this.cfg = cfg;
    this.runners = ids.map((id, i) => {
      const row = Math.floor(i / ROW_SIZE);
      const inRow = Math.min(ROW_SIZE, ids.length - row * ROW_SIZE);
      const col = i % ROW_SIZE;
      const gap = Math.min(1.6, (WALL * 2) / Math.max(1, inRow - 1));
      const back = 1 + row * ROW_GAP;
      return {
        id,
        s: -back,
        d: (col - (inRow - 1) / 2) * gap,
        h: 0,
        v: 0,
        boost: (cfg.length + back) / (cfg.length + 1),
        foot: null,
        tapBudget: 3,
        bump: 0,
        rank: 0,
        time: null,
      };
    });
    for (const r of this.runners) this.byId.set(r.id, r);
  }

  tap(id: string, foot: Foot): void {
    const r = this.byId.get(id);
    if (!r || r.rank || this.over || r.tapBudget < 1) return;
    r.tapBudget -= 1;
    const alternate = r.foot !== foot;
    r.foot = foot;
    r.v = Math.min(MAX_SPEED, r.v + (alternate ? PUSH_ALT : PUSH_SAME));
    const turn = alternate ? TURN_ALT : TURN_SAME;
    r.h = clamp(r.h + (foot === 'L' ? -turn : turn), -MAX_TURN, MAX_TURN);
  }

  step(dt: number): void {
    if (this.over) return;
    this.time += dt;
    const crossed: Runner[] = [];

    for (const r of this.runners) {
      r.tapBudget = Math.min(3, r.tapBudget + MAX_TAPS_PER_SEC * dt);
      if (r.rank) continue;

      r.v *= Math.exp(-DRAG * dt);
      r.h += curvature(r.s, this.cfg) * r.v * CURVE_PUSH * dt;
      r.h *= Math.exp(-STRAIGHTEN * dt);
      r.s += r.v * r.boost * Math.cos(r.h) * dt;
      r.d += r.v * Math.sin(r.h) * dt;
      r.bump = Math.max(0, r.bump - dt);

      if (Math.abs(r.d) > WALL) {
        const side = Math.sign(r.d);
        r.d = side * WALL;
        r.v *= Math.exp(-2.2 * dt);
        if (r.h * side > 0) r.h *= -0.3;
        r.bump = 0.35;
      }
      if (r.s >= this.cfg.length) crossed.push(r);
    }

    // 같은 틱에 들어오면 더 멀리 간 사람이 앞선다
    crossed.sort((a, b) => b.s - a.s);
    for (const r of crossed) {
      r.rank = ++this.finishedCount;
      r.time = this.time;
    }

    this.separate();
    this.checkEnd(dt);
  }

  /** 서로 겹치지 않게 옆으로만 살짝 밀어낸다(속도에는 영향 없음) */
  private separate(): void {
    const rs = this.runners;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i]!;
        const b = rs[j]!;
        if (a.rank || b.rank || Math.abs(a.s - b.s) > 0.7 || (a.v < 0.5 && b.v < 0.5)) continue;
        const gap = b.d - a.d;
        if (Math.abs(gap) >= 0.8) continue;
        const push = (0.8 - Math.abs(gap)) * 0.08 * (gap >= 0 ? 1 : -1);
        a.d = clamp(a.d - push, -WALL, WALL);
        b.d = clamp(b.d + push, -WALL, WALL);
      }
    }
  }

  private checkEnd(dt: number): void {
    const total = this.runners.length;
    if (this.closing < 0) {
      if (this.finishedCount >= Math.min(3, total)) this.closing = CLOSING_SECONDS;
    } else {
      this.closing = Math.max(0, this.closing - dt);
    }
    if (this.finishedCount >= total || this.closing === 0 || this.time > TIME_LIMIT) this.over = true;
  }

  /** 완주자는 들어온 순서, 나머지는 멀리 간 순서 */
  ranking(): { id: string; rank: number; time: number | null }[] {
    return [...this.runners]
      .sort((a, b) => (a.rank || 1e6) - (b.rank || 1e6) || b.s - a.s)
      .map((r, i) => ({ id: r.id, rank: i + 1, time: r.time }));
  }

  progress(id: string): number {
    const r = this.byId.get(id);
    return r ? clamp(r.s / this.cfg.length, 0, 1) : 0;
  }

  isBumped(id: string): boolean {
    return (this.byId.get(id)?.bump ?? 0) > 0;
  }

  isFinished(id: string): boolean {
    return (this.byId.get(id)?.rank ?? 0) > 0;
  }

  snap(): RunnerSnap[] {
    return this.runners.map((r) => [
      round(r.s, 100), round(r.d, 100), round(r.h, 100), round(r.v, 10), r.rank, r.bump > 0 ? 1 : 0,
    ]);
  }

  /** 리허설용 자동 참가자: 벽에 붙지 않게 방향을 맞추며 번갈아 누른다 */
  botTap(id: string, lazy: number): void {
    const r = this.byId.get(id);
    if (!r || r.rank) return;
    const lean = r.h + r.d * 0.06 + (Math.random() - 0.5) * 0.25;
    const want: Foot = lean > 0.16 ? 'L' : lean < -0.16 ? 'R' : r.foot === 'L' ? 'R' : 'L';
    if (Math.random() > lazy) this.tap(id, want);
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function round(v: number, k: number): number {
  return Math.round(v * k) / k;
}
