import { OUTFITS, SKIN, defaultHead } from '../lib/look';

/** 얼굴 스티커 + 한복 몸통. 대기실과 폰 화면에서 쓰는 2D 캐릭터 */
export function Doll({ head, outfit, seed = 0, baby = false, pose = 'stand', className = '' }: {
  head: string; outfit: number; seed?: number; baby?: boolean; pose?: 'stand' | 'up'; className?: string;
}) {
  const [top, bottom, tie] = OUTFITS[outfit % OUTFITS.length]!;
  // 아이 얼굴은 머리 장식 자리(64)만큼 위로 길다
  const h = baby ? 352 : 288;
  return (
    <svg className={`doll ${className}`} viewBox="0 0 256 440" aria-hidden="true">
      <ellipse cx="128" cy="428" rx="66" ry="9" fill="rgba(25,45,85,.18)" />
      <g stroke="#fff" strokeWidth="5" strokeLinejoin="round">
        <rect x="90" y="388" width="30" height="38" rx="14" fill="#fff" />
        <rect x="136" y="388" width="30" height="38" rx="14" fill="#fff" />
        <path d="M84 330 Q70 404 88 408 L168 408 Q186 404 172 330 Z" fill={bottom} />
        {pose === 'up'
          ? <>
              <path d="M98 300 L50 214 M158 300 L206 214" stroke={top} strokeWidth="34" strokeLinecap="round" />
              <path d="M100 280 Q84 300 88 350 L168 350 Q172 300 156 280 Z" fill={top} />
            </>
          : <>
              <circle cx="60" cy="352" r="14" fill={SKIN} />
              <circle cx="196" cy="352" r="14" fill={SKIN} />
              <path d="M100 280 Q62 296 48 336 Q54 354 74 352 L92 322 L92 350 L164 350 L164 322 L182 352 Q202 354 208 336 Q194 296 156 280 Z" fill={top} />
            </>}
      </g>
      <path d="M106 280 L130 316 L152 280" fill="none" stroke="#fff" strokeWidth="9" />
      <path d="M130 314 Q116 340 122 366 M130 314 Q142 336 138 356" fill="none" stroke={tie} strokeWidth="8" strokeLinecap="round" />
      <image href={head || defaultHead(seed, baby)} x="0" y={314 - h} width="256" height={h} />
      {pose === 'up' && <g fill={SKIN} stroke="#fff" strokeWidth="5"><circle cx="46" cy="206" r="17" /><circle cx="210" cy="206" r="17" /></g>}
    </svg>
  );
}
