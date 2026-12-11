// Dependabot 보안 업데이트 PR 을 **사람 없이 병합해도 되는지** 판정한다 — ci.yml 의 automerge 잡이 호출한다.
//   node src/ops/dependabot-gate.ts <입력디렉터리>
//
// 왜 자동 병합인가(07-DECISIONS 190): 이 서비스는 관리자 없이 오래 돌아야 하는데, 프레임워크 보안 패치는
// 거의 매달 나온다. 아무도 올리지 않으면 공개된 취약점을 단 채로 운영하게 된다.
// 왜 판정이 필요한가: 자동 병합은 **사람이 보지 않은 코드가 운영에 나가는 길**이기도 하다. 그래서
// "운영에 실리는 의존성의, 호환되는 범위 안의 버전 올림"만 통과시키고 나머지는 열어 둔 채 사유를 남긴다.
// 통과시키지 않는 것은 실패가 아니다 — 사람이나 에이전트가 보고 처리할 PR 로 남을 뿐이다.
//
// ⚠ **의존성 없이 돈다**(Node 내장 모듈만, 타입은 Node 가 실행 시 걷어 낸다). automerge 잡은 쓰기 권한을
//    가진 잡이라 `npm ci` 를 하지 않는다 — 판정 대상인 바로 그 패키지의 설치 스크립트가 그 잡에서 돌면 안 된다.
//    그래서 이 파일은 `@/` 별칭·외부 패키지·enum 같은 "지울 수 없는" TS 문법을 쓰지 않는다.
//
// 판단은 evaluate()(순수·단위 테스트)가 하고, 아래 main() 은 파일을 읽어 넘기고 결과를 출력할 뿐이다.

import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** package-lock.json(v3) 의 packages 항목 하나. 판정에 쓰는 필드만. */
export interface LockEntry {
  version?: string;
  resolved?: string;
  integrity?: string;
  /** 개발 의존성에서만 닿는 패키지. 운영 번들·런타임에 실리지 않는다. */
  dev?: boolean;
  devOptional?: boolean;
  hasInstallScript?: boolean;
  link?: boolean;
  inBundle?: boolean;
}

export interface Lockfile {
  lockfileVersion?: number;
  packages?: Record<string, LockEntry>;
}

export interface PackageJson {
  dependencies?: Record<string, string>;
  [key: string]: unknown;
}

export interface GateInput {
  /** PR 이 바꾼 파일 경로. */
  files: string[];
  /** PR 의 커밋들 — 작성 계정과 서명 검증 여부. */
  commits: { login: string; verified: boolean }[];
  basePkg: PackageJson;
  headPkg: PackageJson;
  baseLock: Lockfile;
  headLock: Lockfile;
}

export interface GateResult {
  merge: boolean;
  /** 병합하지 않는 사유(전부). merge=true 면 비어 있다. */
  reasons: string[];
  /** 병합 커밋 제목. */
  subject: string;
}

const DEPENDABOT = 'dependabot[bot]';
const ALLOWED_FILES = new Set(['package.json', 'package-lock.json']);
const REGISTRY = 'https://registry.npmjs.org/';

type Version = [number, number, number];

/** 정식 버전(x.y.z)만 읽는다. 프리릴리스·빌드 표기는 null — 자동 병합 대상이 아니다. */
function parseVersion(v: string | undefined): Version | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '');
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * 같은 "호환 범위" 안의 올림인가. semver 의 캐럿(^) 과 같은 기준이다 —
 * 1.x 이상은 메이저가 같으면, 0.x 는 마이너까지, 0.0.x 는 패치까지 같아야 호환이다.
 */
function sameCompatRange(from: Version, to: Version): boolean {
  if (from[0] !== to[0]) return false;
  if (from[0] > 0) return true;
  if (from[1] !== to[1]) return false;
  if (from[1] > 0) return true;
  return from[2] === to[2];
}

const isDevOnly = (e: LockEntry | undefined): boolean => e?.dev === true || e?.devOptional === true;

/** lock 의 키(`node_modules/a/node_modules/b`)에서 패키지 이름(`b`)만. */
function nameOf(lockPath: string): string {
  const i = lockPath.lastIndexOf('node_modules/');
  return i === -1 ? lockPath : lockPath.slice(i + 'node_modules/'.length);
}

