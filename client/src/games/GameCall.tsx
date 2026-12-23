/**
 * 게임을 고르면 나오는 소개: 이름을 하나씩 외치고 → 설명! → 설명 세 줄 → 게임 시이~작!
 * 누르거나 스페이스·엔터로 건너뛸 수 있다.
 */
import { useEffect, useRef, useState } from 'react';
import { sfx as playSfx, shout as say, stopShout } from '../lib/audio';
import { GAMES, gameRules, type MenuKind } from './prepare';

const BANG = [2, 4, 8];
const WORD_AT = [300, 1350, 2500];
const EXPLAIN_AT = 4200;
const RULE_AT = 5000;
const RULE_GAP = 1500;

/** quiet: 참가자 폰에서는 소리를 내지 않는다(수십 대가 동시에 외치지 않게) */
export function GameCall({ kind, baby, onDone, quiet = false }: { kind: MenuKind; baby: string; onDone: () => void; quiet?: boolean }) {
  const title = GAMES.find((g) => g.kind === kind)!.title;
  const rules = gameRules(kind, baby);
  const startAt = RULE_AT + rules.length * RULE_GAP + 300;
  const endAt = startAt + 1700;
  const [t, setT] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const at = (ms: number, f: () => void) => setTimeout(f, ms);
    const sfx = quiet ? () => {} : playSfx;
    const shout = quiet ? () => {} : say;
    const timers = [
      ...WORD_AT.map((ms, i) => at(ms, () => { setT(ms); sfx('start'); shout(title[i]!); })),
      at(EXPLAIN_AT, () => { setT(EXPLAIN_AT); sfx('ding'); shout('설명!'); }),
      ...rules.map((_, i) => at(RULE_AT + i * RULE_GAP, () => { setT(RULE_AT + i * RULE_GAP); sfx('pop'); })),
      at(startAt, () => { setT(startAt); sfx('goal'); shout('게임 시이작!'); }),
      at(endAt, () => done.current()),
    ];
    const skip = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== 'Enter' && e.key !== 'Escape') return;
      // 아래 게임 화면의 단축키(달리기 시작 등)가 같이 눌리지 않게 막는다
      e.preventDefault();
      e.stopImmediatePropagation();
      done.current();
    };
    addEventListener('keydown', skip, true);
    return () => { timers.forEach(clearTimeout); removeEventListener('keydown', skip, true); stopShout(); };
  }, []);

  const shown = WORD_AT.filter((ms) => t >= ms).length;
  const explaining = t >= EXPLAIN_AT;
  const starting = t >= startAt;

  return (
    <div className={`call ${explaining ? 'explaining' : ''} ${starting ? 'starting' : ''}`} role="dialog" aria-label={`${title.join(' ')} 소개`} data-remote-label="소개 건너뛰기"
      onClick={() => done.current()}>
      <div className="call-rays" aria-hidden="true" />
      <h1 className="call-title">
        {title.map((w, i) => i < shown && (
          <span key={i} className={`call-word w${i}`}>{w}<em>{'!'.repeat(BANG[i]!)}</em></span>
        ))}
      </h1>
      {explaining && !starting && (
        <div className="call-explain">
          <p className="call-stamp">설명!</p>
          <ol>
            {rules.map((r, i) => t >= RULE_AT + i * RULE_GAP && <li key={i}>{r}</li>)}
          </ol>
        </div>
      )}
      {starting && <p className="call-go">게임 시이~작!</p>}
      <span className="call-skip">눌러서 건너뛰기</span>
    </div>
  );
}
