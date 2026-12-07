import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ScheduledPost } from './scheduled-posts';

const claimDuePostsMock = vi.fn();
const applyPublishResultMock = vi.fn();
const markUnpublishableMock = vi.fn();
const recordAuditMock = vi.fn();
const getWritableBoardMock = vi.fn();
const renderForPublishMock = vi.fn();

vi.mock('./scheduled-posts', () => ({
  claimDuePosts: (...args: unknown[]) => claimDuePostsMock(...args),
  applyPublishResult: (...args: unknown[]) => applyPublishResultMock(...args),
  markUnpublishable: (...args: unknown[]) => markUnpublishableMock(...args),
}));

vi.mock('@/auth/audit', () => ({
  buildAuditEntry: (e: unknown) => e,
  recordAudit: (...args: unknown[]) => recordAuditMock(...args),
}));

vi.mock('@/boards/service', () => ({
  getWritableBoard: (...args: unknown[]) => getWritableBoardMock(...args),
}));

vi.mock('./final-render', () => ({
  renderForPublish: (...args: unknown[]) => renderForPublishMock(...args),
}));

import { runPublishWorker } from './publish-worker';

type FakeDb = Parameters<typeof runPublishWorker>[0];

function makePost(overrides: Partial<ScheduledPost> = {}): ScheduledPost {
  return {
    id: 'post-1',
    ownerType: 'team',
    ownerId: 'team-1',
    authorUserId: 'user-1',
    boardMenuid: 10,
    eventId: null,
    title: '봉사 공지',
    contentMd: '본문',
    imageUrls: null,
    publishAt: new Date('2026-08-01T10:00:00Z'),
    status: 'publishing',
    cafeArticleUrl: null,
    failReason: null,
    retryCount: 0,
    approvedBy: null,
    createdAt: new Date('2026-07-31T10:00:00Z'),
    updatedAt: new Date('2026-08-01T10:00:00Z'),
    ...overrides,
  };
}

describe('runPublishWorker', () => {
  const fakeDb = {} as unknown as FakeDb;

  beforeEach(() => {
    vi.clearAllMocks();
    getWritableBoardMock.mockResolvedValue({ menuid: 10 });
    renderForPublishMock.mockResolvedValue({ title: '최종 제목', contentMd: '최종 본문', unresolved: [] });
    recordAuditMock.mockResolvedValue(undefined);
  });

  it('실게시 시 accessTokenProvider 가 예외를 던지면 점유된 모든 글을 오류 처리해 publishing 고아를 남기지 않는다', async () => {
    const p1 = makePost({ id: 'p1', title: '첫째' });
    const p2 = makePost({ id: 'p2', title: '둘째', retryCount: 2 });
    claimDuePostsMock.mockResolvedValue([p1, p2]);
    applyPublishResultMock
      .mockResolvedValueOnce({ ...p1, status: 'scheduled', retryCount: 1, failReason: '네이버 토큰 확보 실패: expired' })
      .mockResolvedValueOnce({ ...p2, status: 'failed', retryCount: 3, failReason: '네이버 토큰 확보 실패: expired' });

    const mailer = {
      send: vi.fn().mockResolvedValue(undefined),
      sendOtp: vi.fn().mockResolvedValue(undefined),
    };
    const summary = await runPublishWorker(fakeDb, {
      dryRun: false,
      clubId: '12345',
      accessTokenProvider: async () => {
        throw new Error('token expired');
      },
      alertEmails: async () => ['board@example.com'],
      mailer,
    });

    expect(applyPublishResultMock).toHaveBeenCalledTimes(2);
    expect(applyPublishResultMock).toHaveBeenNthCalledWith(1, fakeDb, p1, {
      kind: 'error',
      reason: '네이버 토큰 확보 실패: token expired',
    });
    expect(applyPublishResultMock).toHaveBeenNthCalledWith(2, fakeDb, p2, {
      kind: 'error',
      reason: '네이버 토큰 확보 실패: token expired',
    });
    expect(summary.processed).toBe(2);
    expect(summary.failed).toBe(2);
    expect(mailer.send).toHaveBeenCalledTimes(1);
    expect(recordAuditMock).toHaveBeenCalledTimes(1);
  });

  it('건별 cafeWrite 가 네트워크 예외를 던져도 해당 글만 실패 반영하고 다음 글을 계속 발행한다', async () => {
    const p1 = makePost({ id: 'p1', title: '실패글' });
    const p2 = makePost({ id: 'p2', title: '성공글' });
    claimDuePostsMock.mockResolvedValue([p1, p2]);
    applyPublishResultMock
      .mockResolvedValueOnce({ ...p1, status: 'scheduled', retryCount: 1, failReason: 'network timeout' })
      .mockResolvedValueOnce({ ...p2, status: 'published', cafeArticleUrl: 'https://cafe.naver.com/2' });

    const summary = await runPublishWorker(fakeDb, {
      dryRun: false,
      delayMs: 0,
      clubId: '12345',
      accessTokenProvider: async () => 'tok',
      cafeWrite: async (post) => {
        if (post.id === 'p1') throw new Error('network timeout');
        return { ok: true, status: 200, articleUrl: 'https://cafe.naver.com/2', raw: {} };
      },
      alertEmails: async () => [],
    });

    expect(summary.processed).toBe(2);
    expect(summary.failed).toBe(1);
    expect(summary.published).toBe(1);
    expect(summary.articleUrls).toEqual(['https://cafe.naver.com/2']);
    expect(applyPublishResultMock).toHaveBeenNthCalledWith(
      1,
      fakeDb,
      p1,
      { kind: 'error', reason: 'network timeout' },
      expect.any(Object)
    );
  });
});
