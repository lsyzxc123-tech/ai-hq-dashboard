// 화면 스모크 시험: 잠금 화면(비밀번호 입력칸)이 폰·PC 크기로 열리는지, 콘솔 오류·가로 넘침·외부 요청이 없는지 확인한다.
// 잠긴 내용은 비밀번호가 필요해 여기서 열지 않는다(비밀값을 시험에 넣지 않는 원칙).
// 외부 코드는 playwright 하나뿐(고정 버전). 외부 주소는 열지 않는다(file:// 만).
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const page_url = 'file://' + path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html');
const sizes = { phone: { width: 390, height: 844 }, pc: { width: 1280, height: 800 } };
const fails = [];
const browser = await chromium.launch(process.env.PW_EXE ? { executablePath: process.env.PW_EXE, args: ['--no-sandbox'] } : {});
for (const [name, viewport] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ viewport });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  p.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) errs.push('외부 요청: ' + r.url().slice(0, 80)); });
  await p.goto(page_url);
  await p.waitForTimeout(800);
  const m = await p.evaluate(() => ({
    text: document.body.innerText.trim().length,
    over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  if (m.text < 5 || !(await p.locator("#pw").isVisible())) fails.push(`${name}: 잠금 화면이 안 보임 (글자 ${m.text})`);
  if (m.over > 1) fails.push(`${name}: 가로 넘침 ${m.over}px`);
  errs.forEach(e => fails.push(`${name}: ${e}`));
  await ctx.close();
}
await browser.close();
if (fails.length) { console.error(fails.join('\n')); process.exit(1); }
console.log('화면 시험 통과 (폰·PC)');
