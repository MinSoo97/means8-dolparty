import { useCallback, useEffect, useRef, useState } from 'react';
import type { CartoonState } from '../../../shared/types.ts';
import { fitAiHead, portraitForAi, type FaceWork } from './face';

export interface Cartoon {
  /** 완성된 AI 얼굴. 없으면 빈 문자열 */
  head: string;
  /** 그리는 동안 보여 줄 말. 쉬고 있으면 빈 문자열 */
  busy: string;
  error: string;
  draw: (work: FaceWork) => Promise<void>;
  clear: () => void;
}

/** 한 사람이 그린 횟수를 세기 위한 이 폰의 임의 번호 */
function personId(): string {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const old = localStorage.getItem('dol-party-phone');
    if (old) return old;
    const id = make();
    localStorage.setItem('dol-party-phone', id);
    return id;
  } catch { return make(); }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useCartoon(code: string, onDone: (head: string) => void): Cartoon {
  const [head, setHead] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  /** 새 사진을 찍으면 이전 그림 결과는 버린다 */
  const turn = useRef(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => () => { turn.current++; }, []);

  const clear = useCallback(() => {
    turn.current++;
    setHead('');
    setBusy('');
    setError('');
  }, []);

  const draw = useCallback(async (work: FaceWork) => {
    const my = ++turn.current;
    const live = () => my === turn.current;
    setError('');
    setBusy('사진을 보내고 있어요.');
    try {
      const res = await fetch('/api/cartoon', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, person: personId(), photo: portraitForAi(work) }),
      });
      const ticket = await res.json() as { id?: string; error?: string };
      if (!ticket.id) throw new Error(ticket.error ?? '사진을 보내지 못했어요. 다시 해 주세요.');

      for (let missed = 0; live();) {
        await wait(2500);
        let s: CartoonState;
        try {
          const r = await fetch(`/api/cartoon/${ticket.id}`);
          if (r.status === 404) throw new Gone();
          s = await r.json() as CartoonState;
          missed = 0;
        } catch (e) {
          if (e instanceof Gone) throw new Error('그림을 찾을 수 없어요. 다시 그려 주세요.');
          // 화면이 꺼졌다 켜지면 잠깐 끊길 수 있다
          if (++missed > 20) throw new Error('연결이 끊겼어요. 다시 그려 주세요.');
          continue;
        }
        if (!live()) return;
        if (s.state === 'failed') throw new Error(s.error);
        if (s.state === 'done') {
          const made = await fitAiHead(`/api/cartoon/${ticket.id}/image`);
          if (!live()) return;
          setHead(made);
          setBusy('');
          done.current(made);
          return;
        }
        setBusy(s.state === 'waiting' && s.ahead > 0 ? `앞에 ${s.ahead}명이 그리고 있어요.` : 'AI가 얼굴을 그리고 있어요.');
      }
    } catch (e) {
      if (!live()) return;
      setBusy('');
      setError(e instanceof TypeError ? '연결이 끊겼어요. 다시 그려 주세요.' : (e as Error).message);
    }
  }, [code]);

  return { head, busy, error, draw, clear };
}

class Gone extends Error {}
