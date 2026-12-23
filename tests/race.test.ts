import test from 'node:test';
import assert from 'node:assert/strict';
import { Race } from '../shared/race.ts';
import type { Foot } from '../shared/types.ts';

const cfg = { length: 260, curve: 1 };
const DT = 1 / 30;

function run(race: Race, act: (t: number) => void, max = 200): void {
  for (let t = 0; t < max && !race.over; t += DT) { act(t); race.step(DT); }
}
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

test('왼쪽만 누르면 왼쪽으로, 오른쪽만 누르면 오른쪽으로 간다', () => {
  for (const [foot, sign] of [['L', -1], ['R', 1]] as [Foot, number][]) {
    const r = new Race({ length: 260, curve: 0 }, ['a']);
    let n = 0;
    run(r, () => { if (n++ % 6 === 0) r.tap('a', foot); }, 4);
    assert.ok(r.runners[0]!.d * sign > 1);
  }
});

test('번갈아 누르면 같은 쪽만 누를 때보다 훨씬 빠르다', () => {
  const r = new Race({ length: 260, curve: 0 }, ['alt', 'same']);
  let n = 0;
  run(r, () => { if (n++ % 6 === 0) { r.tap('alt', n % 12 < 6 ? 'L' : 'R'); r.tap('same', 'L'); } }, 10);
  assert.ok(r.progress('alt') > r.progress('same') * 1.7);
});

test('가만히 있는 사람이 있어도 끝나고, 순위는 빠짐없이 매겨진다', () => {
  const r = new Race(cfg, ids(20));
  let n = 0;
  run(r, () => { if (n++ % 5 === 0) for (const id of ids(19)) r.botTap(id, 0.2); });
  assert.ok(r.over);
  const rank = r.ranking();
  assert.deepEqual(rank.map((x) => x.rank), ids(20).map((_, i) => i + 1));
  assert.equal(rank.at(-1)!.id, 'p19');
  assert.equal(rank.at(-1)!.time, null);
});

test('자동 클릭으로 1초에 100번 눌러도 제한된 만큼만 빨라진다', () => {
  const fast = new Race({ length: 260, curve: 0 }, ['a']);
  let k = 0;
  run(fast, () => { for (let i = 0; i < 4; i++) fast.tap('a', k++ % 2 ? 'L' : 'R'); });
  assert.ok(fast.time > 20, `${fast.time}`);
});

test('70명 경기: 뒷줄이라고 불리하지 않고, 걸리는 시간이 잔치에 맞는다', () => {
  let sum = 0, time = 0;
  const games = 40;
  for (let g = 0; g < games; g++) {
    const r = new Race(cfg, ids(70));
    let n = 0;
    run(r, () => { if (n++ % 5 === 0) for (const id of ids(70)) r.botTap(id, 0.25); });
    time += r.ranking()[0]!.time!;
    const rk = r.ranking();
    for (let i = 56; i < 70; i++) sum += rk.find((x) => x.id === `p${i}`)!.rank;
  }
  const avg = sum / (games * 14);
  console.log('뒷줄 평균 순위', avg.toFixed(1), '/ 1등 평균 시간', (time / games).toFixed(1));
  assert.ok(avg > 29 && avg < 42, `뒷줄 평균 순위 ${avg}`);
  assert.ok(time / games > 22 && time / games < 60);
});
