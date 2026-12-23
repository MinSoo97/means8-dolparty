import { useEffect, useMemo, useRef, useState } from 'react';

interface RoomRow {
  code: string; eventName: string; createdAt: number; touched: number; host: boolean; remote: boolean;
  phase: string; game: string; screen: string; online: number; total: number; bots: number; withHead: number;
  messages: number; hidden: number; photo: boolean; assets: number;
}
interface Overview {
  now: number; startedAt: number; node: string; memoryMb: number; rooms: RoomRow[];
  ai: { ready: boolean; model: string; today: number; dailyLimit: number; waiting: number; drawing: number; failed: number; perMinute: number };
}
interface LogRow { id: number; t: number; level: 'info' | 'warn' | 'error'; kind: string; room: string; msg: string }

const GAME: Record<string, string> = { race: '달리기', pick: '돌잡이', quiz: '퀴즈', months: '개월 맞히기', rattle: '딸랑이', lotto: '행운의 번호' };
const KIND: Record<string, string> = {
  room: '방', join: '입장', leave: '나감', kick: '내보냄', game: '게임', message: '메시지', screen: '화면', photo: '사진',
  remote: '리모컨', ai: 'AI', admin: '관리자', server: '서버', error: '오류',
};

const api = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', 'x-admin': '1', ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({})) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(body.error ?? '요청이 실패했어요.'), { status: res.status });
  return body;
};
const clock = (t: number) => { const d = new Date(t); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); };
const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 60 ? `${s}초 전` : s < 3600 ? `${Math.floor(s / 60)}분 전` : `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분 전`;
};

export default function Admin() {
  const [status, setStatus] = useState<{ enabled: boolean; authed: boolean } | null>(null);
  useEffect(() => { document.title = '관리자 · 돌잔치 놀이터'; void api<{ enabled: boolean; authed: boolean }>('/api/admin/status').then(setStatus).catch(() => setStatus({ enabled: false, authed: false })); }, []);
  if (!status) return <div className="loading">불러오는 중</div>;
  if (!status.enabled) {
    return (
      <main className="admin admin-center">
        <h1>관리자 페이지가 꺼져 있어요</h1>
        <p>서버 환경변수 <code>ADMIN_PASSWORD</code>에 관리자 비밀번호를 넣고 서버를 다시 시작하면 켜져요.</p>
        <p>Render에서는 서비스의 Environment 메뉴에서 추가할 수 있어요.</p>
      </main>
    );
  }
  return status.authed
    ? <Dashboard onLogout={() => setStatus({ ...status, authed: false })} />
    : <Login onDone={() => setStatus({ ...status, authed: true })} />;
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try { await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: pw }) }); onDone(); }
    catch (x) { setErr((x as Error).message); setPw(''); }
    finally { setBusy(false); }
  };
  return (
    <main className="admin admin-center">
      <form className="admin-login" onSubmit={(e) => void submit(e)}>
        <h1>관리자 로그인</h1>
        <label htmlFor="admin-pw">관리자 비밀번호</label>
        <input id="admin-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        <button className="btn main" disabled={!pw || busy}>{busy ? '확인하는 중' : '로그인'}</button>
        {err && <p className="notice bad" role="alert">{err}</p>}
      </form>
    </main>
  );
}

