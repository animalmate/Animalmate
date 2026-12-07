// 문서(RAG 지식베이스) CRUD + 저장 시 재청킹·재임베딩 파이프라인.
//
// 저장 흐름: 권한 확인 → PII 감지(확인 없으면 차단) → 임베딩(네트워크, 트랜잭션 밖) →
// 트랜잭션(문서 upsert + doc_chunks 통째 교체) → audit.
// 임베딩을 트랜잭션 밖에서 먼저 하는 이유: 외부 API 호출을 DB 트랜잭션 안에 넣으면 커넥션을
// 오래 잡는다. 임베딩이 성공한 뒤에야 짧은 트랜잭션으로 원자적으로 쓴다.
//
// visibility(member|staff|board)는 **챗봇 검색 노출 범위**다. 편집 권한(소유권)과는 별개다:
// 편집은 소유자(개인 본인/소속 팀) + 회장단, 검색 노출은 visibility ≤ 질문자 역할(search.ts).

import { and, count, desc, eq, inArray, or, type SQL } from 'drizzle-orm';
import type { Db } from '@/db/types';
import { documents, docChunks } from '@/db/schema';
import type { Actor, OwnerType } from '@/auth/permissions';
import { isPrivileged } from '@/auth/permissions';
import { PermissionError, requireAuthorized } from '@/auth/guard';
import { buildAuditEntry, recordAudit } from '@/auth/audit';
import { chunkDocument } from './chunking';
import { currentEmbeddingModel, embedDocumentChunks } from './gemini';
import { detectPii, type PiiFinding } from './pii';
import { VISIBILITY_RANK } from '@/auth/visibility';

export type Document = typeof documents.$inferSelect;
export type Visibility = Document['visibility'];

export interface DocumentInput {
  title: string;
  contentMd: string;
  visibility: Visibility;
  ownerType: Extract<OwnerType, 'personal' | 'team'>;
  ownerId: string; // personal=userId, team=teamId
  /** PII 경고를 확인하고 그래도 저장하겠다는 명시. false 인데 PII 가 잡히면 저장을 막는다. */
  piiAck?: boolean;
}

/** PII 가 감지됐는데 확인(piiAck)이 없어 저장을 막음. 라우트에서 422 + findings 로 매핑. */
export class PiiBlockedError extends Error {
  readonly status = 422;
  constructor(readonly findings: PiiFinding[]) {
    super('개인정보로 보이는 내용이 있어 저장을 보류했습니다.');
    this.name = 'PiiBlockedError';
  }
}

/**
 * PII 검사 대상 = **제목 + 본문**. 청킹이 모든 조각 앞에 제목을 붙이므로(chunkDocument) 제목도 그대로
 * 검색 인덱스와 챗봇 답변 재료가 된다. 예전에는 본문만 봐서 제목에 넣은 연락처는 그냥 지나갔다
 * (2026-10-17 보안 감사, 규칙 #5).
 */
const piiTarget = (title: string, contentMd: string) => `${title}
${contentMd}`;

const ownershipOf = (d: { ownerType: string; ownerId: string }) => ({
  ownerType: d.ownerType as OwnerType,
  ownerId: d.ownerId,
});

/**
 * 제목+본문 → 청크 → 임베딩(문서용 형식). 네트워크 호출이라 트랜잭션 밖에서 부른다.
 * 저장하는 `content` 는 조각 본문 그대로다 — 임베딩용 접두사는 입력에만 붙는다(embed-format.ts).
 */
async function embedChunks(title: string, contentMd: string): Promise<{ index: number; content: string; embedding: number[] }[]> {
  const chunks = chunkDocument(title, contentMd);
  if (chunks.length === 0) return [];
  const vectors = await embedDocumentChunks(title, chunks.map((c) => c.content));
  return chunks.map((c, i) => ({ index: c.index, content: c.content, embedding: vectors[i]! }));
}