function withoutDependencies(pkg: PackageJson): string {
  const rest: Record<string, unknown> = { ...pkg };
  delete rest.dependencies;
  return JSON.stringify(rest);
}

export function evaluate(input: GateInput): GateResult {
  const reasons: string[] = [];

  // ── 1. 누가 만든 PR 인가 ─────────────────────────────────────────────
  // PR 작성자가 Dependabot 인지는 워크플로의 잡 조건이 본다. 여기서는 **그 뒤에 얹힌 커밋**을 본다 —
  // 작성자는 Dependabot 인데 다른 사람이 그 브랜치에 커밋을 더했다면 그 PR 은 더 이상 기계가 만든 것이 아니다.
  if (input.commits.length === 0) {
    reasons.push('커밋 목록을 읽지 못했다.');
  } else if (!input.commits.every((c) => c.login === DEPENDABOT && c.verified)) {
    reasons.push('Dependabot 이 서명한 커밋이 아닌 것이 섞여 있다.');
  }

  // ── 2. 무엇을 건드렸나 ───────────────────────────────────────────────
  const strayFiles = input.files.filter((f) => !ALLOWED_FILES.has(f));
  if (strayFiles.length > 0) {
    reasons.push(`의존성 파일이 아닌 것을 바꿨다: ${strayFiles.slice(0, 5).join(', ')}`);
  }
  if (!input.files.includes('package-lock.json')) {
    reasons.push('package-lock.json 이 바뀌지 않았다.');
  }

  // package.json 에서 바뀌어도 되는 것은 dependencies 의 **버전 범위**뿐이다. scripts 가 바뀌면 CI 와
  // 개발자 PC 에서 도는 명령이 바뀌고, devDependencies 는 운영에 실리지 않으니 자동으로 올릴 이유가 없다.
  if (withoutDependencies(input.basePkg) !== withoutDependencies(input.headPkg)) {
    reasons.push('package.json 에서 dependencies 가 아닌 부분이 바뀌었다(scripts·devDependencies 등).');
  }
  const baseDeps = Object.keys(input.basePkg.dependencies ?? {}).sort();
  const headDeps = Object.keys(input.headPkg.dependencies ?? {}).sort();
  if (baseDeps.join('\n') !== headDeps.join('\n')) {
    reasons.push('운영 의존성 목록 자체가 바뀌었다(추가·삭제).');
  }

  // ── 3. lock 이 실제로 어떻게 달라지나 ────────────────────────────────
  const basePkgs = input.baseLock.packages;
  const headPkgs = input.headLock.packages;
  if (input.baseLock.lockfileVersion !== 3 || input.headLock.lockfileVersion !== 3 || !basePkgs || !headPkgs) {
    reasons.push('package-lock.json 이 v3 형식이 아니다.');
    return { merge: false, reasons, subject: '' };
  }

  let productionChanges = 0;
  const transitive: string[] = [];
  for (const path of new Set([...Object.keys(basePkgs), ...Object.keys(headPkgs)])) {
    if (path === '') continue; // 루트(이 프로젝트 자신)
    const before = basePkgs[path];
    const after = headPkgs[path];
    const sameVersion = before?.version === after?.version;
    if (before && after && sameVersion && before.integrity === after.integrity && before.resolved === after.resolved) {
      continue;
    }

    // 버전은 그대로인데 내용 해시나 받는 곳이 달라졌다 — 정상적인 올림에서는 생기지 않는다.
    if (before && after && sameVersion) {
      reasons.push(`${nameOf(path)}: 버전은 같은데 내용 해시 또는 받는 주소가 달라졌다.`);
    }
    if (after && !after.link && !after.inBundle) {
      if (!after.resolved?.startsWith(REGISTRY)) reasons.push(`${nameOf(path)}: npm 공식 레지스트리가 아닌 곳에서 받는다.`);
      if (!after.integrity) reasons.push(`${nameOf(path)}: 내용 해시(integrity)가 없다.`);
    }
    // 설치 스크립트는 `npm ci` 를 돌리는 모든 곳(CI·개발자 PC)에서 임의 코드를 실행한다.
    // 공급망 공격이 가장 흔히 타는 길이라, 새로 생기면 사람이 본다.
    if (after?.hasInstallScript && !before?.hasInstallScript) {
      reasons.push(`${nameOf(path)}: 설치 스크립트가 새로 생겼다.`);
    }

    if (!isDevOnly(before) || (after !== undefined && !isDevOnly(after))) {
      productionChanges++;
      if (!baseDeps.includes(nameOf(path)) || path !== `node_modules/${nameOf(path)}`) {
        transitive.push(`${nameOf(path)} ${before?.version ?? '없음'} → ${after?.version ?? '삭제'}`);
      }
    }
  }

  // ── 4. 직접 쓰는 운영 의존성은 호환 범위 안에서만 ──────────────────────
  const direct: string[] = [];
  for (const name of baseDeps) {
    const from = basePkgs[`node_modules/${name}`]?.version;
    const to = headPkgs[`node_modules/${name}`]?.version;
    if (from === to) continue;
    direct.push(`${name} ${from ?? '없음'} → ${to ?? '없음'}`);
    const a = parseVersion(from);
    const b = parseVersion(to);
    if (!a || !b) {
      reasons.push(`${name}: 정식 버전(x.y.z)이 아니다(${from ?? '없음'} → ${to ?? '없음'}).`);
    } else if (compareVersions(b, a) < 0) {
      reasons.push(`${name}: 버전이 내려간다(${from} → ${to}).`);
    } else if (!sameCompatRange(a, b)) {
      reasons.push(`${name}: 호환 범위를 넘는 올림이다(${from} → ${to}) — 동작이 바뀔 수 있어 확인이 필요하다.`);
    }
  }

  if (productionChanges === 0) {
    reasons.push('운영에 실리는 의존성은 바뀌지 않았다(개발 도구만) — 자동 병합 대상이 아니다.');
  }

  if (reasons.length > 0) return { merge: false, reasons, subject: '' };

  const subject =
    direct.length > 0
      ? `${direct.join(', ')} 보안 패치 적용`
      : `하위 의존성 보안 패치 적용 (${transitive[0]}${transitive.length > 1 ? ` 외 ${transitive.length - 1}건` : ''})`;
  return { merge: true, reasons: [], subject };
}

