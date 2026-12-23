/**
 * 관리자 페이지용 기록. 메모리에 최근 것만 두고, 같은 내용을 콘솔에도 한 줄 JSON으로 남긴다
 * (Render 대시보드의 Logs에서도 볼 수 있게). 전화번호·사진·메시지 내용은 남기지 않는다.
 */
export type LogLevel = 'info' | 'warn' | 'error';
export interface LogRow { id: number; t: number; level: LogLevel; kind: string; room: string; msg: string }

const MAX = 3000;
const rows: LogRow[] = [];
let seq = 0;
const quiet = process.argv.some((a) => a.includes('--test'));

export function log(kind: string, msg: string, room = '', level: LogLevel = 'info'): void {
  const row: LogRow = { id: ++seq, t: Date.now(), level, kind, room, msg: msg.slice(0, 300) };
  rows.push(row);
  if (rows.length > MAX) rows.splice(0, rows.length - MAX);
  if (!quiet) console.log(JSON.stringify({ log: kind, level, room: room || undefined, msg: row.msg }));
}

export function logsAfter(after: number, limit = 400): LogRow[] {
  const i = rows.findIndex((r) => r.id > after);
  return i < 0 ? [] : rows.slice(Math.max(i, rows.length - limit));
}
