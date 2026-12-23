import { phoneImg } from '../lib/image';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Act, PickHost as View, PickItem } from '../../../shared/games.ts';
import { babyLaugh, sfx } from '../lib/audio';
import { BabyDoll, Faces, GameTop, josa, Winners, type HostKit } from './common';
import { GAMES } from './prepare';
import { Bunting, Mat, Sprite, useBox, useTween } from './Stage';

const TITLE = GAMES.find((g) => g.kind === 'pick')!.title;

export function ItemArt({ item, phone = false }: { item: PickItem; phone?: boolean }) {
  return item.img ? <img className="item-photo" src={phone ? phoneImg(item.img) : item.img} alt="" /> : <span className="item-icon" aria-hidden="true">{item.icon}</span>;
}

/** 물건을 돌상 위 반원으로 놓는다 */
function spot(i: number, n: number): { x: number; z: number } {
  if (n === 1) return { x: 0, z: 0.3 };
  const a = -1.4 + (2.8 * i) / (n - 1);
  return { x: Math.sin(a) * 0.86, z: 0.2 + (1 - Math.cos(a)) * 0.44 };
}

export function PickHost({ v, k }: { v: View; k: HostKit }) {
  const voters = Object.keys(v.votes);
  const byItem = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [id, item] of Object.entries(v.votes)) m.set(item, [...(m.get(item) ?? []), id]);
    return m;
  }, [v.votes]);

  if (v.step === 'vote') {
    return (
      <main className="game-scene pick-vote">
        <Bunting />
        <GameTop title={TITLE}><p>폰에서 {josa(k.baby, '이가')} 잡을 물건을 하나 골라 주세요</p></GameTop>
        <ul className={`vote-grid n${Math.min(v.items.length, 12)}`}>
          {v.items.map((it) => {
            const who = byItem.get(it.id) ?? [];
            return (
              <li key={it.id}>
                <div className="vote-art"><ItemArt item={it} /></div>
                <b>{it.name}</b>
                {it.meaning && <span>{it.meaning}</span>}
                <strong>{who.length}명</strong>
                <Faces k={k} ids={who} max={8} className="mini" />
              </li>
            );
          })}
        </ul>
        <footer className="game-bar">
          <p>{voters.length} / {k.info.size ? [...k.info.values()].filter((p) => p.online).length : 0}명이 골랐어요</p>
          <button className="btn main" onClick={() => k.send({ t: 'close' })}>투표 마감</button>
        </footer>
      </main>
    );
  }
  return <PickStage v={v} k={k} byItem={byItem} />;
}

