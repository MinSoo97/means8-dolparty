import test from 'node:test';
import assert from 'node:assert/strict';
import { PickGame, RattleGame, SurvivalGame, parseSurvival, type GameCtx } from '../server/games.ts';
import type { PickHost, QSetup, RattleHost, SurvivalHost, SurvivalMe } from '../shared/games.ts';

function fake(ids: string[]) {
  const host: unknown[] = [];
  const me = new Map<string, unknown>();
  const ctx: GameCtx = {
    online: () => ids, isBot: () => false, name: (id) => id.toUpperCase(),
    toHost: (e, d) => { if (e === 'game:host') host.push(d); },
    toPlayer: (id, e, d) => { if (e === 'game:me') me.set(id, d); },
  };
  return { ctx, last: <T>() => host.at(-1) as T, me: <T>(id: string) => me.get(id) as T };
}
const choice = (correct: number): QSetup => ({ text: 'q', img: '', mode: 'choice', options: [0, 1, 2, 3].map((i) => ({ text: `${i}`, img: '', sound: false })), answers: [], correct, month: 0 });

test('틀리면 탈락, 한 명 남으면 바로 우승', () => {
  const f = fake(['a', 'b', 'c']);
  const g = new SurvivalGame(f.ctx, 'quiz', [choice(1), choice(2), choice(3)], 'all');
  g.host({ t: 'next' });
  g.player('a', { t: 'answer', value: '1' });
  g.player('b', { t: 'answer', value: '1' });
  g.player('c', { t: 'answer', value: '0' });
  g.host({ t: 'reveal' });
  let h = f.last<SurvivalHost>();
  assert.deepEqual(h.reveal!.right, ['a', 'b']);
  assert.deepEqual(h.reveal!.out, ['c']);
  assert.equal(h.next, 'next');
  assert.equal(f.me<SurvivalMe>('c').outcome, 'wrong');
  // 탈락한 사람은 더 답할 수 없다
  g.host({ t: 'next' });
  g.player('c', { t: 'answer', value: '2' });
  g.player('a', { t: 'answer', value: '2' });
  g.host({ t: 'reveal' });
  h = f.last<SurvivalHost>();
  assert.equal(h.next, 'winner');
  g.host({ t: 'next' });
  h = f.last<SurvivalHost>();
  assert.equal(h.step, 'done');
  assert.deepEqual(h.winners, ['a']);
  assert.deepEqual(f.me<SurvivalMe>('b').winnerNames, ['A']);
});

test('모두 틀리면 직전 생존자로 다시 하거나 처음부터 새로', () => {
  const f = fake(['a', 'b', 'c']);
  const g = new SurvivalGame(f.ctx, 'quiz', [choice(0), choice(0), choice(0)], 'host');
  g.host({ t: 'next' });
  g.player('a', { t: 'answer', value: '0' });
  g.player('b', { t: 'answer', value: '0' });
  g.host({ t: 'reveal' }); // a, b 생존
  g.host({ t: 'next' });
  g.host({ t: 'reveal' }); // 아무도 안 맞힘
  let h = f.last<SurvivalHost>();
  assert.ok(h.reveal!.allOut);
  assert.equal(h.next, null);
  g.host({ t: 'revive' });
  h = f.last<SurvivalHost>();
  assert.equal(h.q!.no, 3);
  assert.deepEqual(h.alive, ['a', 'b']);
  g.host({ t: 'reveal' }); // 또 아무도
  g.host({ t: 'restart' });
  h = f.last<SurvivalHost>();
  assert.equal(h.q!.no, 1);
  assert.deepEqual(h.alive, ['a', 'b', 'c']);
});

