import { useEffect, useState } from 'react';

/** 폰이 들어올 주소. PC에서 localhost로 열었으면 공유기 안 주소로 바꾼다 */
export function usePhoneOrigin(): string {
  const [origin, setOrigin] = useState(location.origin);
  useEffect(() => {
    if (!/^(localhost|127\.)/.test(location.hostname)) return;
    void fetch('/api/lan').then((r) => r.json()).then((r: { origin: string | null }) => r.origin && setOrigin(r.origin)).catch(() => {});
  }, []);
  return origin;
}
