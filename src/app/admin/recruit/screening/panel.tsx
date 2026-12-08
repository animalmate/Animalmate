'use client';

import { HelpButton } from '@/components/help-button';
import { isPrivileged, type Role } from '@/auth/permissions';
import { useState, useEffect, useCallback } from 'react';
import { useTeams } from '@/components/use-teams';
import { matchesTeamFilter } from '@/recruit/team-filter';
import type { ApplicantAggregate } from '@/recruit/aggregate';
import { formatPhone } from '@/lib/phone';
import { RecruitNav } from '@/components/recruit-nav';
import { ScreenNotes } from '@/components/screen-notes';
import { EssayBlock } from '@/components/essay-block';
import { AutoGrowTextarea } from '@/components/auto-grow-textarea';
import { Icon } from '@/components/icon';
import { Modal } from '@/components/modal';
import { Toast } from '@/components/toast';
import { ApplicantPickItem, Fact, ProgressMeter, ScorePicker, ScoreRecordList } from '@/components/recruit-scoring';
import {
  Button,
  Card,
  CardSkeleton,
  DangerButton,
  EmptyState,
  Field,
  SecondaryButton,
  SegmentedControl,
  Select,
  StatusMessage,
  TeamOptions,
  ToolbarSelect,
} from '@/components/ui';