async function writeChunks(tx: Db, documentId: string, rows: { index: number; content: string; embedding: number[] }[]): Promise<void> {
  await tx.delete(docChunks).where(eq(docChunks.documentId, documentId)); // 통째 교체(부분 갱신 안 함)
  if (rows.length === 0) return;
  // 어느 모델로 만든 벡터인지 함께 적는다 — 검색은 지금 모델의 조각만 본다(search.ts).
  const embeddingModel = currentEmbeddingModel();
  await tx.insert(docChunks).values(
    rows.map((r) => ({ documentId, chunkIndex: r.index, content: r.content, embedding: r.embedding, embeddingModel }))
  );
}

export async function createDocument(db: Db, actor: Actor, input: DocumentInput): Promise<Document> {
  requireAuthorized(actor, { kind: 'document.modify', owner: { ownerType: input.ownerType, ownerId: input.ownerId } });

  const findings = detectPii(piiTarget(input.title, input.contentMd));
  if (findings.length > 0 && !input.piiAck) throw new PiiBlockedError(findings);

  const chunkRows = await embedChunks(input.title, input.contentMd);

  const doc = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(documents)
      .values({
        title: input.title,
        contentMd: input.contentMd,
        visibility: input.visibility,
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        updatedBy: actor.userId,
        piiChecked: findings.length > 0, // PII 를 확인하고 통과시켰다는 기록
      })
      .returning();
    await writeChunks(tx, row!.id, chunkRows);
    return row!;
  });

  await recordAudit(
    db,
    buildAuditEntry({ actorUserId: actor.userId, action: 'document.create', targetTable: 'documents', targetId: doc.id, after: { title: doc.title, visibility: doc.visibility, chunks: chunkRows.length } })
  );
  return doc;
}

/**
 * 팀 가이드북 본문을 챗봇 지식베이스에 올린다(팀당 한 건, 있으면 교체).
 *
 * `createDocument` 를 쓰지 않는 이유는 **권한이 다르기 때문**이다. 지식베이스 문서 관리는
 * 회장단 전용(`document.modify`)이지만, 가이드북은 그 팀의 팀장단이 직접 올린다
 * (`guidebook.manage`). 파이프라인(PII 검사 → 청킹 → 임베딩 → 통째 교체)은 똑같이 쓴다.
 *
 * 공개 범위는 **member 고정**이다. 가이드북은 애초에 부원에게 보여 주려고 만드는 자료라
 * 고를 이유가 없고, 고르게 두면 실수로 부원에게 안 보이게 저장되는 쪽이 더 나쁘다.
 */
export async function saveGuidebookDocument(
  db: Db,
  actor: Actor,
  input: { teamId: string; title: string; contentMd: string; existingDocumentId?: string | null; piiAck?: boolean }
): Promise<Document> {
  const owner = { ownerType: 'team' as const, ownerId: input.teamId };
  requireAuthorized(actor, { kind: 'guidebook.manage', owner });

  const findings = detectPii(piiTarget(input.title, input.contentMd));
  if (findings.length > 0 && !input.piiAck) throw new PiiBlockedError(findings);

  const chunkRows = await embedChunks(input.title, input.contentMd);

  // 기존 행이 있으면 갱신한다 — 새로 만들면 옛 가이드북 본문이 검색에 남아 챗봇이 낡은 쪽을 집는다.
  const existing = input.existingDocumentId
    ? (await db.select().from(documents).where(eq(documents.id, input.existingDocumentId)).limit(1))[0]
    : undefined;

  const doc = await db.transaction(async (tx) => {
    if (existing) {
      const [row] = await tx
        .update(documents)
        .set({
          title: input.title,
          contentMd: input.contentMd,
          visibility: 'member',
          updatedBy: actor.userId,
          updatedAt: new Date(),
          piiChecked: findings.length > 0,
        })
        .where(eq(documents.id, existing.id))
        .returning();
      await writeChunks(tx, existing.id, chunkRows);
      return row!;
    }
    const [row] = await tx
      .insert(documents)
      .values({
        title: input.title,
        contentMd: input.contentMd,
        visibility: 'member',
        ownerType: 'team',
        ownerId: input.teamId,
        kind: 'guidebook',
        updatedBy: actor.userId,
        piiChecked: findings.length > 0,
      })
      .returning();
    await writeChunks(tx, row!.id, chunkRows);
    return row!;
  });

  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: actor.userId,
      action: existing ? 'guidebook.document.update' : 'guidebook.document.create',
      targetTable: 'documents',
      targetId: doc.id,
      after: { title: doc.title, teamId: input.teamId, chunks: chunkRows.length },
    })
  );
  return doc;
}

