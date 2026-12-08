'use client';

import { HelpButton } from '@/components/help-button';
import type { Role } from '@/auth/permissions';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Icon } from '@/components/icon';
import { isPrivileged } from '@/auth/permissions';
import { AutoGrowTextarea } from '@/components/auto-grow-textarea';
import { Modal } from '@/components/modal';
import { RecruitNav } from '@/components/recruit-nav';
import { Toast } from '@/components/toast';
import {
  Button,
  Card,
  DangerButton,
  EmptyState,
  Field,
  Input,
  SecondaryButton,
  StatusMessage,
  Textarea,
  ToolbarButton,
  ToolbarSelect,
} from '@/components/ui';
import { DEFAULT_APPLY_FORM, resolveApplyForm, type ApplyFormConfig } from '@/recruit/apply-form';
import { parseCohortDeleteFailure } from '@/recruit/cohort-delete-rules';
import { coercePublicSwitches, isScheduleSwitchLocked } from '@/recruit/public-switch-rules';
import { ApplyFormEditor } from './apply-form-editor';
import { ResultMailCard } from './result-mail-card';

type TabKey = 'status' | 'notice' | 'apply-form' | 'guides';

const TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'status', label: '상태 · 공개 · 메일', icon: 'megaphone' },
  { key: 'notice', label: '공고 · 포스터', icon: 'doc' },
  { key: 'apply-form', label: '지원서 양식', icon: 'edit' },
  { key: 'guides', label: '면접 · 합격 안내', icon: 'calendar' },
];

function serializeDraft(d: {
  noticeContent: string;
  noticeImages: string[];
  congratsMessage: string;
  postPassNotice: string;
  docPassMessage: string;
  interviewNotice: string;
  applyForm: ApplyFormConfig;
  venuesText: string;
  dutyRolesText: string;
}): string {
  return JSON.stringify(d);
}