// ── CLI ────────────────────────────────────────────────────────────────
// 입력 디렉터리(워크플로가 만든다):
//   base/package.json · base/package-lock.json   병합 전 main
//   head/package.json · head/package-lock.json   병합 결과
//   files.txt     바뀐 파일(한 줄에 하나)
//   commits.tsv   PR 커밋(작성 계정 <탭> 서명 검증 true|false)
// 출력: 표준 출력에 `merge=…`·`subject=…`·`reason=…` (그대로 $GITHUB_OUTPUT 에 붙인다).

const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim();

function readInput(dir: string): GateInput {
  const json = <T>(...p: string[]): T => JSON.parse(readFileSync(join(dir, ...p), 'utf8')) as T;
  const lines = (name: string): string[] =>
    readFileSync(join(dir, name), 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  return {
    files: lines('files.txt'),
    commits: lines('commits.tsv').map((l) => {
      const [login = '', verified = ''] = l.split('\t');
      return { login, verified: verified === 'true' };
    }),
    basePkg: json<PackageJson>('base', 'package.json'),
    headPkg: json<PackageJson>('head', 'package.json'),
    baseLock: json<Lockfile>('base', 'package-lock.json'),
    headLock: json<Lockfile>('head', 'package-lock.json'),
  };
}

function main(): void {
  const dir = process.argv[2];
  if (!dir) throw new Error('사용법: dependabot-gate.ts <입력디렉터리>');

  // 입력을 못 읽으면 **병합하지 않는다**(fail-closed). 판정할 수 없는 것을 통과시키지 않는다.
  let result: GateResult;
  try {
    result = evaluate(readInput(dir));
  } catch (e) {
    result = { merge: false, reasons: [`판정 입력을 읽지 못했다: ${e instanceof Error ? e.message : String(e)}`], subject: '' };
  }

  console.log(`merge=${result.merge}`);
  console.log(`subject=${oneLine(result.subject)}`);
  console.log(`reason=${oneLine(result.reasons.join(' / '))}`);

  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const body = result.merge
      ? `### 자동 병합한다\n\n${result.subject}\n`
      : `### 자동 병합하지 않는다\n\n${result.reasons.map((r) => `- ${r}`).join('\n')}\n`;
    appendFileSync(summary, body);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