export type DocumentPatch = Partial<Pick<DocumentInput, 'title' | 'contentMd' | 'visibility' | 'piiAck'>>;

/** 문서를 찾지 못함 — 라우트에서 404 로 매핑. */
export class DocumentNotFoundError extends Error {
  readonly status = 404;
  constructor(id: string) {
    super(`document not found: ${id}`);
    this.name = 'DocumentNotFoundError';
  }
}

function assertCanModifyDocuments(actor: Actor): void {
  if (actor.role === 'member') throw new PermissionError('role_insufficient');
}

export async function updateDocument(db: Db, actor: Actor, id: string, patch: DocumentPatch): Promise<Document> {
  assertCanModifyDocuments(actor);
  const [before] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
  if (!before) throw new DocumentNotFoundError(id);
  requireAuthorized(actor, { kind: 'document.modify', owner: ownershipOf(before) });

  const title = patch.title ?? before.title;
  const contentMd = patch.contentMd ?? before.contentMd;
  const contentChanged = patch.contentMd !== undefined && patch.contentMd !== before.contentMd;
  const titleChanged = patch.title !== undefined && patch.title !== before.title;

  // 공개 범위를 **넓히는** 것도 검사한다(board → member 등). 본문을 그대로 둔 채 범위만 낮추면 예전에는
  // 검사를 건너뛰어, 회장단 전용으로 확인받은 연락처가 확인 없이 부원 전체의 검색 대상이 됐다
  // (2026-10-17 보안 감사). 확인은 "이 내용을 이 범위에 둔다"는 판단이라 범위가 바뀌면 다시 받는다.
  const widened = patch.visibility !== undefined && VISIBILITY_RANK[patch.visibility] < VISIBILITY_RANK[before.visibility];
  const findings = contentChanged || titleChanged || widened ? detectPii(piiTarget(title, contentMd)) : null;
  if (findings && findings.length > 0 && !patch.piiAck) {
    throw new PiiBlockedError(findings);
  }

  // 제목·본문이 바뀌면 임베딩을 다시 만든다(문맥 접두에 제목이 들어가므로 제목만 바뀌어도 재색인).
  const chunkRows = titleChanged || contentChanged ? await embedChunks(title, contentMd) : null;

  const doc = await db.transaction(async (tx) => {
    const set: Partial<Document> = { updatedBy: actor.userId, updatedAt: new Date() };
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.contentMd !== undefined) set.contentMd = patch.contentMd;
    if (patch.visibility !== undefined) set.visibility = patch.visibility;
    if (findings !== null) set.piiChecked = findings.length > 0;
    const [row] = await tx.update(documents).set(set).where(eq(documents.id, id)).returning();
    if (chunkRows) await writeChunks(tx, id, chunkRows);
    return row!;
  });

  await recordAudit(
    db,
    buildAuditEntry({ actorUserId: actor.userId, action: 'document.update', targetTable: 'documents', targetId: id, before: { title: before.title, visibility: before.visibility }, after: { title: doc.title, visibility: doc.visibility, reindexed: chunkRows !== null } })
  );
  return doc;
}

/**
 * 본문은 그대로 두고 **조각만 다시 만든다**(재색인).
 *
 * 왜 따로 필요한가(2026-08-28): `updateDocument` 는 제목·본문이 **바뀌었을 때만** 재색인한다.
 * 같은 내용으로 저장을 다시 눌러도 아무 일도 일어나지 않는다 — 합리적인 최적화지만, 그 때문에
 * **청킹·임베딩 규칙을 고쳐도 이미 저장된 문서에는 영원히 닿지 않는다.** 실제로 이 자리에서
 * 겪었다: 제목 없는 `##` 구분선을 섹션 경계로 인정하도록 청킹을 고쳤는데, 정작 그 규칙이
 * 필요한 문서는 옛 조각을 그대로 들고 있어 챗봇 답이 하나도 달라지지 않았다.
 *
 * 내용을 바꾸지 않으므로 PII 재검사는 하지 않는다(저장된 본문은 이미 검사를 거친 값이다).
 * 훑어보기가 필요하면 `scripts/sync-rag-docs.ts --audit` 이 따로 한다.
 */