function Dashboard({ onLogout }: { onLogout: () => void }) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [err, setErr] = useState('');
  const [room, setRoom] = useState('');
  const [level, setLevel] = useState('');
  const [q, setQ] = useState('');
  const lastId = useRef(0);

  useEffect(() => {
    let live = true;
    const fail = (e: Error & { status?: number }) => { if (e.status === 401) onLogout(); else setErr(e.message); };
    const tick = async () => {
      try {
        const [o, l] = await Promise.all([api<Overview>('/api/admin/overview'), api<LogRow[]>(`/api/admin/logs?after=${lastId.current}`)]);
        if (!live) return;
        setErr('');
        setOv(o);
        if (l.length) {
          lastId.current = l[l.length - 1]!.id;
          setLogs((old) => old.concat(l).slice(-3000));
        }
      } catch (e) { if (live) fail(e as Error); }
    };
    void tick();
    const t = setInterval(() => void tick(), 4000);
    return () => { live = false; clearInterval(t); };
  }, [onLogout]);

  const shown = useMemo(() => {
    const k = q.trim();
    return logs.filter((l) => (!room || l.room === room) && (!level || l.level === level) && (!k || l.msg.includes(k) || l.kind.includes(k))).reverse();
  }, [logs, room, level, q]);

  const close = async (code: string) => {
    if (!confirm(`${code}번 방을 닫을까요? 하객 폰과 사회자 화면의 연결이 끊어지고 메시지도 지워져요.`)) return;
    try { await api(`/api/admin/rooms/${code}/close`, { method: 'POST' }); } catch (e) { setErr((e as Error).message); }
  };
  const logout = async () => { await api('/api/admin/logout', { method: 'POST' }).catch(() => {}); onLogout(); };
  const download = () => {
    const text = logs.map((l) => `${new Date(l.t).toISOString()}\t${l.level}\t${l.kind}\t${l.room}\t${l.msg}`).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = `돌잔치_기록_${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const now = ov?.now ?? Date.now();
  const guests = ov?.rooms.reduce((n, r) => n + r.online, 0) ?? 0;
  const codes = [...new Set([...(ov?.rooms.map((r) => r.code) ?? []), ...logs.map((l) => l.room).filter(Boolean)])].sort();

  return (
    <main className="admin">
      <header className="admin-top">
        <h1>돌잔치 놀이터 관리자</h1>
        <button className="btn quiet" onClick={() => void logout()}>로그아웃</button>
      </header>
      {err && <p className="notice bad" role="alert">{err}</p>}
      {ov && (
        <section className="admin-stats">
          <div><span>열린 방</span><b>{ov.rooms.length}</b><small>사회자 연결 {ov.rooms.filter((r) => r.host).length}</small></div>
          <div><span>접속 중인 하객</span><b>{guests}</b><small>연습용 제외</small></div>
          <div><span>오늘 AI 그림</span><b>{ov.ai.ready ? `${ov.ai.today} / ${ov.ai.dailyLimit}` : '꺼짐'}</b><small>{ov.ai.ready ? `대기 ${ov.ai.waiting} · 그리는 중 ${ov.ai.drawing}` : 'OPENAI_API_KEY 없음'}</small></div>
          <div><span>서버</span><b>{ago(ov.startedAt, now).replace(' 전', '')}</b><small>메모리 {ov.memoryMb}MB · Node {ov.node}</small></div>
        </section>
      )}

      <section className="admin-card">
        <h2>방</h2>
        {!ov?.rooms.length
          ? <p className="admin-none">지금 열린 방이 없어요.</p>
          : <div className="admin-scroll"><table>
              <thead><tr><th>번호</th><th>행사</th><th>사회자</th><th>지금</th><th>하객</th><th>메시지</th><th>사진</th><th>마지막 활동</th><th /></tr></thead>
              <tbody>
                {ov.rooms.map((r) => (
                  <tr key={r.code}>
                    <td><b>{r.code}</b></td>
                    <td>{r.eventName || '이름 없음'}<small>{clock(r.createdAt)} 열림</small></td>
                    <td><span className={`admin-dot ${r.host ? 'on' : ''}`}>{r.host ? '연결' : '끊김'}</span>{r.remote && <small>리모컨 있음</small>}</td>
                    <td>{r.screen === 'wall' ? '축하 메시지' : r.screen === 'photo' ? '단체 사진' : GAME[r.game] ?? '대기 화면'}</td>
                    <td>{r.online} / {r.total}<small>캐릭터 {r.withHead}{r.bots ? ` · 연습용 ${r.bots}` : ''}</small></td>
                    <td>{r.messages}{r.hidden > 0 && <small>숨김 {r.hidden}</small>}</td>
                    <td>{r.photo ? '찍음' : '-'}</td>
                    <td>{ago(r.touched, now)}</td>
                    <td><button className="link danger" onClick={() => void close(r.code)}>방 닫기</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>}
      </section>

      <section className="admin-card">
        <div className="admin-logbar">
          <h2>기록</h2>
          <select aria-label="방" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">모든 방</option>
            {codes.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select aria-label="종류" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">모든 기록</option><option value="warn">주의</option><option value="error">오류</option>
          </select>
          <input type="search" placeholder="찾기" aria-label="기록 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn quiet" onClick={download} disabled={!logs.length}>기록 내려받기</button>
        </div>
        <p className="admin-note">서버가 다시 시작되면 이 기록은 비워져요. 같은 내용이 Render의 Logs 메뉴에도 남아요.</p>
        <ol className="admin-logs">
          {shown.slice(0, 600).map((l) => (
            <li key={l.id} className={l.level}>
              <time>{clock(l.t)}</time><span className="kind">{KIND[l.kind] ?? l.kind}</span>
              <span className="room">{l.room}</span><span className="msg">{l.msg}</span>
            </li>
          ))}
          {!shown.length && <li className="admin-none">기록이 없어요.</li>}
        </ol>
      </section>
    </main>
  );
}
