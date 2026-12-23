/** 달리기 외 미니게임 네 가지가 서버·사회자·폰 사이에 주고받는 모양 */

export type GameKind = 'pick' | 'quiz' | 'months' | 'rattle' | 'lotto';
export const GAME_KINDS = ['race', 'pick', 'quiz', 'months', 'rattle', 'lotto'] as const;
/** 마지막 문제까지 여러 명이 남았을 때: 공동 우승 / 사회자가 고르기 */
export type TieRule = 'all' | 'host';

// ───────── 이거일까 저거일까 나의 첫물건은 ─────────
export interface PickItem { id: string; name: string; meaning: string; icon: string; img: string }
export interface PickSetup { items: PickItem[] }
export type PickStep = 'vote' | 'cheer' | 'grab';
export interface PickHost {
  kind: 'pick'; step: PickStep; items: PickItem[];
  /** 참가자 id → 고른 물건 id */
  votes: Record<string, string>;
  chosen: string | null;
}
export interface PickMe { kind: 'pick'; step: PickStep; items: PickItem[]; mine: string | null; chosen: string | null }

// ───────── 맞춰봐라 누가제일 잘아나 / 이때인가 많이컸네 우리아기 ─────────
export interface QOption { text: string; img: string; sound: boolean }
/** 폰에 보내도 되는 문제(정답 없음) */
export interface QPublic {
  no: number; total: number; text: string; img: string;
  mode: 'text' | 'choice' | 'month'; options: QOption[];
}
export interface QSetup {
  text: string; img: string; mode: QPublic['mode']; options: QOption[];
  /** 주관식 정답들 */
  answers: string[];
  /** 객관식 정답 번호(0부터) */
  correct: number;
  /** 개월 수 */
  month: number;
}
export interface SurvivalSetup { questions: QSetup[]; tie: TieRule }
export type SurvivalStep = 'ready' | 'ask' | 'reveal' | 'pickOne' | 'done';
export interface Reveal {
  right: string[];
  /** 이번 문제로 떨어진 사람 */
  out: string[];
  /** 남은 사람 모두 틀림 */
  allOut: boolean;
  label: string;
  correct: number;
  /** 객관식 보기별 고른 사람 수 */
  counts: number[];
}
/** 공개 뒤 사회자가 누를 버튼 */
export type NextMove = 'next' | 'winner' | 'cowinners' | 'pick';
export interface SurvivalHost {
  kind: 'quiz' | 'months'; step: SurvivalStep; q: QPublic | null;
  /** 개월 게임 필름에 놓일 사진(문제 순서) */
  film: string[];
  alive: string[]; answered: string[]; reveal: Reveal | null; next: NextMove | null; winners: string[];
  /** 전체 문제 수 */
  total: number;
}
export interface SurvivalMe {
  kind: 'quiz' | 'months'; step: SurvivalStep; q: QPublic | null;
  alive: boolean; mine: string | null; outcome: 'right' | 'wrong' | null; label: string;
  aliveCount: number; winner: boolean; winnerNames: string[];
}

// ───────── 우쭈쭈 딸랑딸랑 여기보세요 ─────────
export interface RattleSetup { seconds: number }
export type RattleStep = 'ready' | 'play' | 'done';
export interface RattleHost {
  kind: 'rattle'; step: RattleStep; seats: string[]; target: string | null;
  /** 목표까지 얼마나 갈지(0~1). 1보다 작으면 가려다 마는 것 */
  reach: number;
  /** 같은 사람에게 연달아 가도 새 움직임으로 알아보게 */
  move: number;
  winner: string | null;
}
export interface RattleMe { kind: 'rattle'; step: RattleStep; near: boolean; winner: boolean; winnerName: string }

// ───────── 행운의아기 나에게도 행운의번호를 ─────────
export type LottoStep = 'ready' | 'throw' | 'done';
export const LOTTO_LINES = 5;
export interface LottoView { kind: 'lotto'; step: LottoStep; lines: number[][] }
export const RATTLE_ACTS = ['딸랑이', '춤추기', '웃기기', '장난감'] as const;

// ───────── 공통 ─────────
export interface Spectator { kind: GameKind; step: 'watch' }
export type GameHost = PickHost | SurvivalHost | RattleHost | LottoView;
export type GameMe = PickMe | SurvivalMe | RattleMe | LottoView | Spectator;
export type GameSetup = PickSetup | SurvivalSetup | RattleSetup;

export type HostMsg =
  | { t: 'close' | 'reveal' | 'next' | 'revive' | 'restart' | 'go' }
  | { t: 'grab' | 'pick'; id: string };
export type PlayerMsg =
  | { t: 'vote'; id: string }
  | { t: 'answer'; value: string }
  | { t: 'act'; kind: number };
/** [참가자 id, 동작 번호] — 응원·재롱 버튼 */
export type Act = [string, number];

/** 주관식 비교용: 띄어쓰기·문장부호·대소문자 무시 */
export function normalizeAnswer(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/[\s.,!?~'"`·\-_()[\]{}]/g, '');
}
