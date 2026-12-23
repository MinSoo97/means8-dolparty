/**
 * 빌드 뒤에 큰 파일을 미리 brotli로 압축해 둔다(.br).
 * 서버는 브라우저가 br을 받을 수 있으면 이 파일을 보내므로 전송량이 크게 준다.
 * 특히 하객 폰마다 받는 얼굴 인식 도구(MediaPipe wasm 약 11MB → 약 2.4MB).
 */
import { brotliCompressSync, constants } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const EXT = /\.(js|mjs|css|html|svg|json|wasm|tflite|binarypb|data|txt)$/;
const MIN = 1024;
let before = 0;
let after = 0;

function pack(src, out) {
  const raw = readFileSync(src);
  if (raw.length < MIN) return;
  const br = brotliCompressSync(raw, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length },
  });
  if (br.length > raw.length * 0.9) return; // 거의 안 줄면 원본만 쓴다
  writeFileSync(out, br);
  before += raw.length;
  after += br.length;
}

// 1) Vite가 만든 화면 파일
const client = path.join(root, 'dist/client');
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (EXT.test(f)) pack(p, `${p}.br`);
  }
})(client);

// 2) 얼굴 인식 도구는 node_modules를 건드리지 않고 dist/vision 에 압축본만 둔다
for (const name of ['face_detection', 'selfie_segmentation']) {
  const src = path.join(root, 'node_modules/@mediapipe', name);
  const out = path.join(root, 'dist/vision', name);
  mkdirSync(out, { recursive: true });
  for (const f of readdirSync(src)) if (EXT.test(f)) pack(path.join(src, f), path.join(out, `${f}.br`));
}

const mb = (n) => (n / 1048576).toFixed(1);
console.log(`brotli 미리 압축: ${mb(before)}MB → ${mb(after)}MB`);
