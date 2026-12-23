/**
 * 2.5D 무대: 바닥은 원근으로 눕히고, 사람과 물건은 종이 인형처럼 세운다.
 * 바닥 좌표 x(-1 왼쪽 ~ 1 오른쪽), z(0 안쪽 ~ 1 앞쪽)를 화면 위치와 크기로 바꾼다.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';

export interface Box { w: number; h: number }

export function useBox(ref: RefObject<HTMLElement | null>): Box {
  const [box, setBox] = useState<Box>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

export function project(x: number, z: number, b: Box): { left: number; top: number; s: number } {
  const s = 0.5 + 0.62 * z;
  return { left: b.w / 2 + x * b.w * 0.46 * s, top: b.h * (0.34 + 0.56 * z), s };
}

/** 바닥 무늬. cell(i, j)가 칸 색을 돌려준다 */
export function Mat({ box, nx, nz, cell, x0 = -1, x1 = 1, z0 = 0, z1 = 1, rim }: {
  box: Box; nx: number; nz: number; cell: (i: number, j: number) => string;
  x0?: number; x1?: number; z0?: number; z1?: number; rim?: string;
}) {
  if (!box.w) return null;
  const pt = (x: number, z: number) => { const p = project(x, z, box); return `${p.left.toFixed(1)},${p.top.toFixed(1)}`; };
  const cells: ReactNode[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const xa = x0 + ((x1 - x0) * i) / nx, xb = x0 + ((x1 - x0) * (i + 1)) / nx;
    const za = z0 + ((z1 - z0) * j) / nz, zb = z0 + ((z1 - z0) * (j + 1)) / nz;
    cells.push(<polygon key={`${i}-${j}`} points={`${pt(xa, za)} ${pt(xb, za)} ${pt(xb, zb)} ${pt(xa, zb)}`} fill={cell(i, j)} />);
  }
  return (
    <svg className="mat" width={box.w} height={box.h} aria-hidden="true">
      {rim && <polygon points={`${pt(x0, z0)} ${pt(x1, z0)} ${pt(x1, z1)} ${pt(x0, z1)}`} fill="none" stroke={rim} strokeWidth={box.h * 0.012} strokeLinejoin="round" />}
      <g shapeRendering="crispEdges">{cells}</g>
      {rim && <polygon points={`${pt(x0, z0)} ${pt(x1, z0)} ${pt(x1, z1)} ${pt(x0, z1)}`} fill="none" stroke={rim} strokeWidth={box.h * 0.008} strokeLinejoin="round" />}
    </svg>
  );
}

/** 바닥에 세운 그림. 발밑이 (x, z) */
export function Sprite({ box, x, z, width, children, className = '', style }: {
  box: Box; x: number; z: number; width: number; children: ReactNode; className?: string; style?: CSSProperties;
}) {
  const p = project(x, z, box);
  return (
    <div className={`sprite ${className}`}
      style={{ left: p.left, top: p.top, width: width * p.s, zIndex: Math.round(z * 1000), ...style }}>
      {children}
    </div>
  );
}

/** 목표 지점까지 부드럽게 옮긴다. 움직이는 중인지와 바라보는 방향도 알려 준다 */
export function useTween(x: number, z: number, ms: number): { x: number; z: number; moving: boolean; left: boolean } {
  const cur = useRef({ x, z, left: false });
  const [p, setP] = useState({ x, z, moving: false, left: false });
  useEffect(() => {
    const fx = cur.current.x, fz = cur.current.z;
    if (Math.abs(fx - x) < 1e-4 && Math.abs(fz - z) < 1e-4) return;
    const left = x < fx;
    const t0 = performance.now();
    const dur = Math.max(300, ms * Math.min(1.4, Math.hypot(x - fx, (z - fz) * 1.6) / 0.6));
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      cur.current = { x: fx + (x - fx) * e, z: fz + (z - fz) * e, left };
      setP({ ...cur.current, moving: k < 1 });
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [x, z, ms]);
  return p;
}

/** 위쪽에 걸린 색동 가랜드 */
export function Bunting() {
  const colors = ['#f58a9b', '#ffd766', '#86cdb9', '#8bb9e8', '#c3a6e6', '#ffb27d'];
  return (
    <svg className="bunting" viewBox="0 0 1200 70" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 8 Q600 46 1200 8" fill="none" stroke="#fff" strokeWidth="3" />
      {Array.from({ length: 24 }, (_, i) => {
        const x = 12 + i * 49.5;
        const y = 8 + 38 * (1 - ((x - 600) / 600) ** 2);
        return <path key={i} d={`M${x - 20} ${y - 2} L${x + 20} ${y - 2} L${x} ${y + 34}Z`} fill={colors[i % colors.length]} />;
      })}
    </svg>
  );
}

export function Confetti({ n = 70 }: { n?: number }) {
  const colors = ['#e0365c', '#ffcb3d', '#2fa893', '#6fa8e6', '#b79be6', '#ffffff'];
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} style={{
          left: `${(i * 37) % 100}%`, background: colors[i % colors.length],
          animationDelay: `${-((i * 0.29) % 3)}s`, animationDuration: `${2.4 + (i % 5) * 0.35}s`,
          rotate: `${(i * 47) % 360}deg`,
        }} />
      ))}
    </div>
  );
}
