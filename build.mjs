// 빌드: node build.mjs
//  dist/reader.min.js   본체 (GitHub raw로 배포, 로더가 불러옴)
//  dist/bookmarklet.txt 로더 북마클릿 (javascript: URL, Android 북마크 한도 5,000자 이하)
//  install/index.html   설치 안내 페이지 (아티팩트로 올림)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const d = new Date(), pad = n => String(n).padStart(2, '0');
const version = `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
const minify = (file, extra = []) => execFileSync('npx', ['-y', 'esbuild@0.24.2', join(here, file), '--minify', '--target=chrome110', '--charset=ascii', '--log-level=warning', ...extra], { encoding: 'utf8' }).trim();

const reader = minify('reader.js', [`--define:__VERSION__=${JSON.stringify(version)}`]);
// javascript: URL에서 의미가 바뀌는 문자만 인코딩
const bm = 'javascript:' + minify('loader.js').replace(/%/g, '%25').replace(/#/g, '%23').replace(/\r?\n/g, '%0A');
const LIMIT = 5000;
if (bm.length > LIMIT) throw new Error(`북마클릿이 ${bm.length}자로 Android 한도(${LIMIT}자)를 넘습니다`);

mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'reader.min.js'), reader + '\n');
writeFileSync(join(here, 'dist', 'bookmarklet.txt'), bm);

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tpl = readFileSync(join(here, 'install.template.html'), 'utf8');
mkdirSync(join(here, 'install'), { recursive: true });
// 함수로 치환: 문자열 치환은 코드 속 $' $& 등을 특수 패턴으로 해석한다
const vars = { BM_ATTR: esc(bm), BM_TEXT: esc(bm), VERSION: version, LEN: String(bm.length) };
writeFileSync(join(here, 'install', 'index.html'), tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m));
console.log(`reader ${reader.length} chars, bookmarklet ${bm.length} chars, version ${version}`);
