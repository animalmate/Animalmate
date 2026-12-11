import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// `/api/admin/*` 는 회장단 전용 화면의 API 다. **모든 핸들러가 라우트 첫머리에서 역할을 본다**는 것을
// 소스로 고정한다. 서비스 함수가 쓰기 전에 권한을 보더라도, 쓰기가 일어나지 않는 요청(바꿀 값이 없는
// PATCH 등)은 그 검사를 한 번도 지나지 않고 응답까지 간다 — 그렇게 회장단 전용 지표가 로그인한 아무에게나
// 나간 적이 있다. 이 리포에는 라우트를 직접 부르는 테스트가 없어서 소스를 읽어 확인한다.

const ADMIN_DIR = join(process.cwd(), 'src', 'app', 'api', 'admin');
const HANDLER = /^export async function (GET|POST|PUT|PATCH|DELETE)\b/m;
/** 회장단·시스템관리자 판정. 새 방식을 쓰면 여기에 더한다. */
const ROLE_CHECK = /isPrivileged\(actor\.role\)/;

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? routeFiles(join(dir, e.name)) : e.name === 'route.ts' ? [join(dir, e.name)] : []
  );
}

/** 파일을 핸들러별로 자른다(다음 export 까지가 한 핸들러). */
function handlers(file: string): { name: string; body: string }[] {
  const src = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  return src
    .split(/(?=^export async function )/m)
    .map((chunk) => ({ m: HANDLER.exec(chunk), chunk }))
    .filter((x): x is { m: RegExpExecArray; chunk: string } => x.m !== null)
    .map(({ m, chunk }) => ({ name: `${relative(ADMIN_DIR, file).replace(/\\/g, '/')} ${m[1]}`, body: chunk }));
}

describe('관리자 API 라우트의 역할 검사', () => {
  const all = routeFiles(ADMIN_DIR).flatMap(handlers);

  it('핸들러를 찾았다(경로나 형식이 바뀌어 아무것도 검사하지 않는 헛통과 방지)', () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
  });

  it.each(all.map((h) => [h.name, h.body] as const))('%s — 첫머리에서 회장단인지 본다', (_name, body) => {
    expect(body).toMatch(ROLE_CHECK);
    // 검사가 요청 본문을 읽기 전에 있어야 한다 — 뒤에 있으면 그 사이에서 무엇이든 일어날 수 있다.
    const check = body.search(ROLE_CHECK);
    const readsBody = body.search(/req\.(json|text|formData)\(/);
    if (readsBody !== -1) expect(check).toBeLessThan(readsBody);
  });
});