export function RecruitNoticeEditPanel({ role }: { role: Role }) {
  // 이 화면의 값은 게이트를 통과한 사람이 **전부** 바꾼다(2026-08-25, 결정 141) —
  // 회장단과 공고 편집 권한이 켜진 팀(홍보팀)이 같은 것을 본다.
  // canManage 에 남은 일은 **기수 삭제 버튼 하나**뿐이다. UI 를 감추는 것은 권한이 아니다(규칙 #6).
  const canManage = isPrivileged(role);
  const [activeTab, setActiveTab] = useState<TabKey>('status');
  const [cohorts, setCohorts] = useState<any[]>([]);
  // 기수 목록을 받아오는 동안 셀렉트에 표시한다(빈 드롭다운 = '기수 없음' 오해 방지).
  const [cohortsLoading, setCohortsLoading] = useState(true);
  const [selectedCohortId, setSelectedCohortId] = useState('');
  const [newCohortLabel, setNewCohortLabel] = useState('');
  // 새 기수는 학기에 한 번 만든다 — 늘 펼쳐 둔 입력칸 대신 팝업에서 받는다.
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [cohortError, setCohortError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteNeedsPurge, setDeleteNeedsPurge] = useState(false);
  const selectedCohort = cohorts.find((c) => c.id === selectedCohortId) ?? null;

  const [noticeContent, setNoticeContent] = useState('');
  const [congratsMessage, setCongratsMessage] = useState('');
  const [postPassNotice, setPostPassNotice] = useState('');
  // 서류 합격자가 조회 화면에서 보는 문구 2개. 일시·장소·링크는 배정에서 자동으로 들어간다.
  const [docPassMessage, setDocPassMessage] = useState('');
  const [interviewNotice, setInterviewNotice] = useState('');
  const [isClosed, setIsClosed] = useState(false);
  // 지원자 공개 스위치(면접 일정/링크, 최종 결과). 6번 화면에도 같은 스위치가 있고 같은 API 를 부른다.
  const [schedulePublic, setSchedulePublic] = useState(false);
  const [resultPublic, setResultPublic] = useState(false);
  const [venuesText, setVenuesText] = useState('학생회관 301호\n학생회관 302호');
  // 면접 당일 대기실 업무 이름들(3번 화면 배정표의 열). 서버가 기본값을 채워 내려보낸다.
  const [dutyRolesText, setDutyRolesText] = useState('');
  const [applyForm, setApplyForm] = useState<ApplyFormConfig>(DEFAULT_APPLY_FORM);

  const [saving, setSaving] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [loadedCohortId, setLoadedCohortId] = useState<string | null>(null);
  const [settingsFailed, setSettingsFailed] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [closeError, setCloseError] = useState('');
  const [switchNotice, setSwitchNotice] = useState('');
  // 공개를 켜려 했는데 결과가 정해지지 않은 지원자가 남아 서버가 막았는가 — 정리하러 갈 화면을 함께 띄운다.
  // schedule = 서류 결과 없음(2번 서류 집계), result = 최종 결과 없음(6번 최종 결정).
  const [publishBlocked, setPublishBlocked] = useState<'schedule' | 'result' | null>(null);
  const [toast, setToast] = useState('');
  // 저장하지 않은 변경사항을 잃을 수 있는 동작(기수 전환·되돌리기) 전 확인 모달.
  // 새 기수 생성은 자기 팝업 안에서 같은 경고를 보여 준다.
  const [discardAction, setDiscardAction] = useState<
    | { kind: 'switch'; cohortId: string; label: string }
    | { kind: 'revert' }
    | null
  >(null);

  const [noticeImages, setNoticeImages] = useState<string[]>([]);
  const [removedImages, setRemovedImages] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const loadSeqRef = useRef(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // 보고 있는 탭은 URL 해시(#notice 등)와 맞춘다. 처음 열 때만 읽으면 새로고침은 되지만,
  // 주소창에서 해시만 고치거나 같은 화면의 #링크·뒤로 가기로 해시가 바뀔 때 탭이 따라오지 않는다.
  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace(/^#/, '') as TabKey;
      if (TABS.some((t) => t.key === hash)) setActiveTab(hash);
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    window.addEventListener('popstate', syncFromHash);
    return () => {
      window.removeEventListener('hashchange', syncFromHash);
      window.removeEventListener('popstate', syncFromHash);
    };
  }, []);

  const selectTab = (key: TabKey) => {
    setActiveTab(key);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${key}`);
    }
  };

  const currentSnapshot = useMemo(
    () =>
      serializeDraft({
        noticeContent,
        noticeImages,
        congratsMessage,
        postPassNotice,
        docPassMessage,
        interviewNotice,
        applyForm,
        venuesText,
        dutyRolesText,
      }),
    [
      noticeContent,
      noticeImages,
      congratsMessage,
      postPassNotice,
      docPassMessage,
      interviewNotice,
      applyForm,
      venuesText,
      dutyRolesText,
    ]
  );

  const settingsReady = Boolean(selectedCohortId) && loadedCohortId === selectedCohortId && !settingsFailed;
  const isDirty = settingsReady && savedSnapshot !== '' && currentSnapshot !== savedSnapshot;

  // 저장하지 않은 변경사항이 있으면 탭 닫기·새로고침·다른 메뉴 이동 시 브라우저 경고를 띄운다.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const fetchCohorts = useCallback(async (selectIdOverride?: string) => {
    try {
      const res = await fetch('/api/recruit/cohorts');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCohortError(`❌ 기수 목록 조회 실패 (${res.status}): ${data.message || data.error || '오류'}`);
        return;
      }
      const list = data.cohorts || [];
      setCohorts(list);
      if (list.length > 0) {
        setSelectedCohortId((prev) => {
          const targetId = selectIdOverride || prev;
          const exists = list.some((c: any) => c.id === targetId);
          return exists ? targetId : list[0].id;
        });
      } else {
        setSelectedCohortId('');
      }
    } catch (e) {
      console.error('Failed to fetch cohorts', e);
      setCohortError('❌ 기수 목록을 불러오지 못했어요. 연결을 확인해 주세요.');
    } finally {
      setCohortsLoading(false);
    }
  }, []);

  /** 불러오기에 성공해 화면이 그 기수의 저장된 값으로 맞춰졌으면 true. */
  const fetchNoticeSettings = useCallback(async (): Promise<boolean> => {
    if (!selectedCohortId) return false;
    const seq = ++loadSeqRef.current;
    const targetCohortId = selectedCohortId;
    setSettingsLoading(true);
    setSettingsFailed(false);
    setLoadedCohortId(null);
    setSavedSnapshot('');
    setSaveError('');
    try {
      const res = await fetch(`/api/recruit/notice?cohortId=${targetCohortId}`);
      const data = await res.json().catch(() => ({}));
      if (seq !== loadSeqRef.current) return false;
      if (!res.ok) {
        setSettingsFailed(true);
        setSaveError(`❌ 설정 불러오기 실패 (${res.status}): ${data.message || data.error || '오류'}`);
        return false;
      }
      if (data.cohort) {
        const nextNotice = data.cohort.noticeContent || '';
        const nextImages: string[] = data.cohort.noticeImages || [];
        const nextCongrats = data.cohort.congratsMessage || '';
        const nextPostPass = data.cohort.postPassNotice || '';
        const nextDocPass = data.cohort.docPassMessage || '';
        const nextInterviewNotice = data.cohort.interviewNotice || '';
        const nextApplyForm = resolveApplyForm(data.cohort.applyForm);
        const nextVenues = (data.cohort.venues || ['학생회관 301호', '학생회관 302호']).join('\n');
        const nextDutyRoles = (data.cohort.dutyRoles ?? []).join('\n');

        setNoticeContent(nextNotice);
        setNoticeImages(nextImages);
        setRemovedImages([]);
        setCongratsMessage(nextCongrats);
        setPostPassNotice(nextPostPass);
        setDocPassMessage(nextDocPass);
        setInterviewNotice(nextInterviewNotice);
        setIsClosed(!!data.cohort.isClosed);
        setSchedulePublic(!!data.cohort.schedulePublic);
        setResultPublic(!!data.cohort.resultPublic);
        setApplyForm(nextApplyForm);
        setVenuesText(nextVenues);
        setDutyRolesText(nextDutyRoles);
        setLoadedCohortId(targetCohortId);
        setSavedSnapshot(
          serializeDraft({
            noticeContent: nextNotice,
            noticeImages: nextImages,
            congratsMessage: nextCongrats,
            postPassNotice: nextPostPass,
            docPassMessage: nextDocPass,
            interviewNotice: nextInterviewNotice,
            applyForm: nextApplyForm,
            venuesText: nextVenues,
            dutyRolesText: nextDutyRoles,
          })
        );
        return true;
      } else {
        setSettingsFailed(true);
        setSaveError('❌ 선택된 기수 설정을 찾을 수 없어요.');
        return false;
      }
    } catch {
      if (seq !== loadSeqRef.current) return false;
      setSettingsFailed(true);
      setSaveError('❌ 설정을 불러오지 못했어요. 연결을 확인해 주세요.');
      return false;
    } finally {
      if (seq === loadSeqRef.current) setSettingsLoading(false);
    }
  }, [selectedCohortId]);

  const resetNoticeSettings = useCallback(() => {
    setNoticeContent('');
    setNoticeImages([]);
    setRemovedImages([]);
    setCongratsMessage('');
    setPostPassNotice('');
    setDocPassMessage('');
    setInterviewNotice('');
    setIsClosed(false);
    setSchedulePublic(false);
    setResultPublic(false);
    setApplyForm(DEFAULT_APPLY_FORM);
    setVenuesText('학생회관 301호\n학생회관 302호');
    setDutyRolesText('');
    setLoadedCohortId(null);
    setSettingsFailed(false);
    setSavedSnapshot('');
  }, []);

  useEffect(() => {
    fetchCohorts();
  }, [fetchCohorts]);

  useEffect(() => {
    if (selectedCohortId) {
      fetchNoticeSettings();
    } else {
      resetNoticeSettings();
    }
  }, [selectedCohortId, fetchNoticeSettings, resetNoticeSettings]);

  const applySwitchCohort = (nextId: string) => {
    setSelectedCohortId(nextId);
    setCohortError('');
    setCloseError('');
    setSwitchNotice('');
    setPublishBlocked(null);
    setSaveError('');
  };

  const requestSwitchCohort = (nextId: string) => {
    if (nextId === selectedCohortId) return;
    if (isDirty) {
      const nextLabel = cohorts.find((c) => c.id === nextId)?.label ?? '다른 기수';
      setDiscardAction({ kind: 'switch', cohortId: nextId, label: nextLabel });
      return;
    }
    applySwitchCohort(nextId);
  };

  const openCreateModal = () => {
    setNewCohortLabel('');
    setCreateError('');
    setCreateOpen(true);
  };

  const closeCreateModal = () => {
    if (saving) return;
    setCreateOpen(false);
    setCreateError('');
  };

  // 저장하지 않은 변경사항이 있으면 팝업이 경고를 띄우고 버튼이 "버리고 만들기"가 된다 — 그래서 여기서는 묻지 않는다.
  const handleCreateCohort = async () => {
    if (!newCohortLabel.trim()) {
      setCreateError('❌ 기수 이름을 입력해 주세요 (예: 34기).');
      return;
    }
    setSaving(true);
    setCreateError('');
    setSaveError('');
    try {
      const res = await fetch('/api/recruit/cohorts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: newCohortLabel.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.cohort) {
        setNewCohortLabel('');
        setCreateOpen(false);
        setCohortError('');
        setSelectedCohortId(data.cohort.id);
        await fetchCohorts(data.cohort.id);
        setToast(`모집 기수 [${data.cohort.label}]를 만들고 선택했어요.`);
      } else {
        setCreateError(`❌ 기수 생성 실패 (${res.status}): ${data.message || data.error || '오류가 발생했어요.'}`);
      }
    } catch (err: unknown) {
      const detail = err instanceof Error && err.message ? err.message : '서버 응답을 불러올 수 없어요.';
      setCreateError(`❌ 통신 오류: ${detail}`);
    } finally {
      setSaving(false);
    }
  };

  const openDeleteModal = () => {
    setDeleteError('');
    setDeleteNeedsPurge(false);
    setShowDeleteModal(true);
  };

  const closeDeleteModal = () => {
    if (saving) return;
    setShowDeleteModal(false);
    setDeleteError('');
    setDeleteNeedsPurge(false);
  };

  const handleDeleteCohort = async () => {
    if (!selectedCohortId || !selectedCohort) {
      setDeleteError('❌ 선택된 기수 정보를 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.');
      return;
    }
    setSaving(true);
    setDeleteError('');
    setDeleteNeedsPurge(false);
    try {
      const selectedLabel = selectedCohort.label;
      // 서버가 기수 명칭 재입력을 2단계 확인으로 요구한다(09-RECRUIT-DESIGN §8).
      const res = await fetch(
        `/api/recruit/cohorts/${selectedCohortId}?confirmLabel=${encodeURIComponent(selectedLabel ?? '')}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setToast(`기수 [${selectedLabel}]를 삭제했어요.`);
        setCohortError('');
        setSaveError('');
        setShowDeleteModal(false);
        const remaining = cohorts.filter((c) => c.id !== selectedCohortId);
        setCohorts(remaining);
        setSelectedCohortId(remaining.length > 0 ? remaining[0]!.id : '');
      } else {
        const parsed = parseCohortDeleteFailure(res.status, data);
        setDeleteError(parsed.message);
        setDeleteNeedsPurge(parsed.needsPurge);
      }
    } catch (err: unknown) {
      const detail = err instanceof Error && err.message ? err.message : '서버 응답을 불러올 수 없어요.';
      setDeleteError(`❌ 통신 오류: ${detail}`);
    } finally {
      setSaving(false);
    }
  };

  /** 브라우저에서 긴 변 1200px 로 줄이고 JPEG 로 다시 인코딩한다(업로드·전송량 절약). */
  function downscale(file: File): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read_failed'));
      reader.onload = (event) => {
        const img = new Image();
        img.onerror = () => reject(new Error('decode_failed'));
        img.onload = () => {
          const MAX_WIDTH = 1200;
          let { width, height } = img;
          if (width > MAX_WIDTH) {
            height = Math.round((height * MAX_WIDTH) / width);
            width = MAX_WIDTH;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d')?.drawImage(img, 0, 0, width, height);
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode_failed'))), 'image/jpeg', 0.85);
        };
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    });
  }

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (!selectedCohortId) {
      setSaveError('❌ 먼저 모집 기수를 선택해 주세요.');
      e.target.value = '';
      return;
    }

    setUploadingImage(true);
    setSaveError('');
    try {
      let added = 0;
      for (const file of Array.from(files)) {
        const blob = await downscale(file);
        const fd = new FormData();
        fd.set('cohortId', selectedCohortId);
        fd.set('file', new File([blob], 'poster.jpg', { type: 'image/jpeg' }));

        const res = await fetch('/api/recruit/notice/images', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.url) {
          setNoticeImages((prev) => [...prev, data.url]);
          added += 1;
        } else {
          setSaveError(`❌ 이미지 업로드 실패: ${data.message || data.error}`);
          break;
        }
      }
      if (added > 0) setToast(`포스터 이미지 ${added}장을 첨부했어요. 아래 저장 버튼을 눌러 반영해 주세요.`);
    } catch {
      setSaveError('❌ 이미지를 처리하지 못했어요. 다른 파일로 시도해 주세요.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  // 스토리지 파일 삭제는 "저장"을 누른 뒤 실행한다 — X 만 누르고 저장하지 않은 채 나가도
  // DB 에 아직 남아 있는 공개 포스터 URL 이 깨지지 않게 한다.
  const handleRemoveImage = (indexToRemove: number) => {
    const url = noticeImages[indexToRemove];
    setNoticeImages((prev) => prev.filter((_, idx) => idx !== indexToRemove));
    if (url && url.startsWith('http')) {
      setRemovedImages((prev) => [...prev, url]);
    }
  };

  const handleSaveSettings = async () => {
    if (!selectedCohortId || !settingsReady) {
      setSaveError('❌ 기수 설정을 먼저 불러온 뒤 저장해 주세요.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const venues = venuesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const dutyRoles = dutyRolesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/recruit/notice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohortId: selectedCohortId,
          noticeContent,
          noticeImages,
          applyForm,
          congratsMessage,
          postPassNotice,
          docPassMessage,
          interviewNotice,
          isClosed,
          venues,
          dutyRoles,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const toDelete = removedImages.filter((u) => !noticeImages.includes(u));
        if (toDelete.length > 0) {
          await Promise.allSettled(
            toDelete.map((u) => fetch(`/api/recruit/notice/images?url=${encodeURIComponent(u)}`, { method: 'DELETE' }))
          );
          setRemovedImages([]);
        }
        setSavedSnapshot(currentSnapshot);
        setToast('공고 및 안내 설정을 저장했어요.');
      } else {
        setSaveError(`❌ 저장 실패 (${res.status}): ${data.message || data.error || '알 수 없는 서버 오류'}`);
      }
    } catch (err: any) {
      setSaveError(`❌ 통신 오류: ${err?.message || '서버 응답을 불러올 수 없어요.'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleClosed = async () => {
    if (!selectedCohortId) {
      setCloseError('❌ 모집 기수를 먼저 선택해 주세요.');
      return;
    }
    const nextIsClosed = !isClosed;
    setIsClosed(nextIsClosed);
    setSaving(true);
    setCloseError('');
    try {
      const res = await fetch('/api/recruit/notice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohortId: selectedCohortId,
          isClosed: nextIsClosed,
        }),
      });
      if (res.ok) {
        setToast(`모집 상태를 [${nextIsClosed ? '모집 중단 / 마감' : '모집 진행 중'}]으로 바꿨어요.`);
      } else {
        setIsClosed(!nextIsClosed);
        const data = await res.json().catch(() => ({}));
        setCloseError(`❌ 변경 실패 (${res.status}): ${data.message || data.error || '오류가 발생했어요.'}`);
      }
    } catch (err: any) {
      setIsClosed(!nextIsClosed);
      setCloseError(`❌ 통신 오류: ${err?.message || '서버에 연결할 수 없어요.'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateSwitches = async (wantSchedule: boolean, wantResult: boolean) => {
    if (!selectedCohortId) {
      setSwitchNotice('❌ 모집 기수를 먼저 선택해 주세요.');
      return;
    }
    const { schedulePublic: nextSchedule, resultPublic: nextResult } = coercePublicSwitches({
      schedulePublic: wantSchedule,
      resultPublic: wantResult,
    });
    const alsoTurnedOnSchedule = nextSchedule && !wantSchedule;
    const prev = { schedule: schedulePublic, result: resultPublic };
    setSchedulePublic(nextSchedule);
    setResultPublic(nextResult);
    setSaving(true);
    setSwitchNotice('');
    setPublishBlocked(null);
    try {
      const res = await fetch(`/api/recruit/cohorts/${selectedCohortId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schedulePublic: nextSchedule, resultPublic: nextResult }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (alsoTurnedOnSchedule) {
          setSwitchNotice('✅ 최종 결과를 공개하므로 면접 일정/링크 공개도 함께 켰어요.');
        } else {
          setToast('지원자 공개 설정을 저장했어요.');
        }
      } else {
        setSchedulePublic(prev.schedule);
        setResultPublic(prev.result);
        // 결과가 정해지지 않은 지원자가 남아 있어 서버가 막았다 — 경고와 함께 정리하러 갈 곳을 보여 준다.
        setPublishBlocked(
          data.error === 'undecided_applicants' ? 'schedule' : data.error === 'unfinished_applicants' ? 'result' : null
        );
        setSwitchNotice(`❌ ${data.message || data.error || '공개 설정을 변경하지 못했어요.'}`);
      }
    } catch (err: any) {
      setSchedulePublic(prev.schedule);
      setResultPublic(prev.result);
      setSwitchNotice(`❌ 통신 오류: ${err?.message || '서버에 연결할 수 없어요.'}`);
    } finally {
      setSaving(false);
    }
  };

  const scheduleSwitchLocked = isScheduleSwitchLocked({ schedulePublic, resultPublic });
  const showSaveBar = activeTab !== 'status' || isDirty || settingsFailed;

  return (
    <div className="space-y-5 pb-8">
      {/* 상단 제목 — 공개 공고 페이지로 가는 링크는 아래 기수 바의 `공고 보기` 다. */}
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-[22px] font-bold text-ink-900">0. 모집 공고 및 안내 설정 (회장단·홍보팀)</h1>
          <HelpButton screen="recruit-notice" />
        </div>
        <p className="mt-1 text-sm leading-relaxed text-ink-500">
          {canManage
            ? '기수 생성/삭제, 공개 공고·포스터, 지원서 양식, 마감·공개 스위치와 합격자 안내를 관리합니다.'
            : '기수 생성, 공개 공고·포스터·지원서 양식, 마감·공개 스위치, 합격자 안내까지 맡습니다. 기수 삭제만 회장단이 합니다.'}
        </p>
      </div>

      {/* 이 화면까지 온 사람은 게이트를 통과했으므로 0단계는 항상 열려 있다. */}
      <RecruitNav role={role} canEditNotice />

      {/* 기수 바 — 이 화면에서 가장 자주 확인하는 것은 "지금 어느 기수를 편집 중인가"다.
          무게는 쓰는 횟수 순서로 둔다: 기수 고르기 > 상태 > 새 기수(학기에 한 번).
          되돌릴 수 없는 기수 삭제는 여기 두지 않고 '상태 · 공개 · 메일' 탭 맨 아래에 둔다. */}
      {!cohortsLoading && cohorts.length === 0 ? (
        <div className="space-y-2">
          <EmptyState
            icon="calendar"
            title="아직 모집 기수가 없어요"
            description="첫 기수를 만들면 공고·지원서·면접 안내를 여기서 채울 수 있어요."
            action={
              <Button type="button" onClick={openCreateModal}>
                <Icon name="plus" size={16} />
                첫 모집 기수 만들기
              </Button>
            }
          />
          <StatusMessage text={cohortError} />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-ink-200 bg-white px-3 py-2.5 shadow-card">
            <ToolbarSelect
              label="기수"
              loading={cohortsLoading}
              disabled={saving}
              value={selectedCohortId}
              onChange={(e) => requestSwitchCohort(e.target.value)}
              className="min-w-[7rem] text-[14px] font-semibold"
            >
              {cohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </ToolbarSelect>

            <a
              href="/recruit/notice"
              target="_blank"
              rel="noopener noreferrer"
              title="지원자가 보는 공개 모집 공고 페이지를 새 탭에서 열어요"
              className="inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border-[1.5px] border-blue-300 bg-white px-3 text-[13px] font-semibold text-blue-700 no-underline transition-colors hover:border-blue-400 hover:bg-blue-50 hover:no-underline"
            >
              공고 보기
              <Icon name="external" size={14} className="shrink-0" />
            </a>

            {selectedCohortId && settingsReady ? (
              <div className="flex flex-wrap items-center gap-1.5" aria-label="선택한 기수의 상태">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-bold ${
                    isClosed ? 'bg-coral-100 text-coral-700' : 'bg-success-100 text-success-700'
                  }`}
                >
                  <i className="h-1.5 w-1.5 rounded-full bg-current" />
                  {isClosed ? '모집 마감' : '모집 중'}
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${
                    schedulePublic ? 'bg-blue-50 text-blue-700' : 'bg-ink-100 text-ink-700'
                  }`}
                >
                  {schedulePublic ? '면접 일정 발표됨' : '면접 일정 미발표'}
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${
                    resultPublic ? 'bg-amber-100 text-amber-700' : 'bg-ink-100 text-ink-700'
                  }`}
                >
                  {resultPublic ? '최종 결과 발표됨' : '최종 결과 미발표'}
                </span>
              </div>
            ) : settingsLoading ? (
              <span className="text-[13px] font-medium text-ink-500">기수 설정 불러오는 중…</span>
            ) : null}

            <ToolbarButton type="button" disabled={saving || cohortsLoading} onClick={openCreateModal} className="ml-auto">
              <Icon name="plus" size={15} />새 기수
            </ToolbarButton>
          </div>
          <StatusMessage text={cohortError} />
        </div>
      )}

      {/* 섹션 탭 — 설정을 작업 단위 4개로 나눈다. 누구나 아는 '밑줄 탭' 모양으로 둔다:
          줄 전체에 밑선을 깔아 위 기수 바와 아래 내용을 가르고, 고른 탭만 파란 밑줄·진한 글씨로 표시한다.
          고르지 않은 탭도 손을 올리면 바탕이 바뀌어 누를 수 있는 것임이 드러난다.
          위 기수 바와는 부모의 space-y-5 보다 넓게 띄운다(부모 간격이 mt 를 덮으므로 ! 로 올린다). */}
      <div
        role="tablist"
        aria-label="공고 설정 섹션"
        className="!mt-9 flex gap-x-1 overflow-x-auto border-b-[1.5px] border-ink-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {TABS.map((t, idx) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`notice-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`notice-panel-${t.key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(t.key)}
              onKeyDown={(e) => {
                let nextIdx: number | null = null;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
                else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = TABS.length - 1;
                if (nextIdx !== null) {
                  e.preventDefault();
                  const nextTab = TABS[nextIdx]!;
                  selectTab(nextTab.key);
                  tabRefs.current[nextIdx]?.focus();
                }
              }}
              className={`-mb-[1.5px] inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-t-xl border-b-[3px] px-4 text-sm transition-colors sm:px-5 ${
                active
                  ? 'border-blue-600 font-bold text-blue-700'
                  : 'border-transparent font-semibold text-ink-500 hover:border-ink-300 hover:bg-white/70 hover:text-ink-900'
              }`}
            >
              <Icon name={t.icon} size={16} className={active ? 'text-blue-600' : ''} />
              <span>{t.label}</span>
              {t.key === 'notice' && noticeImages.length > 0 ? (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                    active ? 'bg-blue-100 text-blue-700' : 'bg-cream-100 text-ink-700'
                  }`}
                >
                  {noticeImages.length}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* ── 탭 1: 상태 · 공개 · 메일 (즉시 반영 항목) ───────────────────── */}
      {activeTab === 'status' ? (
        <div role="tabpanel" id="notice-panel-status" aria-labelledby="notice-tab-status" className="space-y-5">
          {/* 모집 마감 스위치 바 */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl font-bold ${
                    isClosed ? 'bg-coral-100 text-coral-700' : 'bg-success-100 text-success-700'
                  }`}
                >
                  <Icon name={isClosed ? 'alert' : 'megaphone'} size={20} />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink-900">
                    <span>현재 모집 상태:</span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        isClosed ? 'bg-coral-100 text-coral-700' : 'bg-success-100 text-success-700'
                      }`}
                    >
                      <i className="h-1.5 w-1.5 rounded-full bg-current" />
                      {settingsLoading ? '불러오는 중…' : isClosed ? '모집 중단 / 마감됨' : '모집 진행 중 (지원 가능)'}
                    </span>
                  </div>
                  <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-500">
                    모집 중단 스위치를 켜면 지원서 작성 페이지 버튼이 즉시 비활성화되고 마감 팝업이 노출돼요.
                  </p>
                </div>
              </div>

              {/* 재개는 앱의 기본 버튼, 중단은 위험 버튼 — 상태 색(빨강·초록)은 왼쪽 표시에만 쓴다. */}
              {isClosed ? (
                <Button type="button" disabled={saving || !settingsReady} onClick={handleToggleClosed}>
                  {saving ? '상태 변경 중…' : '모집 재개하기 (지원서 열기)'}
                </Button>
              ) : (
                <DangerButton
                  type="button"
                  disabled={saving || !settingsReady}
                  onClick={handleToggleClosed}
                  className="h-control px-5 text-sm"
                >
                  {saving ? '상태 변경 중…' : '모집 중단하기 (지원 마감)'}
                </DangerButton>
              )}
            </div>

            <StatusMessage text={closeError} />
          </Card>

          {/* 지원자 공개 스위치 */}
          <Card className="space-y-3">
            <div>
              <h2 className="text-base font-bold text-ink-900">지원자 공개 설정</h2>
              <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-500">
                켜면 지원자가 <strong>/recruit</strong> 조회에서 바로 볼 수 있어요. 끄면 결과를 알 수 없어요.
              </p>
            </div>
            <div className="flex flex-col gap-2 rounded-2xl border border-ink-200 bg-cream-50 px-5 py-3 sm:flex-row sm:items-center sm:gap-6">
              <label
                className={`flex min-h-tap items-center gap-2.5 text-[13px] font-semibold text-ink-900 ${
                  scheduleSwitchLocked || settingsLoading ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
                title={scheduleSwitchLocked ? '최종 합격 결과를 공개하는 동안에는 끌 수 없어요.' : undefined}
              >
                <input
                  type="checkbox"
                  checked={schedulePublic}
                  disabled={saving || !settingsReady || scheduleSwitchLocked}
                  onChange={(e) => handleUpdateSwitches(e.target.checked, resultPublic)}
                  className="h-5 w-5 rounded border-ink-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
                />
                <span>면접 일정/링크 지원자 공개</span>
                {scheduleSwitchLocked ? (
                  <span className="rounded-full bg-cream-200 px-2 py-0.5 text-[11px] font-semibold text-ink-700">
                    결과 공개 중 — 끌 수 없음
                  </span>
                ) : null}
              </label>

              <div className="hidden h-4 w-px bg-ink-200 sm:block" />

              <label
                className={`flex min-h-tap items-center gap-2.5 text-[13px] font-semibold text-ink-900 ${
                  settingsLoading ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={resultPublic}
                  disabled={saving || !settingsReady}
                  onChange={(e) => handleUpdateSwitches(schedulePublic, e.target.checked)}
                  className="h-5 w-5 rounded border-ink-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
                />
                <span>최종 합격 결과 지원자 공개</span>
              </label>
            </div>

            <StatusMessage text={switchNotice} />
            {publishBlocked ? (
              <a
                href={publishBlocked === 'schedule' ? '/admin/recruit/tally' : '/admin/recruit/final'}
                className="inline-flex min-h-tap items-center gap-1.5 text-[13px] font-semibold text-blue-700 hover:underline"
              >
                {publishBlocked === 'schedule' ? '2. 서류 집계·확정에서 결정하기' : '6. 최종 결정·공개에서 정리하기'}
                <Icon name="chevronRight" size={14} />
              </a>
            ) : null}
          </Card>

          {/* 결과 안내 메일 */}
          {selectedCohortId ? (
            <ResultMailCard
              cohortId={selectedCohortId}
              schedulePublic={schedulePublic}
              resultPublic={resultPublic}
            />
          ) : null}

          {/* 되돌릴 수 없는 작업 — 매일 쓰는 기수 바에서 떼어 이 탭 맨 아래에 둔다(6번 화면의 데이터 파기와 같은 자리). */}
          {canManage && selectedCohort ? (
            <Card className="border-coral-300/70 bg-coral-50/30">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-coral-700">기수 삭제</h2>
                  <p className="mt-1 text-xs leading-relaxed text-ink-700">
                    [{selectedCohort.label}] 기수의 공고·포스터·면접 슬롯·대기실 배정 설정을 지워요.{' '}
                    <strong>되돌릴 수 없어요.</strong> 지원자가 남아 있으면 먼저 6. 최종 결정에서 데이터를 파기해야 해요.
                  </p>
                </div>
                <DangerButton type="button" disabled={saving} onClick={openDeleteModal} className="whitespace-nowrap">
                  기수 삭제
                </DangerButton>
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* ── 탭 2: 공고 · 포스터 ────────────────────────────────────────── */}
      {activeTab === 'notice' ? (
        <div role="tabpanel" id="notice-panel-notice" aria-labelledby="notice-tab-notice">
        <Card className={`space-y-6 transition-opacity ${settingsLoading ? 'opacity-60' : ''}`}>
          <div className="border-b border-ink-100 pb-3">
            <h2 className="text-base font-bold text-ink-900">공개 모집 공고 내용 및 포스터 이미지</h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-500">
              공개 공고 페이지(<strong>/recruit/notice</strong>)에 그대로 노출되는 본문과 포스터예요.
            </p>
          </div>

          <Field label="모집 공고 상세 안내글" hint="공개 공고 페이지(/recruit/notice)에 표시될 전체 안내글이에요.">
            <AutoGrowTextarea
              minRows={10}
              className="text-sm"
              placeholder="[동아리 신입 부원 모집 안내]&#10;안녕하세요, 유기동물 봉사 동아리 애니멀메이트입니다..."
              value={noticeContent}
              onChange={(e) => setNoticeContent(e.target.value)}
            />
          </Field>

          <div className="space-y-3 border-t border-ink-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="block text-sm font-semibold text-ink-900">모집 포스터 및 안내 이미지 첨부</span>
                <p className="text-[13px] text-ink-500">
                  컴퓨터에서 포스터 이미지 파일(PNG, JPG, WEBP)을 선택해 바로 첨부할 수 있어요.
                </p>
              </div>

              <label
                className={`inline-flex min-h-tap items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white shadow-card transition-colors ${
                  uploadingImage || !selectedCohortId
                    ? 'cursor-not-allowed bg-ink-300'
                    : 'cursor-pointer bg-blue-600 hover:bg-blue-700 active:bg-blue-800'
                }`}
              >
                <Icon name="plus" size={16} />
                <span>{uploadingImage ? '올리는 중…' : '이미지 파일 추가'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={uploadingImage || !selectedCohortId}
                  onChange={handleImageFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {noticeImages.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
                {noticeImages.map((imgUrl, idx) => (
                  <div
                    key={idx}
                    className="group relative overflow-hidden rounded-xl border border-ink-200 bg-cream-50 shadow-card"
                  >
                    <img src={imgUrl} alt={`첨부 이미지 ${idx + 1}`} className="h-36 w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => handleRemoveImage(idx)}
                      aria-label={`첨부 이미지 ${idx + 1} 삭제`}
                      className="absolute right-1.5 top-1.5 inline-flex h-8 items-center gap-1 rounded-lg bg-ink-900/85 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-coral-600"
                    >
                      <Icon name="x" size={12} />
                      <span>삭제</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-ink-200 bg-cream-25 p-6 text-center text-[13px] text-ink-500">
                첨부된 포스터 이미지가 없어요. 위 &lsquo;이미지 파일 추가&rsquo; 버튼을 눌러 이미지 파일(JPG, PNG, WEBP)을 선택해 주세요.
              </div>
            )}
          </div>
        </Card>
        </div>
      ) : null}

      {/* ── 탭 3: 지원서 양식 ──────────────────────────────────────────── */}
      {activeTab === 'apply-form' ? (
        <div role="tabpanel" id="notice-panel-apply-form" aria-labelledby="notice-tab-apply-form">
        <Card className={`space-y-4 transition-opacity ${settingsLoading ? 'opacity-60' : ''}`}>
          <div className="border-b border-ink-100 pb-3">
            <h2 className="text-base font-bold text-ink-900">지원서 양식 설정</h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-500">
              공개 지원서(<strong>/recruit/apply</strong>)의 문항 문구·안내·선택지·필수 여부를 편집해요.
            </p>
          </div>
          <ApplyFormEditor value={applyForm} onChange={setApplyForm} />
        </Card>
        </div>
      ) : null}

      {/* ── 탭 4: 면접 · 합격 안내 ────────────────────────────────────── */}
      {activeTab === 'guides' ? (
        <div
          role="tabpanel"
          id="notice-panel-guides"
          aria-labelledby="notice-tab-guides"
          className={`space-y-5 transition-opacity ${settingsLoading ? 'opacity-60' : ''}`}
        >
          <Card className="space-y-5">
            <div className="border-b border-ink-100 pb-3">
              <h2 className="text-base font-bold text-ink-900">면접 운영 프리셋</h2>
              <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-500">
                3번 면접 배정 화면에서 선택하는 면접 장소와 대기실 업무 목록이에요.
              </p>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <Field
                label="대면 면접 장소 후보 (줄바꿈 구분)"
                hint="면접 배정 시 클릭 한 번으로 선택 가능한 장소 프리셋이에요. (최대 2~3곳)"
              >
                <Textarea
                  rows={4}
                  className="text-sm"
                  placeholder="학생회관 301호&#10;학생회관 302호"
                  value={venuesText}
                  onChange={(e) => setVenuesText(e.target.value)}
                />
              </Field>

              <Field
                label="면접 당일 대기실 업무 (줄바꿈 구분)"
                hint="명단 체크·안내·인솔 자리예요. 이름을 지우면 그 업무의 배정도 함께 지워져요."
              >
                <Textarea
                  rows={4}
                  className="text-sm"
                  placeholder="면접자 명단 체크&#10;대기실 안내&#10;면접장 인솔a&#10;면접장 인솔b"
                  value={dutyRolesText}
                  onChange={(e) => setDutyRolesText(e.target.value)}
                />
              </Field>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="border-b border-ink-100 pb-3">
              <h2 className="text-base font-bold text-ink-900">서류 합격자 면접 안내</h2>
              <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-500">
                <strong>면접 일정/링크 지원자 공개</strong>를 켜면 서류 합격자에게 보이는 문구예요.
                면접 일시·장소·링크는 면접 배정 화면의 값이 자동으로 함께 표시돼요.
              </p>
            </div>

            <Field
              label="서류 합격 안내 멘트"
              hint="비워 두면 '서류 심사에 합격하셨습니다. 아래 면접 안내를 확인해 주세요.'가 나가요."
            >
              <Input
                type="text"
                placeholder="서류 심사에 합격하셨습니다. 아래 면접 안내를 확인해 주세요."
                value={docPassMessage}
                onChange={(e) => setDocPassMessage(e.target.value)}
              />
            </Field>

            <Field
              label="면접 안내 사항 (준비물, 복장, 문의처 등)"
              hint="일시·장소·링크 밖에 지원자가 알아야 할 것. 비워 두면 이 칸이 나오지 않아요."
            >
              <Textarea
                rows={4}
                className="text-sm"
                placeholder="1. 면접 10분 전까지 학생회관 3층 대기실로 와 주세요.&#10;2. 복장은 자유입니다.&#10;3. 일정 변경이 필요하면 운영진 메일로 알려 주세요."
                value={interviewNotice}
                onChange={(e) => setInterviewNotice(e.target.value)}
              />
            </Field>
          </Card>

          <Card className="space-y-4">
            <div className="border-b border-ink-100 pb-3">
              <h2 className="text-base font-bold text-ink-900">최종 합격자 축하 멘트 및 합격 후 안내</h2>
            </div>

            <Field label="최종 합격 축하 멘트" hint="합격자가 결과 조회 시 표시되는 축하 멘트예요.">
              <Input
                type="text"
                placeholder="축하합니다! 애니멀메이트 33기 신입 부원으로 최종 합격하셨습니다."
                value={congratsMessage}
                onChange={(e) => setCongratsMessage(e.target.value)}
              />
            </Field>

            <Field label="합격 후 안내 사항 (단톡방 링크, 첫 모임 날짜 등)" hint="합격자에게 노출될 입부 안내 사항이에요.">
              <Textarea
                rows={4}
                className="text-sm"
                placeholder="1. 신입 부원 카카오톡 단톡방 입장 링크: https://open.kakao.com/...&#10;2. 신입 OT 일정: 8월 10일(토) 15시 학생회관 대강당"
                value={postPassNotice}
                onChange={(e) => setPostPassNotice(e.target.value)}
              />
            </Field>
          </Card>
        </div>
      ) : null}

      {/* 하단 고정 저장 바 — 어느 탭에서든 스크롤 끝까지 내리지 않고 바로 저장 */}
      {showSaveBar ? (
        <div className="sticky bottom-4 z-30">
          <div
            className={`space-y-2.5 rounded-2xl border bg-white/95 px-4 py-3 shadow-raised backdrop-blur-md transition-colors sm:px-5 ${
              settingsFailed
                ? 'border-coral-300 ring-1 ring-coral-100'
                : isDirty
                  ? 'border-amber-300 ring-1 ring-amber-100'
                  : 'border-ink-200'
            }`}
          >
            {saveError ? <StatusMessage text={saveError} /> : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2 text-[13px]">
                {settingsFailed ? (
                  <span className="font-semibold text-coral-700">
                    설정을 불러오지 못해 저장이 잠겼어요. 다시 불러온 뒤 수정해 주세요.
                  </span>
                ) : settingsLoading ? (
                  <span className="text-ink-500">기수 설정을 불러오고 있어요…</span>
                ) : isDirty ? (
                  <>
                    <i className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
                    <span className="font-semibold text-ink-900">
                      {selectedCohort ? `[${selectedCohort.label}] ` : ''}저장하지 않은 변경사항이 있어요
                    </span>
                  </>
                ) : (
                  <span className="text-ink-500">
                    {selectedCohort
                      ? `[${selectedCohort.label}] 공고·지원서·안내 설정이 모두 저장된 상태예요.`
                      : '먼저 모집 기수를 선택해 주세요.'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {settingsFailed ? (
                  <SecondaryButton type="button" disabled={settingsLoading} onClick={() => void fetchNoticeSettings()}>
                    다시 불러오기
                  </SecondaryButton>
                ) : isDirty ? (
                  <SecondaryButton
                    type="button"
                    disabled={saving || settingsLoading}
                    onClick={() => setDiscardAction({ kind: 'revert' })}
                  >
                    되돌리기
                  </SecondaryButton>
                ) : null}
                <Button
                  type="button"
                  disabled={saving || !settingsReady}
                  onClick={handleSaveSettings}
                  className="px-6"
                >
                  {saving ? '저장 중…' : '공고 및 안내 설정 저장'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 저장하지 않은 변경사항 이탈/되돌리기 확인 모달 */}
      {discardAction ? (
        <Modal
          title={discardAction.kind === 'revert' ? '변경사항을 모두 되돌릴까요?' : '저장하지 않은 변경사항이 있어요'}
          onClose={() => setDiscardAction(null)}
          footer={
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setDiscardAction(null)}>
                계속 편집
              </SecondaryButton>
              <DangerButton
                type="button"
                onClick={() => {
                  const action = discardAction;
                  setDiscardAction(null);
                  if (action.kind === 'revert') {
                    // 다시 불러오기가 끝난 뒤에 알린다 — 실패하면 저장 바가 실패를 알린다.
                    void fetchNoticeSettings().then((ok) => {
                      if (ok) setToast('저장된 설정으로 되돌렸어요.');
                    });
                  } else {
                    applySwitchCohort(action.cohortId);
                  }
                }}
              >
                {discardAction.kind === 'revert' ? '변경사항 버리고 되돌리기' : `버리고 [${discardAction.label}]로 이동`}
              </DangerButton>
            </div>
          }
        >
          <p className="text-sm leading-relaxed text-ink-700">
            {discardAction.kind === 'revert'
              ? '공고·포스터, 지원서 양식, 면접·합격 안내 탭에서 수정한 저장 전 내용이 모두 원래 상태로 돌아가요.'
              : `현재 기수(${selectedCohort?.label ?? ''})에서 저장하지 않은 변경사항이 사라지고 [${discardAction.label}] 설정을 불러와요.`}
          </p>
        </Modal>
      ) : null}

      {/* 새 기수 만들기 — 저장하지 않은 변경사항이 있으면 여기서 함께 알리고, 버튼이 "버리고 만들기"가 된다. */}
      {createOpen ? (
        <Modal
          title="새 모집 기수 만들기"
          onClose={closeCreateModal}
          footer={
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" disabled={saving} onClick={closeCreateModal}>
                취소
              </SecondaryButton>
              {isDirty ? (
                <DangerButton type="submit" form="create-cohort-form" disabled={saving || !newCohortLabel.trim()}>
                  {saving ? '만드는 중…' : '변경사항 버리고 만들기'}
                </DangerButton>
              ) : (
                <Button type="submit" form="create-cohort-form" disabled={saving || !newCohortLabel.trim()}>
                  {saving ? '만드는 중…' : '만들기'}
                </Button>
              )}
            </div>
          }
        >
          <form
            id="create-cohort-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateCohort();
            }}
            className="space-y-3"
          >
            <Field label="기수 이름" required hint="만들면 바로 이 기수로 바뀌고, 공고·지원서·안내를 새로 채울 수 있어요.">
              <Input
                data-autofocus
                value={newCohortLabel}
                onChange={(e) => setNewCohortLabel(e.target.value)}
                placeholder="예: 34기"
                maxLength={100}
                autoComplete="off"
              />
            </Field>
            {isDirty ? (
              <StatusMessage
                tone="warning"
                text={`지금 기수(${selectedCohort?.label ?? ''})에 저장하지 않은 변경사항이 있어요. 새 기수를 만들면 사라져요.`}
              />
            ) : null}
            <StatusMessage text={createError} />
          </form>
        </Modal>
      ) : null}

      {/* 기수 삭제 경고 모달 */}
      {showDeleteModal ? (
        <Modal
          title="정말 이 기수를 삭제하시겠습니까?"
          onClose={closeDeleteModal}
          footer={
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" disabled={saving} onClick={closeDeleteModal}>
                취소
              </SecondaryButton>
              <DangerButton type="button" disabled={saving} onClick={handleDeleteCohort}>
                {saving ? '삭제 중…' : '네, 정말 삭제합니다'}
              </DangerButton>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <Icon name="alert" size={22} className="mt-0.5 shrink-0 text-coral-600" />
              <p className="text-sm leading-relaxed text-ink-700">
                선택하신 <strong className="font-bold text-ink-900">[{selectedCohort?.label}]</strong> 기수의 모집 공고·포스터·면접 슬롯·대기실 배정 설정이 영구적으로 삭제됩니다. 지원자가 1명이라도 남아 있는 기수는 삭제할 수 없으며, 먼저 데이터 폐기를 진행해야 합니다.
              </p>
            </div>
            {deleteError ? <StatusMessage text={deleteError} /> : null}
            {deleteNeedsPurge ? (
              <div className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-ink-700">
                <p>
                  익명 집계(archived_stats) 보존을 위해 지원자가 남은 기수는 바로 삭제할 수 없습니다.{' '}
                  <strong>6. 최종 결정</strong> 화면에서 지원자 데이터 파기를 완료한 뒤 다시 삭제해 주세요.
                </p>
                {/* <Link> 가 아니라 <a> — 클라이언트 이동은 beforeunload 를 거치지 않아 저장 안 한 변경이 경고 없이 사라진다. */}
                <a
                  href="/admin/recruit/final"
                  className="inline-flex items-center gap-1 font-bold text-amber-700 underline hover:text-ink-900"
                >
                  6. 최종 결정에서 지원자 데이터 파기하기 →
                </a>
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}

      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
