import { existsSync } from 'node:fs';
import path from 'node:path';
import type express from 'express';

/**
 * 빌드 때 만든 .br 파일이 있으면 그것을 보낸다(scripts/precompress.mjs).
 * 브라우저가 br을 못 받거나 .br이 없으면 다음 처리(express.static)로 넘긴다.
 */
export function precompressed(dir: string, cache: (file: string) => string): express.RequestHandler {
  const seen = new Map<string, boolean>();
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (!/\bbr\b/.test(req.get('accept-encoding') ?? '')) return next();
    let rel: string;
    try { rel = decodeURIComponent(req.path); } catch { return next(); }
    if (rel.includes('..') || rel.includes('\0')) return next();
    const file = path.join(dir, `${rel}.br`);
    let ok = seen.get(file);
    if (ok === undefined) { ok = existsSync(file); seen.set(file, ok); }
    if (!ok) return next();
    res.set({ 'Content-Encoding': 'br', Vary: 'Accept-Encoding', 'Cache-Control': cache(rel) });
    res.type(path.extname(rel) || '.html');
    res.sendFile(file);
  };
}

/** 이름에 해시가 붙은 빌드 파일은 1년, 나머지는 매번 확인 */
export const clientCache = (rel: string) =>
  rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
