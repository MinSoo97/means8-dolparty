import { useEffect, useMemo, useRef, useState } from 'react';
import type { Act, RattleHost as View } from '../../../shared/games.ts';
import { babyLaugh, sfx } from '../lib/audio';
import { BabyDoll, GameTop, josa, nameOf, PlayerDoll, Winners, type HostKit } from './common';
import { GAMES } from './prepare';
import { Bunting, Mat, Sprite, useBox, useTween } from './Stage';

const TITLE = GAMES.find((g) => g.kind === 'rattle')!.title;
export const ACT_ICONS = ['🔔', '💃', '🤪', '🧸'];

/** 놀이매트 네 변을 따라 고르게 앉힌다 */
function seatsAround(n: number): { x: number; z: number }[] {
  const X = 0.9, Z0 = 0.05, Z1 = 0.9;
  const side = (Z1 - Z0) * 1.6;
  const edges = [2 * X, side, 2 * X, side];
  const total = edges.reduce((a, b) => a + b, 0);
  return Array.from({ length: n }, (_, i) => {
    let d = ((i + 0.5) / n) * total;
    if (d < edges[0]!) return { x: -X + d, z: Z0 };
    d -= edges[0]!;
    if (d < edges[1]!) return { x: X + 0.02, z: Z0 + d / 1.6 };
    d -= edges[1]!;
    if (d < edges[2]!) return { x: X - d, z: Z1 };
    d -= edges[2]!;
    return { x: -X - 0.02, z: Z1 - d / 1.6 };
  });
}

export function RattleHost({ v, k }: { v: View; k: HostKit }) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const seats = useMemo(() => seatsAround(v.seats.length), [v.seats.length]);
  const where = (id: string | null) => {
    const i = id ? v.seats.indexOf(id) : -1;
    if (i < 0) return { x: 0, z: 0.52 };
    const s = seats[i]!;
    return { x: s.x * 0.72, z: 0.52 + (s.z - 0.52) * 0.66 };
  };
  // 목표를 향해 reach 만큼만 간다. 1보다 작으면 가려다 마는 것
  const [goal, setGoal] = useState({ x: 0, z: 0.52 });
  useEffect(() => {
    if (!v.target) return;
    const spot = where(v.target);
    setGoal((g) => ({ x: g.x + (spot.x - g.x) * v.reach, z: g.z + (spot.z - g.z) * v.reach }));
  }, [v.move]);
  const baby = useTween(goal.x, goal.z, v.reach < 0.6 ? 900 : 1500);

  // 재롱 효과
  const [fx, setFx] = useState<Map<string, { kind: number; key: number }>>(new Map());
  const seq = useRef(0);
  useEffect(() => {
    k.bindActs((acts: Act[]) => {
      setFx((old) => {
        const m = new Map(old);
        for (const [id, kind] of acts) m.set(id, { kind, key: seq.current++ });
        return m;
      });
    });
    const t = setInterval(() => setFx((old) => {
      if (!old.size) return old;
      const m = new Map(old);
      for (const [id, f] of m) if (seq.current - f.key > 160) m.delete(id);
      return m;
    }), 1000);
    return () => { k.bindActs(() => {}); clearInterval(t); };
  }, []);

  const [showWinner, setShowWinner] = useState(false);
  useEffect(() => {
    if (v.step !== 'done') return setShowWinner(false);
    const a = setTimeout(() => { sfx('goal'); babyLaugh(k.settings.voiceLaugh); }, 1600);
    const b = setTimeout(() => setShowWinner(true), 4200);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [v.step]);
  useEffect(() => { if (v.step === 'play' && v.target) sfx('pop'); }, [v.target]);

  const size = Math.min(box.h * 0.14, Math.max(box.h * 0.065, box.h * 0.14 * Math.sqrt(12 / Math.max(12, v.seats.length))));
  const arrived = !baby.moving && v.target && v.reach > 0.9;

  return (
    <main className="game-scene rattle">
      <Bunting />
      <div className="stage" ref={ref}>
        <Mat box={box} nx={10} nz={6} x0={-0.8} x1={0.8} z0={0.16} z1={0.88} rim="#fff"
          cell={(i, j) => ['#ffd0dc', '#d3ecf8', '#fff1b8', '#d4f0df'][(i + j * 2) % 4]!} />
        {box.w > 0 && v.seats.map((id, i) => {
          const s = seats[i]!;
          const f = fx.get(id);
          const won = v.step === 'done' && v.winner === id;
          return (
            <Sprite key={id} box={box} x={s.x} z={s.z} width={size * (won && arrived ? 1.5 : 1)}
              className={`seat ${f ? `act-${f.kind}` : ''} ${v.target === id ? 'eyed' : ''} ${won ? 'won' : ''}`}>
              {f && <span className="bubble" key={f.key}>{ACT_ICONS[f.kind]}</span>}
              <div className="seat-body"><PlayerDoll k={k} id={id} pose={won && arrived ? 'up' : 'stand'} /></div>
              <span className="tag">{nameOf(k, id)}</span>
            </Sprite>
          );
        })}
        {box.w > 0 && (
          <Sprite box={box} x={baby.x} z={baby.z} width={box.h * 0.21}
            className={`baby-sprite ${baby.moving ? 'crawl' : v.step === 'done' ? 'cheer' : 'idle'} ${baby.left ? 'face-left' : ''}`}>
            {arrived && v.step === 'play' && <span className="look" aria-hidden="true">👀</span>}
            <div className="baby-body"><BabyDoll k={k} pose={v.step === 'done' && !baby.moving ? 'up' : 'stand'} /></div>
          </Sprite>
        )}
      </div>

      {v.step === 'ready' && (
        <section className="intro">
          <h1>{TITLE.join(' ')}</h1>
          <p>폰의 버튼으로 재롱을 부려 {k.baby}의 눈길을 끄세요. 언제 고를지는 {k.baby}만 알아요!</p>
          <button className="btn main" onClick={() => k.send({ t: 'go' })}>시작</button>
        </section>
      )}

      {v.step === 'done' && v.winner && !showWinner && <div className="grab-call"><b>{k.baby}의 선택은...</b></div>}
      {showWinner && v.winner && (
        <div className="overlay light">
          <Winners k={k} ids={[v.winner]} prize={k.settings.rattle.prize} title={`${josa(k.baby, '이가')} ${nameOf(k, v.winner)}님을 골랐어요!`} />
        </div>
      )}
    </main>
  );
}
