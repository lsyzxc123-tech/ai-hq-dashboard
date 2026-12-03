// 열린 화면 시험: 실제 게시본(index.html)의 암호문을 시험 때만 '가짜 비밀번호 + 가짜 자료'로 바꿔 끼운 메모리 사본을 연다.
// 게시되는 파일은 건드리지 않는다. 샘플 모드 스위치·주소 인자는 만들지 않는다(실제 페이지에는 비밀번호 없이 열리는 길이 없다).
// 자료는 전부 가짜 값(tests/fixtures/fake-data.json). 외부 요청은 전부 막고, 나가려 하면 실패 처리한다.
import { chromium } from 'playwright';
import { webcrypto as crypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const html0 = readFileSync(path.join(here, '..', 'index.html'), 'utf8');
const data = JSON.parse(readFileSync(path.join(here, 'fixtures', 'fake-data.json'), 'utf8'));
const FAKE_PW = 'fake-password-for-test-only';

const b64 = (u8) => Buffer.from(u8).toString('base64');
const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(FAKE_PW), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 1000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))));
const payload = JSON.stringify({ salt: b64(salt), iv: b64(iv), ct: b64(ct), it: 1000 });
const html = html0.replace(/const PAYLOAD = \{.*?\};/s, () => `const PAYLOAD = ${payload};`);
if (html === html0) { console.error('PAYLOAD 자리를 못 찾음'); process.exit(1); }

const fails = [];
const browser = await chromium.launch(process.env.PW_EXE ? { executablePath: process.env.PW_EXE, args: ['--no-sandbox'] } : {});
for (const [name, viewport] of Object.entries({ phone: { width: 390, height: 844 }, pc: { width: 1280, height: 800 } })) {
  const ctx = await browser.newContext({ viewport });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => fails.push(`${name}: pageerror ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') fails.push(`${name}: console ${m.text()}`); });
  await p.route('**/*', (r) => {
    const u = r.request().url();
    if (u.startsWith('about:') || u.startsWith('data:') || u.startsWith('blob:') || u === 'https://fake.local/') return r.continue();
    fails.push(`${name}: 외부 요청 차단 ${u.slice(0, 80)}`); return r.abort();
  });
  await p.route('https://fake.local/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await p.goto('https://fake.local/');
  await p.fill('#pw', 'wrong-password');
  await p.click('#pw ~ button, button:has-text("열기")');
  await p.waitForTimeout(500);
  if (!(await p.locator('#app').isHidden())) fails.push(`${name}: 틀린 비밀번호로 열림`);
  await p.fill('#pw', FAKE_PW);
  await p.click('#pw ~ button, button:has-text("열기")');
  await p.locator('#app').waitFor({ state: 'visible', timeout: 10000 }).catch(async () => fails.push(`${name}: 가짜 비밀번호로 안 열림 (${await p.locator('#err').innerText()})`));
  await p.waitForTimeout(500);
  const m = await p.evaluate(() => ({ text: document.getElementById('app').innerText, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  for (const must of data.__must_show) if (!m.text.includes(must)) fails.push(`${name}: 화면에 '${must}' 없음`);
  if (m.over > 1) fails.push(`${name}: 가로 넘침 ${m.over}px`);
  await ctx.close();
}
await browser.close();
if (fails.length) { console.error([...new Set(fails)].join('\n')); process.exit(1); }
console.log('열린 화면 시험 통과 (가짜 자료, 폰·PC)');
