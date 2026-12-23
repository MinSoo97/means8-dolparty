import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/room.ts';
import type { Message } from '../shared/extras.ts';

function fakeIo() {
  const sent: [string, string, unknown][] = [];
  const io = { to: (ch: string) => ({ emit: (e: string, d: unknown) => { sent.push([ch, e, d]); return true; } }) };
  return { io: io as never, sent };
}

test('축하 메시지는 한 사람 3개까지, 숨기기와 되살리기', () => {
  const { io, sent } = fakeIo();
  const room = new Room(io, '1234', 't'.repeat(36));
  room.attachHost('host');
  const r = room.join({ code: '1234', name: '고모', tail: '1234', head: '', outfit: 0 } as never, 'sock');
  assert.ok(r.ok);
  const id = (r as { id: string }).id;
  assert.equal(room.addMessage(id, '  '), '메시지를 적어 주세요.');
  for (const t of ['하나', '둘', '셋']) assert.equal(room.addMessage(id, t), null);
  assert.match(room.addMessage(id, '넷') ?? '', /3개까지/);
  const last = () => sent.filter(([ch, e]) => ch === 'host' && e === 'messages').at(-1)![2] as Message[];
  assert.equal(last().length, 3);
  room.hideMessage(last()[1]!.id, true);
  assert.equal(last()[1]!.hidden, true);
  // 이미 메시지가 있으면 되살리기는 무시
  room.restoreMessages([{ text: '옛 메시지' }]);
  assert.equal(last().length, 3);
  const saved = last();
  const fresh = new Room(io, '5678', 't'.repeat(36));
  fresh.attachHost('host');
  fresh.restoreMessages(saved);
  assert.equal(last().length, 3);
  assert.equal(last()[1]!.hidden, true);
  room.dispose();
  fresh.dispose();
});
