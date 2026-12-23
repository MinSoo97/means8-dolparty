import { useEffect, useRef, useState } from 'react';
import { analyzeFace, NO_ADJUST, renderHead, type FaceAdjust, type FaceWork } from '../lib/face';

/** 사진 고르기 → 얼굴 스티커 만들기 → 손가락으로 위치 맞추기 */
export function FacePicker({ source, res, style = 'sticker', onHead, onWork }: {
  source: Blob; res: 1 | 2; style?: 'sticker' | 'pixel'; onHead: (head: string) => void; onWork?: (work: FaceWork) => void;
}) {
  const [work, setWork] = useState<FaceWork | null>(null);
  const [adj, setAdj] = useState<FaceAdjust>(NO_ADJUST);
  const [head, setHead] = useState('');
  const [error, setError] = useState('');
  const drag = useRef<{ x: number; y: number; from: FaceAdjust } | null>(null);
  const emit = useRef(onHead);
  emit.current = onHead;

  useEffect(() => {
    let live = true;
    setWork(null);
    setHead('');
    setError('');
    setAdj(NO_ADJUST);
    analyzeFace(source)
      .then((w) => { if (live) { setWork(w); onWork?.(w); } })
      .catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [source]);

  // 끄는 동안 매번 다시 그리지 않도록 잠깐 모아서 처리한다
  useEffect(() => {
    if (!work) return;
    const t = setTimeout(() => {
      const h = renderHead(work, adj, res, style);
      setHead(h);
      emit.current(h);
    }, 60);
    return () => clearTimeout(t);
  }, [work, adj, res, style]);

  if (error) return <p className="notice bad" role="alert">{error}</p>;
  if (!head) return <div className="face-wait"><span className="spinner" />캐릭터를 만들고 있어요</div>;

  return (
    <div className="face-picker">
      <div
        className="face-stage"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, from: adj };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const k = 256 / e.currentTarget.clientWidth;
          setAdj({ ...d.from, x: d.from.x + (e.clientX - d.x) * k, y: d.from.y + (e.clientY - d.y) * k });
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        <img src={head} alt="만들어진 얼굴" draggable={false} />
      </div>
      <p className="hint">{work?.found ? '얼굴을 끌어서 위치를 맞출 수 있어요.' : '얼굴을 찾지 못했어요. 끌어서 얼굴을 가운데로 맞춰 주세요.'}</p>
      <label className="slider">얼굴 크기
        <input type="range" min="0.6" max="2.6" step="0.02" value={adj.zoom}
          onChange={(e) => setAdj({ ...adj, zoom: Number(e.target.value) })} />
      </label>
    </div>
  );
}