export function RecruitScreeningPanel({ role, canEditNotice }: { role: Role; canEditNotice: boolean }) {
  const canManage = isPrivileged(role);
  const [cohorts, setCohorts] = useState<any[]>([]);
  // 기수 목록을 받아오는 동안 셀렉트에 표시한다(빈 드롭다운 = '기수 없음' 오해 방지).
  const [cohortsLoading, setCohortsLoading] = useState(true);
  const [selectedCohortId, setSelectedCohortId] = useState('');
  const { teams, loading: teamsLoading } = useTeams(selectedCohortId);
  const [applicants, setApplicants] = useState<any[]>([]);
  const [scores, setScores] = useState<any[]>([]);
  const [fetching, setFetching] = useState(true);
  // `any` 로 두면 없는 필드를 읽어도 조용히 undefined 가 된다 — 실제로 `docAvg` 오타 때문에
  // 채점을 마친 지원자가 계속 '미채점'으로 보였다. 타입을 붙여 컴파일 단계에서 잡는다.
  const [aggregations, setAggregations] = useState<Record<string, ApplicantAggregate>>({});
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const [selectedApplicantId, setSelectedApplicantId] = useState<string | null>(null);

  // 기본값을 넣어 두면 자기소개서를 안 읽고 저장만 눌러도 그 점수가 기록된다(면접 콘솔의 8.0 과 같은 문제).
  const NO_SCORE = '';
  const [myScore, setMyScore] = useState<string>(NO_SCORE);
  const [myComment, setMyComment] = useState<string>('');
  const [savingScore, setSavingScore] = useState(false);
  const [deletingScore, setDeletingScore] = useState(false);
  const [message, setMessage] = useState('');

  const QUICK_SCORES = ['5.0', '6.0', '6.5', '7.0', '7.5', '8.0', '8.5', '9.0', '9.5', '10.0'];

  const [staffNames, setStaffNames] = useState<Record<string, string>>({});

  const fetchCohorts = useCallback(async () => {
    try {
      const res = await fetch('/api/recruit/cohorts');
      const data = await res.json();
      if (data.cohorts && data.cohorts.length > 0) {
        setCohorts(data.cohorts);
        setSelectedCohortId(data.cohorts[0].id);
      }
    } finally {
      setCohortsLoading(false);
    }
  }, []);

  /**
   * 점수만 다시 받는다. **채점을 저장한 뒤에 달라지는 것은 점수뿐이다** — 지원자 명단과
   * 자기소개서 전문은 그대로다(서류 채점은 상태를 바꾸지 않는다).
   *
   * 예전에는 저장할 때마다 명단까지 통째로 다시 받았다. 203명 기수에서는 한 명 채점할 때마다
   * 자기소개서 전문 한 벌(수백 KB)이 오갔고, 그동안 저장 버튼이 잠겨 있었다 — 채점은 203번
   * 반복하는 일이라 이 왕복이 화면이 느린 이유가 된다.
   */
  const refreshScores = useCallback(async () => {
    const res = await fetch(`/api/recruit/scores?cohortId=${selectedCohortId}`);
    const data = await res.json();
    if (data.scores) {
      setScores(data.scores);
      setAggregations(data.aggregations || {});
    }
    if (data.viewerUserId) setViewerUserId(data.viewerUserId);
  }, [selectedCohortId]);

  const fetchApplicantsAndScores = useCallback(async () => {
    setFetching(true);
    try {
      // 이 화면은 자기소개서 전문을 읽으므로 slim 을 쓰지 않는다. 대신 두 요청을 동시에 보낸다.
      const [appRes, scoreRes] = await Promise.all([
        fetch(`/api/recruit/applicants?cohortId=${selectedCohortId}`),
        fetch(`/api/recruit/scores?cohortId=${selectedCohortId}`),
      ]);
      const [appData, scoreData] = await Promise.all([appRes.json(), scoreRes.json()]);

      if (appData.applicants) {
        setApplicants(appData.applicants);
        // 이미 고른 지원자가 있으면 그대로 둔다. 갱신 함수로 넘겨야 selectedApplicantId 가
        // 이 함수의 의존성에서 빠지고, 지원자를 바꿀 때마다 목록을 다시 받는 일이 없다.
        if (appData.applicants.length > 0) {
          setSelectedApplicantId((prev) => prev || appData.applicants[0].id);
        }
      }
      if (scoreData.scores) {
        setScores(scoreData.scores);
        setAggregations(scoreData.aggregations || {});
      }
      if (scoreData.viewerUserId) setViewerUserId(scoreData.viewerUserId);
    } finally {
      setFetching(false);
    }
  }, [selectedCohortId]);

  useEffect(() => {
    fetchCohorts();
    // 점수 기록에 이름을 붙이기 위한 운영진 명단.
    fetch('/api/recruit/staff')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.staff)) {
          setStaffNames(Object.fromEntries(data.staff.map((s: any) => [s.id, s.name])));
        }
      })
      .catch(() => {});
  }, [fetchCohorts]);

  useEffect(() => {
    setApplicants([]);
    setSelectedApplicantId(null);
    if (selectedCohortId) {
      fetchApplicantsAndScores();
    } else if (!cohortsLoading) {
      setFetching(false);
    }
  }, [selectedCohortId, cohortsLoading, fetchApplicantsAndScores]);

  // 지원자를 바꾸면 내 입력칸을 새로 맞춘다. 초기화가 없으면 앞 지원자에게 쓴 점수·코멘트가
  // 그대로 남아 다음 지원자의 기록으로 저장된다. 이미 채점한 사람은 그 값을 되살린다.
  useEffect(() => {
    if (!selectedApplicantId) return;
    setMessage('');
    const mine = scores.find(
      (s) =>
        s.applicantId === selectedApplicantId &&
        s.stage === 'document' &&
        s.scorerUserId === viewerUserId
    );
    setMyScore(mine ? parseFloat(mine.score).toFixed(1) : NO_SCORE);
    setMyComment(mine?.comment ?? '');
  }, [selectedApplicantId, viewerUserId, scores]);

  // 점수를 고르지 않았으면 저장할 것이 없다. 서버도 빈 값을 400 으로 막지만(규칙 #6),
  // 버튼을 눌러 놓고 오류를 보는 것보다 애초에 못 누르게 하는 편이 덜 헷갈린다.
  const hasScore = myScore.trim() !== '';

  const handleSaveScore = async () => {
    if (!selectedApplicantId || !hasScore) return;
    setSavingScore(true);
    setMessage('');
    try {
      const res = await fetch('/api/recruit/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicantId: selectedApplicantId,
          stage: 'document',
          score: myScore,
          comment: myComment,
        }),
      });

      if (res.ok) {
        setMessage('✅ 서류 심사 점수가 정상 반영되었습니다.');
        await refreshScores();
      } else {
        const data = await res.json();
        setMessage(`❌ 오류: ${data.message || data.error}`);
      }
    } finally {
      setSavingScore(false);
    }
  };

  const [selectedTeam, setSelectedTeam] = useState('ALL');
  const [scoreFilter, setScoreFilter] = useState<'ALL' | 'TODO' | 'DONE'>('ALL');
  const [reassigning, setReassigning] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTeam, setTransferTeam] = useState('');
  const [transferError, setTransferError] = useState('');
  // 이관 완료는 토스트로 알린다. 채점 카드 아래 메시지 줄에 띄우면 이관 버튼(화면 위쪽)에서
  // 한참 떨어져 있어 보이지 않는다.
  const [toast, setToast] = useState('');

  /** 이관에 성공하면 true — 팝업은 성공했을 때만 닫고, 실패 사유는 팝업 안에 남긴다. */
  const handleReassignTeam = async (newTeam: string): Promise<boolean> => {
    if (!selectedApplicantId) return false;
    const id = selectedApplicantId;
    setReassigning(true);
    setTransferError('');
    try {
      const res = await fetch('/api/recruit/applicants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'change_team',
          cohortId: selectedCohortId,
          id,
          assignedTeam: newTeam,
        }),
      });

      if (res.ok) {
        // 목록 전체를 다시 받지 않고 이 사람만 고친다. 다시 받으면 배포 환경에서 왕복이
        // 두 번 더 붙어 팀 하나 바꾸는 데 1.5초씩 걸린다.
        setApplicants((prev) => prev.map((a) => (a.id === id ? { ...a, assignedTeam: newTeam } : a)));
        setToast(`지원자 소속 팀이 '${newTeam}'(으)로 이관되었습니다.`);
        return true;
      }
      const data = await res.json().catch(() => ({}));
      setTransferError(`❌ 팀 이관 실패: ${data.message || data.error || res.status}`);
      return false;
    } catch {
      setTransferError('❌ 팀을 변경하지 못했습니다. 연결을 확인해 주세요.');
      return false;
    } finally {
      setReassigning(false);
    }
  };

  // 목록 배지의 기준은 '내가 채점했는지'다. 이 화면은 운영진 각자가 전원을 채점하는 곳이라
  // 전체 평균만 띄우면 남이 채점한 사람에게도 점수가 찍혀 내가 누구를 남겼는지 알 수 없다.
  const myDocScores: Record<string, number> = {};
  scores.forEach((s) => {
    if (s.stage === 'document' && s.scorerUserId === viewerUserId) {
      myDocScores[s.applicantId] = parseFloat(s.score);
    }
  });

  const teamApplicants = applicants.filter((app) => matchesTeamFilter(app, selectedTeam));
  const filteredApplicants = teamApplicants.filter((app) => {
    if (scoreFilter === 'TODO') return myDocScores[app.id] === undefined;
    if (scoreFilter === 'DONE') return myDocScores[app.id] !== undefined;
    return true;
  });
  // 진행률은 채점 필터와 무관하게 팀 기준으로 센다('내 채점 전'만 보는 동안 0/N 이 되면 안 된다).
  const myScoredCount = teamApplicants.filter((a) => myDocScores[a.id] !== undefined).length;

  const selectedApp = applicants.find((a) => a.id === selectedApplicantId);
  const selectedAppTeam: string = selectedApp ? selectedApp.assignedTeam || selectedApp.wishTeam1 || '' : '';
  const transferSameTeam = !!transferTeam && transferTeam === selectedAppTeam;
  const currentDocScores = scores.filter(
    (s) => s.applicantId === selectedApplicantId && s.stage === 'document'
  );
  const myExistingScore = currentDocScores.find((s) => s.scorerUserId === viewerUserId);

  /**
   * 내가 매긴 서류 점수를 지운다 — 지원자를 잘못 고른 채 저장했을 때의 되돌리기.
   *
   * 면접 콘솔과 같은 이유로 필요하다(07-DECISIONS 143): 낮은 점수로 덮어쓰는 것은 되돌리기가
   * 아니다. 0점은 '0점을 준 것'이라 평균에 그대로 들어가고, 서류 집계의 **채점 인원**에도
   * 계속 잡혀 "3명이 봤다"는 판정이 거짓이 된다.
   * 서버가 scorerUserId 로 좁혀 지우므로 다른 운영진 점수는 이 길로 건드릴 수 없다.
   */
  const handleDeleteMyScore = async () => {
    if (!selectedApplicantId || !myExistingScore) return;
    const who = selectedApp?.name ?? '이 지원자';
    if (
      !confirm(
        `${who} 님에게 매긴 내 서류 점수 ${parseFloat(myExistingScore.score).toFixed(1)}점과 코멘트를 지웁니다. 계속할까요?`
      )
    )
      return;

    setDeletingScore(true);
    setMessage('');
    try {
      const res = await fetch(
        `/api/recruit/scores?applicantId=${encodeURIComponent(selectedApplicantId)}&stage=document`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        setMessage('내 서류 점수를 지웠어요.');
        // 입력칸도 비운다. refreshScores 뒤 useEffect 가 맞춰 주지만, 지운 값이 잠깐이라도 남아
        // 있으면 '안 지워졌나' 싶어 한 번 더 누르게 된다.
        setMyScore(NO_SCORE);
        setMyComment('');
        await refreshScores();
      } else {
        const data = await res.json().catch(() => ({}));
        setMessage(`❌ 오류: ${data.message || data.error}`);
      }
    } finally {
      setDeletingScore(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-bold text-ink-900">1. 서류 심사 (운영진)</h1>
            <HelpButton screen="recruit-screening" />
          </div>
          <p className="mt-1 text-sm text-ink-500">각 팀장단 및 운영진이 지원서와 자기소개서를 검토하고 점수를 부여합니다.</p>
        </div>

        {/* 2. 서류 집계 화면과 같은 툴바 형태로 통일한다. */}
        <div className="flex flex-wrap items-center gap-2">
          <ToolbarSelect label="팀" value={selectedTeam} onChange={(e) => setSelectedTeam(e.target.value)}>
            <option value="ALL">전체</option>
            <TeamOptions teams={teams} loading={teamsLoading} />
          </ToolbarSelect>

          <ToolbarSelect
            label="기수"
            loading={cohortsLoading}
            value={selectedCohortId}
            onChange={(e) => setSelectedCohortId(e.target.value)}
          >
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </ToolbarSelect>
        </div>
      </div>

      <RecruitNav role={role} canEditNotice={canEditNotice} />

      <ScreenNotes
        screen="doc"
        cohortId={selectedCohortId}
        team={selectedTeam}
        title="서류 심사 운영진 공용 메모지"
      />

      {/* 2열 스플릿 레이아웃 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 좌측 지원자 목록 */}
        {/* 우패널을 읽으려고 내리면 목록이 같이 밀려 올라가, 다음 지원자를 고르려면 도로 올라와야 했다
            (33기 203명에서는 그 왕복이 계속된다). 바깥 그리드가 `items-start` 라 sticky 가 그대로 먹는다
            — `items-stretch` 였다면 카드가 늘어나 sticky 가 무효가 된다.
            높이는 고정 px 이 아니라 **뷰포트 기준**이어야 한다. 750px 인 채로 붙이면 낮은 화면에서
            카드 아래가 화면 밖으로 나가 영영 닿지 못한다. 모바일(lg 미만)은 위아래로 쌓이므로 걸지 않는다. */}
        <Card className="flex max-h-[750px] flex-col overflow-hidden p-4 lg:sticky lg:top-20 lg:col-span-4 lg:max-h-[calc(100vh-6rem)]">
          {/* 진척 막대와 채점 필터를 목록 바로 위에 둔다. 필터가 화면 맨 위 툴바에 있으면 목록과
              떨어져 있어 "지금 목록이 걸러진 상태인지"를 놓친다. 50명 규모에서는 아직 안 한 사람만
              남겨 놓고 훑을 수 있어야 하므로 갈래마다 인원을 함께 적는다. */}
          <div className="mb-3 shrink-0 space-y-3 border-b border-ink-100 pb-3">
            <ProgressMeter label="내 서류 채점" done={myScoredCount} total={teamApplicants.length} />
            <SegmentedControl
              ariaLabel="내 채점 여부로 거르기"
              value={scoreFilter}
              onChange={setScoreFilter}
              options={[
                { value: 'ALL', label: '전체', count: teamApplicants.length },
                { value: 'TODO', label: '채점 전', count: teamApplicants.length - myScoredCount },
                { value: 'DONE', label: '채점 완료', count: myScoredCount },
              ]}
            />
          </div>

          <div className={`-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1 ${fetching && applicants.length > 0 ? 'opacity-60 transition-opacity' : ''}`}>
            {fetching && applicants.length === 0 ? (
              <CardSkeleton rows={4} label="지원자 목록 불러오는 중" />
            ) : filteredApplicants.length === 0 ? (
              <EmptyState
                plain
                icon="users"
                title={scoreFilter === 'TODO' ? '남은 지원자가 없어요.' : '조건에 맞는 지원자가 없어요.'}
                description={scoreFilter === 'TODO' ? '선택한 팀의 서류 채점을 모두 마쳤어요.' : undefined}
              />
            ) : (
              filteredApplicants.map((app) => {
                const isSelected = app.id === selectedApplicantId;
                const agg = aggregations[app.id];
                const effectiveTeam = app.assignedTeam || app.wishTeam1 || '팀 미지정';
                const myDocScore = myDocScores[app.id];
                const docAvg = agg?.docScoreAvg;
                return (
                  <ApplicantPickItem
                    key={app.id}
                    name={app.name}
                    team={effectiveTeam}
                    myScore={myDocScore}
                    selected={isSelected}
                    onClick={() => setSelectedApplicantId(app.id)}
                    meta={
                      <>
                        <span className="block truncate">
                          1지망 {app.wishTeam1 || '-'} · 2지망 {app.wishTeam2 || '-'}
                        </span>
                        {/* 내 채점 여부와 전체 평균은 다른 정보다. 평균은 보조로 아래 줄에 둔다. */}
                        <span className="block tabular-nums">
                          {docAvg !== null && docAvg !== undefined
                            ? `전체 평균 ${docAvg}점 · ${agg?.docScorerCount ?? 0}명 채점`
                            : '채점한 운영진 없음'}
                        </span>
                      </>
                    }
                  />
                );
              })
            )}
          </div>
        </Card>

        {/* 우측 지원서 상세 및 심사 패널 */}
        <div className="space-y-6 lg:col-span-8">
          {selectedApp ? (
            <Card className="space-y-6 p-6">
              {/* 지원자 프로필 헤더 */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-2xl font-bold text-ink-900">{selectedApp.name}</h2>
                    <span className="rounded-full bg-cream-100 px-2.5 py-0.5 text-xs font-semibold text-ink-700">
                      {selectedApp.gender || '성별미기재'}
                    </span>
                  </div>
                  {/* 팀 이관은 '배정 = 결정'이라 서버가 회장단만 허용한다(09-RECRUIT-DESIGN §0·§4).
                      이 화면은 운영진도 들어오는 곳이라 권한이 없으면 지금 팀을 보여주기만 한다.
                      이관 컨트롤을 선택칸으로 두면 위쪽 '팀' 필터와 같은 모양이라 필터로 읽힌다 —
                      실행하는 일이라 서류 집계 화면처럼 버튼으로 열고 팝업에서 확정한다. */}
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-blue-50 px-3 py-2 text-[13px] text-blue-700">
                      배정 팀
                      <strong className="font-bold">{selectedAppTeam || '미지정'}</strong>
                    </span>
                    {canManage ? (
                      <SecondaryButton
                        type="button"
                        disabled={reassigning}
                        onClick={() => {
                          setTransferTeam('');
                          setTransferError('');
                          setTransferOpen(true);
                        }}
                      >
                        <Icon name="users" size={15} />
                        팀 이관…
                      </SecondaryButton>
                    ) : (
                      <span className="text-xs text-ink-500">팀 이관은 회장단</span>
                    )}
                  </div>
                </div>

                {/* 가운뎃점으로 이어 붙인 한 줄이면 라벨이 없어 값만 보고는 무엇인지 알기 어렵다 —
                    면접 콘솔과 같은 라벨-값 칸으로 세운다.
                    생년월일: 서류 단계에서도 나이를 보고 판단한다. 표기는 결정 114 로 `YYYY.MM.DD`.
                    인근 역·OT 참가는 기수 설정에서 문항을 끄면 값이 비므로 그때는 칸을 세우지 않는다.
                    OT 는 합격자 첫 모임이라 "못 온다"고 적은 사람은 서류를 볼 때 알고 있어야 한다. */}
                <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5 rounded-2xl bg-cream-25 px-4 py-4 sm:grid-cols-4">
                  <Fact
                    label="학교·학과"
                    value={[selectedApp.school, selectedApp.department].filter(Boolean).join(' ')}
                    className="col-span-2"
                  />
                  <Fact label="생년월일" value={selectedApp.birthDate} />
                  <Fact label="연락처" value={formatPhone(selectedApp.phone)} />
                  <Fact label="이메일" value={selectedApp.email} className="col-span-2" />
                  <Fact label="1지망" value={selectedApp.wishTeam1} />
                  <Fact label="2지망" value={selectedApp.wishTeam2} />
                  {selectedApp.nearStation ? <Fact label="인근 역" value={selectedApp.nearStation} /> : null}
                  {selectedApp.otAttend ? <Fact label="OT 참가" value={selectedApp.otAttend} /> : null}
                </dl>
              </div>

              {/* 자기소개서 내용 */}
              <div className="space-y-4">
                {/* 서류 심사는 전문을 읽는 화면이라 접지 않는다. */}
                <EssayBlock label="1. 자기소개" text={selectedApp.essayIntro} />
                <EssayBlock label="2. 가치관 및 동아리 지원 동기" text={selectedApp.essayValues} />

                {selectedApp.otherActivities && (
                  <div className="space-y-1 rounded-xl border border-ink-200 bg-cream-25 px-4 py-3">
                    <h3 className="text-xs font-bold text-blue-700">대외활동 / 알바 경험</h3>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-900">
                      {selectedApp.otherActivities}
                    </p>
                  </div>
                )}
              </div>

              {/* 내 서류 채점 입력 카드 — 면접 콘솔과 같은 `ScorePicker` 를 쓴다. */}
              <div className="space-y-4 rounded-2xl border-[1.5px] border-blue-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[17px] font-bold text-ink-900">내 서류 점수</h3>
                  <span className="text-[13px] font-medium tabular-nums text-ink-500">0.0 ~ 10.0점 · 0.5 단위</span>
                </div>

                {myExistingScore && (
                  <p className="flex items-center gap-1.5 rounded-xl bg-cream-50 px-3 py-2 text-[13px] font-semibold text-ink-700">
                    <Icon name="info" size={14} className="shrink-0 text-ink-500" />
                    이미 {parseFloat(myExistingScore.score).toFixed(1)}점을 매겼어요 — 저장하면 덮어써요.
                  </p>
                )}

                <ScorePicker
                  inputId="document-score-input"
                  value={myScore}
                  onChange={setMyScore}
                  quickScores={QUICK_SCORES}
                />

                <div className="space-y-2">
                  <Field label="평가 코멘트 (선택 사항)">
                    <AutoGrowTextarea
                      minRows={3}
                      placeholder="지원서의 강점, 우려 사항 또는 질문할 항목을 기록하세요..."
                      value={myComment}
                      onChange={(e) => setMyComment(e.target.value)}
                    />
                  </Field>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="min-w-0 flex-1">
                    {message ? (
                      <StatusMessage text={message} />
                    ) : !hasScore ? (
                      <span className="text-xs text-ink-500">점수를 입력하거나 &lsquo;자주 쓰는 점수&rsquo;에서 골라 주세요.</span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {/* 이미 내가 채점한 지원자에게만 되돌리는 길을 연다. */}
                    {myExistingScore && (
                      <DangerButton
                        type="button"
                        disabled={deletingScore || savingScore}
                        onClick={handleDeleteMyScore}
                      >
                        {deletingScore ? '지우는 중…' : '내 점수 지우기'}
                      </DangerButton>
                    )}
                    <Button type="button" disabled={savingScore || !hasScore} onClick={handleSaveScore}>
                      {savingScore ? '저장 중…' : '서류 점수 저장'}
                    </Button>
                  </div>
                </div>
              </div>

              {/* 타 운영진 채점 기록 */}
              <div className="space-y-2.5">
                <h3 className="text-[13px] font-bold tabular-nums text-ink-700">
                  운영진 서류 채점 기록 <span className="text-blue-700">{currentDocScores.length}</span>건
                </h3>
                <ScoreRecordList
                  emptyText="아직 등록된 서류 채점 기록이 없어요."
                  records={currentDocScores.map((s) => ({
                    id: s.id,
                    score: s.score,
                    scorerName: staffNames[s.scorerUserId] || '이름 미상',
                    isMe: s.scorerUserId === viewerUserId,
                    comment: s.comment,
                    updatedAt: s.updatedAt,
                  }))}
                />
              </div>
            </Card>
          ) : fetching ? (
            <CardSkeleton rows={3} label="지원서 불러오는 중" />
          ) : (
            <EmptyState icon="doc" title="심사할 지원자를 선택해 주세요." description="왼쪽 지원자 목록에서 대상을 고르면 지원서가 여기에 열려요." />
          )}
        </div>
      </div>

      {transferOpen && selectedApp ? (
        <Modal
          title={`${selectedApp.name} 님을 다른 팀으로 옮길까요?`}
          onClose={() => {
            if (!reassigning) setTransferOpen(false);
          }}
          footer={
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" disabled={reassigning} onClick={() => setTransferOpen(false)}>
                취소
              </SecondaryButton>
              <Button
                type="button"
                disabled={reassigning || !transferTeam || transferSameTeam}
                onClick={async () => {
                  if (await handleReassignTeam(transferTeam)) setTransferOpen(false);
                }}
              >
                {reassigning
                  ? '옮기는 중…'
                  : !transferTeam
                    ? '팀을 골라 주세요'
                    : transferSameTeam
                      ? '지금과 같은 팀이에요'
                      : `${transferTeam}(으)로 이관`}
              </Button>
            </div>
          }
        >
          <div className="space-y-3.5 text-sm leading-relaxed text-ink-700">
            <p>
              지금 배정 팀은 <strong className="font-bold text-ink-900">{selectedAppTeam || '미지정'}</strong>이에요.
              배정 팀만 바뀌고, 점수와 진행 상태는 그대로예요.
            </p>
            <Field label="옮길 팀">
              <Select value={transferTeam} onChange={(e) => setTransferTeam(e.target.value)} data-autofocus>
                <option value="">선택</option>
                <TeamOptions teams={teams} loading={teamsLoading} />
              </Select>
            </Field>
            {selectedTeam !== 'ALL' && transferTeam && transferTeam !== selectedTeam ? (
              <StatusMessage
                tone="info"
                text={`지금 팀 필터가 '${selectedTeam}'이라, 옮긴 사람은 왼쪽 목록에서 빠져요. 위 '팀'을 '전체'로 바꾸면 다시 보여요.`}
              />
            ) : null}
            <StatusMessage text={transferError} />
          </div>
        </Modal>
      ) : null}

      <Toast text={toast} durationMs={1000} onDone={() => setToast('')} />
    </div>
  );
}
