/** 축하 메시지, 단체 사진, 리모컨에 쓰는 형식 */
export const MSG_MAX = 100;
export const MSG_PER_PERSON = 3;

export interface Message { id: string; by: string; name: string; text: string; at: number; hidden: boolean }
export interface MyMessage { id: string; text: string; hidden: boolean }

/** 사회자 화면이 지금 띄운 특별 화면 */
export type Screen = '' | 'wall' | 'photo';

/** 리모컨에 보여 줄 버튼. 사회자 화면의 버튼을 그대로 옮긴다 */
export interface RemoteButton { id: number; label: string; main: boolean; group: string }
export interface RemoteView { title: string; buttons: RemoteButton[] }

export const REMOTE_KEY_RE = /^[A-Za-z0-9]{20,40}$/;
