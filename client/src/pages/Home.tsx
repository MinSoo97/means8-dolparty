import { useEffect, useState } from 'react';
import { applyTheme, nick, useBlobUrl, useSavedSettings } from '../lib/settings';

const ROOM = 'dol-party-room';

/** 첫 화면: 방 만들기, 이어서 진행하기, 꾸미기, 하객 번호 입장 */
export default function Home() {
  const settings = useSavedSettings();
  const photo = useBlobUrl(settings?.mainPhoto);
  const [saved, setSaved] = useState<string>('');
  const [code, setCode] = useState('');

  useEffect(() => {
    document.title = '돌잔치 놀이터';
    try { setSaved((JSON.parse(localStorage.getItem(ROOM) ?? 'null') as { code?: string } | null)?.code ?? ''); } catch { /* 처음 여는 경우 */ }
  }, []);
  useEffect(() => { applyTheme(settings?.theme); }, [settings?.theme]);

  const create = () => {
    if (saved && !confirm(`진행 중이던 ${saved}번 방 대신 새 방을 만들까요? 하객들은 새 QR코드로 다시 들어와야 해요.`)) return;
    localStorage.removeItem(ROOM);
    location.href = '/host';
  };
  const join = (e: React.FormEvent) => {
    e.preventDefault();
    if (/^\d{4}$/.test(code)) location.href = `/join/${code}`;
  };

  const baby = settings ? nick(settings.babyName) : '';
  const event = settings?.eventName.trim() || (settings?.babyName.trim() ? `${baby}의 첫 번째 생일` : '');

  return (
    <main className="landing">
      <header className="landing-top">
        <h1>돌잔치 놀이터</h1>
        <p>큰 화면에 QR코드 하나, 하객은 폰으로 들어와 함께 노는 돌잔치 게임</p>
      </header>

      <section className="landing-card">
        <div className="landing-baby">
          {photo ? <img src={photo} alt="" /> : <span aria-hidden="true">👶</span>}
        </div>
        <div className="landing-main">
          <h2>{event || '우리 아기 돌잔치'}</h2>
          {!settings?.babyName.trim() && <p className="hint">꾸미기에서 아이 이름과 사진을 먼저 넣어 두면 좋아요.</p>}
          <button className="btn main landing-go" onClick={create}>방 만들기</button>
          {saved && <a className="btn quiet" href="/host">{saved}번 방 이어서 진행하기</a>}
          <a className="btn quiet" href="/setting">잔치 꾸미기</a>
        </div>
      </section>

      <ol className="landing-steps">
        <li><b>꾸미기</b><span>아이 사진, 캐릭터, 게임 준비</span></li>
        <li><b>방 만들기</b><span>큰 화면에 입장 QR코드가 나와요</span></li>
        <li><b>하객 입장</b><span>폰으로 QR을 찍고 셀카 캐릭터로 참여</span></li>
      </ol>

      <form className="landing-join" onSubmit={join}>
        <label htmlFor="join-code">하객이신가요? 큰 화면의 번호 4자리로 들어오세요</label>
        <div className="row">
          <input id="join-code" inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder="1234" value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          <button className="btn main" disabled={code.length !== 4}>입장</button>
        </div>
      </form>
    </main>
  );
}
