import type { HostMsg, Act } from '../../../shared/games.ts';
import type { PlayerInfo } from '../../../shared/types.ts';
import { Doll } from '../components/Doll';
import { defaultHead, hash } from '../lib/look';
import type { PartySettings } from '../lib/settings';
import { Confetti } from './Stage';

/** 사회자 게임 화면이 함께 쓰는 것 */
export interface HostKit {
  info: Map<string, PlayerInfo>;
  /** 부를 때 이름: 서준이 */
  baby: string;
  babyHead: string;
  character: string;
  settings: PartySettings;
  send: (m: HostMsg) => void;
  onAgain: () => void;
  onHome: () => void;
  bindActs: (f: (a: Act[]) => void) => void;
}

export const headOf = (k: HostKit, id: string) => k.info.get(id)?.head || defaultHead(hash(id));
export const nameOf = (k: HostKit, id: string) => k.info.get(id)?.name ?? '';

export function Face({ k, id, className = '' }: { k: HostKit; id: string; className?: string }) {
  return (
    <figure className={`face ${className}`}>
      <img src={headOf(k, id)} alt="" />
      <figcaption>{nameOf(k, id)}</figcaption>
    </figure>
  );
}

export function PlayerDoll({ k, id, pose }: { k: HostKit; id: string; pose?: 'stand' | 'up' }) {
  const p = k.info.get(id);
  return <Doll head={p?.head ?? ''} outfit={p?.outfit ?? hash(id) % 10} seed={hash(id)} pose={pose} />;
}

export function BabyDoll({ k, pose }: { k: HostKit; pose?: 'stand' | 'up' }) {
  return k.character
    ? <img className="baby-art" src={k.character} alt="" />
    : <Doll head={k.babyHead} outfit={k.settings.babyOutfit} baby pose={pose} />;
}

/** 여러 명의 얼굴. 너무 많으면 뒤는 숫자로 */
export function Faces({ k, ids, max = 40, className = '' }: { k: HostKit; ids: string[]; max?: number; className?: string }) {
  return (
    <ul className={`faces ${className}`}>
      {ids.slice(0, max).map((id) => <li key={id}><Face k={k} id={id} /></li>)}
      {ids.length > max && <li className="more">외 {ids.length - max}명</li>}
    </ul>
  );
}

export function Winners({ k, ids, title, prize, empty }: { k: HostKit; ids: string[]; title: string; prize: string; empty?: string }) {
  return (
    <section className="winners">
      <Confetti />
      <h1>{title}</h1>
      {ids.length
        ? <ul className={`winner-list ${ids.length > 6 ? 'many' : ''}`}>
            {ids.slice(0, 48).map((id) => <li key={id}><div className="crown" aria-hidden="true" /><PlayerDoll k={k} id={id} pose="up" /><b>{nameOf(k, id)}</b></li>)}
          </ul>
        : <p className="winners-empty">{empty}</p>}
      {ids.length > 48 && <p>외 {ids.length - 48}명</p>}
      {prize && ids.length > 0 && <p className="prize">선물 {prize}</p>}
      <div className="result-actions">
        <button className="btn quiet" onClick={k.onAgain}>한 번 더</button>
        <button className="btn main" onClick={k.onHome}>처음 화면으로</button>
      </div>
    </section>
  );
}

export function GameTop({ title, children }: { title: [string, string, string]; children?: React.ReactNode }) {
  return (
    <header className="game-top">
      <h1><span>{title[0]}</span> <span>{title[1]}</span> <span>{title[2]}</span></h1>
      {children}
    </header>
  );
}

/** 을/를, 이/가 고르기 */
export function josa(word: string, pair: '을를' | '이가' | '은는'): string {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  const has = c >= 0 && c <= 11171 && c % 28 !== 0;
  return word + pair[has ? 0 : 1];
}