test('마지막 문제까지 여러 명: 공동 우승 또는 사회자가 고르기', () => {
  for (const tie of ['all', 'host'] as const) {
    const f = fake(['a', 'b']);
    const g = new SurvivalGame(f.ctx, 'quiz', [{ text: '태명?', img: '', mode: 'text', options: [], answers: ['꼬물이', '꼬물'], correct: -1, month: 0 }], tie);
    g.host({ t: 'next' });
    g.player('a', { t: 'answer', value: ' 꼬 물이! ' });
    g.player('b', { t: 'answer', value: '꼬물' });
    g.host({ t: 'reveal' });
    assert.equal(f.last<SurvivalHost>().next, tie === 'all' ? 'cowinners' : 'pick');
    g.host({ t: 'next' });
    if (tie === 'host') {
      assert.equal(f.last<SurvivalHost>().step, 'pickOne');
      g.host({ t: 'pick', id: 'b' });
    }
    assert.deepEqual(f.last<SurvivalHost>().winners, tie === 'all' ? ['a', 'b'] : ['b']);
  }
});

test('개월 게임: 숫자로 판정하고 사진 순서를 섞는다', () => {
  const asset = (u: unknown) => String(u);
  const raw = { questions: Array.from({ length: 12 }, (_, i) => ({ img: `p${i}`, month: i + 1 })).concat([{ img: 'x', month: 13 }]) };
  const s = parseSurvival(raw, 'months', asset);
  assert.ok(typeof s !== 'string');
  assert.equal(s.qs.length, 12);
  const f = fake(['a', 'b']);
  const g = new SurvivalGame(f.ctx, 'months', s.qs, 'all');
  g.host({ t: 'next' });
  const want = s.qs[0]!.month;
  g.player('a', { t: 'answer', value: String(want) });
  g.player('b', { t: 'answer', value: '13' });
  g.host({ t: 'reveal' });
  assert.deepEqual(f.last<SurvivalHost>().reveal!.right, ['a']);
  g.dispose();
});

test('돌잡이: 마감 뒤에는 바꿀 수 없고, 고른 물건을 다시 바꿀 수 있다', () => {
  const f = fake(['a', 'b']);
  const items = ['실', '연필'].map((name, i) => ({ id: `i${i}`, name, meaning: '', icon: '', img: '' }));
  const g = new PickGame(f.ctx, items);
  g.player('a', { t: 'vote', id: 'i0' });
  g.player('b', { t: 'vote', id: 'nope' });
  g.host({ t: 'close' });
  g.player('b', { t: 'vote', id: 'i1' });
  assert.deepEqual(f.last<PickHost>().votes, { a: 'i0' });
  g.host({ t: 'grab', id: 'i1' });
  g.host({ t: 'grab', id: 'i0' });
  assert.equal(f.last<PickHost>().chosen, 'i0');
  g.dispose();
});

test('딸랑딸랑: 시간이 지나면 앉은 사람 중 한 명을 고른다', async () => {
  const f = fake(['a', 'b', 'c']);
  const g = new RattleGame(f.ctx, 1.5);
  g.host({ t: 'go' });
  assert.equal(f.last<RattleHost>().step, 'play');
  for (let i = 0; i < 30; i++) g.player('a', { t: 'act', kind: 1 });
  await new Promise((r) => setTimeout(r, 2600));
  const h = f.last<RattleHost>();
  assert.equal(h.step, 'done');
  assert.ok(['a', 'b', 'c'].includes(h.winner!));
  g.dispose();
});

test('제출한 답과 투표는 바꿀 수 없다', () => {
  const f = fake(['a']);
  const g = new SurvivalGame(f.ctx, 'quiz', [choice(1), choice(2)], 'all');
  g.host({ t: 'next' });
  g.player('a', { t: 'answer', value: '0' });
  g.player('a', { t: 'answer', value: '1' });
  assert.equal(f.me<SurvivalMe>('a').mine, '0');
  const p = new PickGame(f.ctx, [{ id: 'x', name: 'X', img: '', meaning: '' }, { id: 'y', name: 'Y', img: '', meaning: '' }] as never);
  p.player('a', { t: 'vote', id: 'x' });
  p.player('a', { t: 'vote', id: 'y' });
  assert.equal(f.last<PickHost>().votes.a, 'x');
});
