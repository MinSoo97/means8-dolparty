/** 서버 · 사회자 화면 · 참가자 폰이 함께 쓰는 타입 */

export type Foot = 'L' | 'R';
/** game = 달리기 외의 미니게임 진행 중 */
export type Phase = 'lobby' | 'intro' | 'countdown' | 'racing' | 'result' | 'game';

export interface RaceConfig {
  /** 트랙 길이(m). 화면에는 짧게/보통/길게로 표시 */
  length: number;
  /** 커브 세기 0(직선) ~ 1.5 */
  curve: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  /** 전화번호 뒤 4자리. 사회자에게만 전달 */
  tail: string;
  /** 얼굴 그림 주소. 빈 문자열이면 기본 얼굴 */
  head: string;
  /** 한복 색 번호 */
  outfit: number;
  online: boolean;
  bot: boolean;
}

/** 참가자 폰에 보여 줄 잔치 정보 */
export interface PartyProfile {
  eventName: string;
  babyName: string;
  photo: string;
  /** 하객이 AI 그림을 쓸 수 있는지(부모 설정 + 서버 키) */
  ai: boolean;
  /** 화면 디자인 */
  theme: Theme;
  /** 하객 얼굴 모양: 사진 스티커 또는 2D 픽셀 캐릭터 */
  face: FaceStyle;
}

export type Theme = 'jelly' | 'crayon' | 'block';
export const THEMES: Theme[] = ['jelly', 'crayon', 'block'];

/** [트랙거리, 좌우위치, 방향, 속도, 완주순위(0=달리는중), 벽충돌(0|1)] */
export type RunnerSnap = [number, number, number, number, number, number];

export interface RaceSnap {
  t: number;
  runners: RunnerSnap[];
  /** 마무리 카운트다운(초). 아직이면 -1 */
  closing: number;
}

export interface RaceStart {
  config: RaceConfig;
  /** RaceSnap.runners 순서와 같은 참가자 id */
  ids: string[];
}

export interface RankRow {
  id: string;
  rank: number;
  /** 완주 기록(초). 완주하지 못했으면 null */
  time: number | null;
}

export interface MyRace {
  rank: number;
  total: number;
  /** 0~1 */
  progress: number;
  finished: boolean;
  bump: boolean;
}

export interface JoinPayload {
  code: string;
  name: string;
  tail: string;
  head: string;
  outfit: number;
}

/** AI 그림 진행 상태. ahead = 앞에 기다리는 사람 수 */
export interface CartoonState {
  state: 'waiting' | 'drawing' | 'done' | 'failed';
  ahead: number;
  error: string;
}

export type JoinResult =
  | { ok: true; id: string; phase: Phase }
  | { ok: false; error: string };

export const OUTFIT_COUNT = 10;
export const MAX_PLAYERS = 100;

export type FaceStyle = 'sticker' | 'pixel';
export const FACE_STYLES: readonly FaceStyle[] = ['sticker', 'pixel'];