function PickStage({ v, k, byItem }: { v: View; k: HostKit; byItem: Map<string, string[]> }) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const n = v.items.length;
  const at = (id: string) => spot(Math.max(0, v.items.findIndex((i) => i.id === id)), n);

  // 아기 경로: 다른 물건에 한 번 들렀다가 고른 물건으로
  const [goal, setGoal] = useState({ x: 0, z: 0.92 });
  const [held, setHeld] = useState(false);
  const [showList, setShowList] = useState(false);
  useEffect(() => {
    if (v.step !== 'grab' || !v.chosen) return;
    setHeld(false);
    setShowList(false);
    const target = at(v.chosen);
    const others = v.items.filter((i) => i.id !== v.chosen);
    const decoy = others.length ? at(others[Math.floor(Math.random() * others.length)]!.id) : target;
    const ts: ReturnType<typeof setTimeout>[] = [];
    setGoal({ x: decoy.x * 0.8, z: decoy.z + 0.16 });
    ts.push(setTimeout(() => setGoal({ x: target.x * 0.96, z: target.z + 0.1 }), 2600));
    ts.push(setTimeout(() => { setHeld(true); sfx('goal'); babyLaugh(k.settings.voiceLaugh); }, 4900));
    ts.push(setTimeout(() => setShowList(true), 7800));
    return () => ts.forEach(clearTimeout);
  }, [v.step, v.chosen]);
  const baby = useTween(goal.x, goal.z, 1900);

  // 응원 하트: 그 사람이 고른 물건에서 피어오른다
  const [hearts, setHearts] = useState<{ key: number; x: number; z: number; dx: number }[]>([]);
  const seq = useRef(0);
  const votes = useRef(v.votes);
  votes.current = v.votes;
  useEffect(() => {
    k.bindActs((acts: Act[]) => {
      const add = acts.slice(0, 12).map(([id]) => {
        const item = votes.current[id];
        const p = item ? at(item) : { x: 0, z: 0.5 };
        return { key: seq.current++, x: p.x, z: p.z, dx: Math.random() * 2 - 1 };
      });
      if (!add.length) return;
      sfx('pop');
      setHearts((h) => [...h.slice(-40), ...add]);
    });
    return () => k.bindActs(() => {});
  }, []);

  const chosen = v.items.find((i) => i.id === v.chosen);
  const right = v.chosen ? byItem.get(v.chosen) ?? [] : [];
  const width = Math.min(box.h * 0.2, (box.w * 1.05) / Math.max(5, n));

  return (
    <main className="game-scene pick-stage">
      <Bunting />
      <div className="stage" ref={ref}>
        <Mat box={box} nx={14} nz={8} x0={-0.95} x1={0.95} z0={0.08} z1={1.02} rim="#fff"
          cell={(i, j) => (j === 0 || j === 7 || i === 0 || i === 13 ? '#e0365c' : (i + j) % 2 ? '#ffe2a8' : '#ffd27a')} />
        {box.w > 0 && v.items.map((it, i) => {
          const p = spot(i, n);
          const taken = held && it.id === v.chosen;
          return (
            <Sprite key={it.id} box={box} x={p.x} z={p.z} width={width} className={`item-sprite ${taken ? 'taken' : ''} ${v.chosen && it.id !== v.chosen && held ? 'dim' : ''}`}>
              {!taken && <div className="tray"><ItemArt item={it} /></div>}
              <span className="tag">{it.name}</span>
            </Sprite>
          );
        })}
        {box.w > 0 && (
          <Sprite box={box} x={baby.x} z={baby.z} width={box.h * 0.2}
            className={`baby-sprite ${baby.moving ? 'crawl' : held ? 'cheer' : 'idle'} ${baby.left ? 'face-left' : ''}`}>
            {held && chosen && <div className="held"><ItemArt item={chosen} /></div>}
            <div className="baby-body"><BabyDoll k={k} pose={held ? 'up' : 'stand'} /></div>
          </Sprite>
        )}
        {box.w > 0 && hearts.map((h) => (
          <Sprite key={h.key} box={box} x={h.x} z={h.z} width={box.h * 0.06} className="heart" style={{ '--dx': h.dx } as React.CSSProperties}
          ><svg viewBox="0 0 40 36" aria-hidden="true"><path d="M20 34 C-6 16 4 -6 20 8 C36 -6 46 16 20 34Z" /></svg></Sprite>
        ))}
      </div>

      {v.step === 'cheer' && (
        <>
          <GameTop title={TITLE}><p className="cheer-line">{josa(k.baby, '이가')} 어떤걸 고를지 응원해 주세요!</p></GameTop>
          <footer className="grab-bar">
            <p>{k.baby}가 실제로 잡은 물건을 눌러 주세요</p>
            <div>
              {v.items.map((it) => (
                <button key={it.id} className="grab-btn" onClick={() => k.send({ t: 'grab', id: it.id })}>
                  <ItemArt item={it} /><b>{it.name}</b><span>{byItem.get(it.id)?.length ?? 0}명</span>
                </button>
              ))}
            </div>
          </footer>
        </>
      )}
      {v.step === 'grab' && held && chosen && !showList && (
        <div className="grab-call"><b>{josa(chosen.name, '을를')} 잡았어요!</b>{chosen.meaning && <span>{chosen.meaning}</span>}</div>
      )}
      {v.step === 'grab' && showList && chosen && (
        <div className="overlay">
          <Winners k={k} ids={right} prize={k.settings.pick.prize}
            title={`${josa(chosen.name, '을를')} 맞힌 ${right.length}명`} empty="아무도 못 맞혔어요! 다음엔 꼭 맞혀요" />
          <div className="regrab">
            <span>다른 물건이었나요?</span>
            {v.items.filter((i) => i.id !== v.chosen).map((it) => (
              <button key={it.id} className="link" onClick={() => k.send({ t: 'grab', id: it.id })}>{it.name}</button>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
