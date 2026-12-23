/** 사진 한 장으로 AI 그림을 미리 본다: npm run ai:try -- 사진.jpg */
import { readFile, writeFile } from 'node:fs/promises';
import { aiReady, drawCartoon } from '../server/cartoon.ts';

try { process.loadEnvFile(); } catch { /* .env 없이 환경변수로 쓰는 경우 */ }
const file = process.argv[2];
if (!file || !/\.jpe?g$/i.test(file)) throw new Error('JPG 사진을 하나 적어 주세요. 예) npm run ai:try -- 사진.jpg');
if (!aiReady()) throw new Error('.env 파일에 OPENAI_API_KEY를 넣어 주세요.');
const t = Date.now();
const r = await drawCartoon(await readFile(file));
await writeFile('ai-미리보기.webp', r.image);
console.log(`ai-미리보기.webp 저장 (${((Date.now() - t) / 1000).toFixed(0)}초, 출력 토큰 ${r.outputTokens ?? '알 수 없음'})`);