export async function reindexDocument(
  db: Db,
  actor: Actor,
  id: string
): Promise<{ title: string; before: number; after: number }> {
  assertCanModifyDocuments(actor);
  const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
  if (!doc) throw new DocumentNotFoundError(id);
  requireAuthorized(actor, { kind: 'document.modify', owner: ownershipOf(doc) });

  const [beforeRow] = await db.select({ value: count() }).from(docChunks).where(eq(docChunks.documentId, id));
  const before = beforeRow?.value ?? 0;

  const rows = await embedChunks(doc.title, doc.contentMd); // 네트워크 — 트랜잭션 밖에서
  await db.transaction(async (tx) => {
    await writeChunks(tx, id, rows);
  });

  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: actor.userId,
      action: 'document.reindex',
      targetTable: 'documents',
      targetId: id,
      before: { chunks: before },
      after: { chunks: rows.length },
    })
  );
  return { title: doc.title, before, after: rows.length };
}

export async function deleteDocument(db: Db, actor: Actor, id: string): Promise<void> {
  assertCanModifyDocuments(actor);
  const [before] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
  if (!before) throw new DocumentNotFoundError(id);
  requireAuthorized(actor, { kind: 'document.modify', owner: ownershipOf(before) });
  await db.delete(documents).where(eq(documents.id, id)); // doc_chunks 는 FK cascade 로 함께 삭제
  await recordAudit(
    db,
    buildAuditEntry({ actorUserId: actor.userId, action: 'document.delete', targetTable: 'documents', targetId: id, before: { title: before.title } })
  );
}

export interface DocumentRow {
  id: string;
  title: string;
  visibility: Visibility;
  ownerType: string;
  ownerId: string;
  updatedAt: string;
  piiChecked: boolean;
}

/**
 * 관리(편집) 목록 — 편집 권한 스코프로 필터한다(챗봇 검색 스코프와 다름).
 * 회장단·시스템관리자: 전체. 그 외 운영진: 본인 개인 + 소속 팀 문서.
 */
export async function listDocuments(db: Db, actor: Actor): Promise<DocumentRow[]> {
  let where: SQL | undefined;
  if (!isPrivileged(actor.role)) {
    const teamIds = actor.teams.map((t) => t.teamId);
    const conds = [and(eq(documents.ownerType, 'personal'), eq(documents.ownerId, actor.userId))];
    if (teamIds.length) conds.push(and(eq(documents.ownerType, 'team'), inArray(documents.ownerId, teamIds)));
    where = or(...conds);
  }
  // 가이드북 본문은 이 목록에 넣지 않는다 — 관리하는 곳이 `/guidebooks` 로 따로 있고,
  // 여기 섞이면 회장단이 손으로 쓴 문서를 찾기 어려워진다. 챗봇 검색은 둘을 구분하지 않는다.
  const manualOnly = eq(documents.kind, 'manual');
  const rows = await db
    .select()
    .from(documents)
    .where(where ? and(manualOnly, where) : manualOnly)
    .orderBy(desc(documents.updatedAt));
  return rows.map((d) => ({
    id: d.id,
    title: d.title,
    visibility: d.visibility,
    ownerType: d.ownerType,
    ownerId: d.ownerId,
    updatedAt: d.updatedAt.toISOString(),
    piiChecked: d.piiChecked,
  }));
}

export async function getDocument(db: Db, id: string): Promise<Document | null> {
  const [row] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
  return row ?? null;
}

// 등급 정의는 `@/auth/visibility` 로 옮겼다(일정 캘린더가 같은 필터를 쓰면서 정의가 둘이 되면 안 된다).
// 기존 import 경로를 깨지 않도록 여기서 다시 내보낸다.
export { VISIBILITY_RANK, roleVisibilityRank } from '@/auth/visibility';
