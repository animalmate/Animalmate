'use client';

import { HelpButton } from '@/components/help-button';
import type { Role } from '@/auth/permissions';
import React, { useState, useEffect, useCallback } from 'react';
import { Icon } from '@/components/icon';
import { suggestNextPanelName } from '@/recruit/display';
import { StepHeading, AssignProgress } from './step-heading';
import { timeAxisOf } from '@/recruit/timetable';
import { kstToday } from '@/lib/kst-date';
import type { DutyRow } from '@/recruit/duty-rules';
import { isPrivileged } from '@/auth/permissions';
import { TimetableModal } from './timetable-modal';
import { PasteImportModal } from './paste-import';
import { AssignBoard } from './assign-board';
import type { InterviewerRef } from '@/recruit/slot-interviewers';
import { DutyRoster } from './duty-roster';
import { RecruitNav } from '@/components/recruit-nav';
import { ScreenNotes } from '@/components/screen-notes';
import { StaffTimetableButton } from '@/components/staff-timetable-button';
import { useTeams } from '@/components/use-teams';
import { Toast } from '@/components/toast';
import { Button, Card, CardSkeleton, Field, Input, SecondaryButton, Select, StatusMessage, TeamOptions, ToolbarSelect } from '@/components/ui';

export function RecruitInterviewAssignPanel({ role }: { role: Role }) {
  const [cohorts, setCohorts] = useState<any[]>([]);
  // 기수 목록을 받아오는 동안 셀렉트에 표시한다(빈 드롭다운 = '기수 없음' 오해 방지).
  const [cohortsLoading, setCohortsLoading] = useState(true);
  const [selectedCohortId, setSelectedCohortId] = useState('');
  // 배정도 팀 단위로 한다 — 팀별 메모지도 이 필터를 따라간다.
  const { teams, loading: teamsLoading } = useTeams(selectedCohortId);
  const [selectedTeam, setSelectedTeam] = useState('ALL');
  const [slots, setSlots] = useState<any[]>([]);
  const [applicants, setApplicants] = useState<any[]>([]);
  const [staffMembers, setStaffMembers] = useState<any[]>([]);
  const [slotInterviewersMap, setSlotInterviewersMap] = useState<Record<string, any[]>>({});
  // 기수마다 다른 값이라 코드에 기본값을 두지 않는다. 예전엔 '학생회관 301호'가 박혀 있어서
  // 불러오기 전까지 어느 기수를 열든 남의 장소가 진짜 설정처럼 보였다.
  const [venuePresets, setVenuePresets] = useState<string[]>([]);
  const [venuesLoading, setVenuesLoading] = useState(true);

  // 조 만들기 입력 폼 (10분 단위 시각 선택)
  const [panelName, setPanelName] = useState('A조');
  // 기본값은 오늘(KST). 예전에는 '2026-08-01' 이 박혀 있어서, 다음 기수부터는 달력을 1년씩 넘겨야 했다.
  const [slotDate, setSlotDate] = useState(() => kstToday());
  const [slotTime, setSlotTime] = useState('14:00');
  const [slotEndTime, setSlotEndTime] = useState('18:00');
  const [slotDuration, setSlotDuration] = useState('20');
  const [isRemote, setIsRemote] = useState(false);
  const [selectedVenue, setSelectedVenue] = useState('');
  const [slotLink, setSlotLink] = useState('');

  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [message, setMessage] = useState('');
  const [toast, setToast] = useState('');
  const [showTimetable, setShowTimetable] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  // 조 만들기 폼의 접힘. null = 사람이 아직 손대지 않음 → 조가 하나도 없을 때만 저절로 펼친다.
  const [createOpen, setCreateOpen] = useState<boolean | null>(null);
  // 되돌리기 더미. 엑셀에는 Ctrl+Z 가 있는데 화면에는 없어서, 수십 명을 잘못 옮기면
  // 한 명씩 되짚어야 했다. 앞자리만 들고 있으면 되돌리기는 같은 일괄 배정 한 번이다.
  const [undoStack, setUndoStack] = useState<
    { label: string; before: { applicantId: string; slotId: string | null }[] }[]
  >([]);
  // 대기실 표는 별도 컴포넌트가 불러온다. 시간표 팝업이 같은 값을 쓰도록 위로 올려 받는다.
  const [dutyRoles, setDutyRoles] = useState<string[]>([]);
  const [dutyRows, setDutyRows] = useState<DutyRow[]>([]);

  // 10분 단위 시각 리스트 생성 (09:00 ~ 21:50)
  const timeOptions: string[] = [];
  for (let h = 9; h <= 21; h++) {
    const hh = String(h).padStart(2, '0');
    for (let m = 0; m < 60; m += 10) {
      const mm = String(m).padStart(2, '0');
      timeOptions.push(`${hh}:${mm}`);
    }
  }

  useEffect(() => {
    fetchCohorts();
    fetchStaffMembers();
  }, []);

  const fetchCohorts = async () => {
    try {
      const res = await fetch('/api/recruit/cohorts');
      const data = await res.json();
      if (data.cohorts && data.cohorts.length > 0) {
        setCohorts(data.cohorts);
        setSelectedCohortId(data.cohorts[0].id);
      } else {
        setFetching(false);
      }
    } finally {
      setCohortsLoading(false);
    }
  };

  const fetchStaffMembers = async () => {
    try {
      const res = await fetch('/api/recruit/staff');
      const data = await res.json();
      if (data.staff) setStaffMembers(data.staff);
    } catch {
      // ignore
    }
  };

  const fetchCohortNoticeSettings = useCallback(async () => {
    setVenuesLoading(true);
    // 기수를 바꾸는 동안 앞 기수의 장소가 남아 있으면 그대로 슬롯을 만들 수 있다.
    setVenuePresets([]);
    setSelectedVenue('');
    try {
      const res = await fetch(`/api/recruit/notice?cohortId=${selectedCohortId}`);
      const data = await res.json();
      const venues: string[] = Array.isArray(data.cohort?.venues) ? data.cohort.venues : [];
      setVenuePresets(venues);
      setSelectedVenue(venues[0] ?? '');
    } catch {
      // 실패해도 빈 목록으로 둔다 — 없는 장소를 있는 것처럼 보여주지 않는다.
    } finally {
      setVenuesLoading(false);
    }
  }, [selectedCohortId]);

  const fetchSlotsAndApplicants = useCallback(async () => {
    setFetching(true);
    try {
      // 예전엔 슬롯 → 면접관 → 지원자를 차례로 기다렸다(왕복 3번). 슬롯 응답이 면접관까지 담아 오고
      // 지원자는 동시에 받으므로 왕복 1번이면 된다. 자기소개서는 이 화면에서 안 쓰니 slim 으로 받는다.
      const [slotRes, appRes] = await Promise.all([
        fetch(`/api/recruit/slots?cohortId=${selectedCohortId}`),
        fetch(`/api/recruit/applicants?cohortId=${selectedCohortId}&slim=1`),
      ]);
      const [slotData, appData] = await Promise.all([slotRes.json(), appRes.json()]);

      if (slotData.slots) {
        setSlots(slotData.slots);
        setSlotInterviewersMap(slotData.interviewersMap ?? {});
      }
      if (appData.applicants) {
        const passed = appData.applicants.filter((a: any) =>
          ['doc_pass', 'interview_done', 'interview_noshow', 'final_pass'].includes(a.status)
        );
        setApplicants(passed);
      }
    } catch {
      setMessage('❌ 면접 배정 데이터를 불러오지 못했습니다. 새로고침해 주세요.');
    } finally {
      setFetching(false);
    }
  }, [selectedCohortId]);

  useEffect(() => {
    if (selectedCohortId) {
      fetchSlotsAndApplicants();
      fetchCohortNoticeSettings();
    }
  }, [selectedCohortId, fetchSlotsAndApplicants, fetchCohortNoticeSettings]);

  const handleCreatePanel = async () => {
    if (!slotDate || !slotTime) return;
    if (!panelName.trim()) {
      setMessage('❌ 조 이름을 입력해 주세요(예: A조).');
      return;
    }
    // 대면인데 장소가 비면 장소 없는 슬롯이 만들어진다 — 지원자에게 어디로 오라고 안내할 수 없다.
    if (!isRemote && !selectedVenue) {
      setMessage('❌ 면접 장소를 먼저 0. 공고 설정에서 등록해 주세요.');
      return;
    }
    if (plannedSlotCount <= 0) {
      setMessage('❌ 종료 시각이 시작 시각보다 늦어야 합니다.');
      return;
    }
    // 같은 이름의 조가 이미 있으면 시간대가 뒤섞인다 — 두 번 누른 사고를 여기서 잡는다.
    if (existingPanels.includes(panelName.trim())) {
      setMessage(`❌ "${panelName.trim()}" 은(는) 이미 있습니다. 다른 이름을 쓰거나 기존 조를 지우고 다시 만드세요.`);
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const res = await fetch('/api/recruit/slots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohortId: selectedCohortId,
          panel: panelName.trim(),
          startsAt: new Date(`${slotDate}T${slotTime}:00`).toISOString(),
          until: new Date(`${slotDate}T${slotEndTime}:00`).toISOString(),
          durationMin: parseInt(slotDuration, 10),
          venue: isRemote ? '비대면 (온라인 화상)' : selectedVenue,
          isRemote,
          link: isRemote ? slotLink : null,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.slots)) {
        // 만든 슬롯을 응답에서 바로 받아 끼워 넣는다 — 전체를 다시 불러올 이유가 없다.
        setSlots((prev) =>
          [...prev, ...data.slots].sort(
            (a, b) =>
              new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() ||
              String(a.panel ?? '').localeCompare(String(b.panel ?? ''))
          )
        );
        setMessage('');
        setToast(`${panelName.trim()} (${data.slots.length}칸)을 만들었어요.`);
        // 다음 조 이름을 미리 채워 둔다 — 안 그러면 두 번째 조를 만들 때마다 지우고 다시 써야 하고,
        // 그대로 누르면 "이미 있는 이름"에서 막힌다.
        setPanelName(suggestNextPanelName([...existingPanels, panelName.trim()]));
        setSlotLink('');
      } else {
        setMessage(`❌ 조 생성 실패: ${data.message || data.error || res.status}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSlot = async (id: string) => {
    // 슬롯을 지우면 거기 배정된 지원자의 배정이 조용히 풀린다(slot_id → null).
    // 몇 명이 풀리는지 알려주지 않으면, 배정을 다 해놓고 슬롯 하나 지웠다가
    // 누가 그 시간이었는지도 모른 채 처음부터 다시 배정해야 한다.
    const slot = slots.find((s) => s.id === id);
    const assigned = applicants.filter((a) => a.slotId === id);
    const when = slot
      ? new Date(slot.startsAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' })
      : '이 슬롯';
    const warn =
      assigned.length > 0
        ? `${when} 슬롯을 삭제합니다.\n\n배정된 지원자 ${assigned.length}명(${assigned
            .map((a) => a.name)
            .join(', ')})의 면접 시간 배정이 함께 해제됩니다. 되돌리려면 한 명씩 다시 배정해야 합니다.\n\n삭제할까요?`
        : `${when} 슬롯을 삭제합니다. 배정된 지원자는 없습니다.\n\n삭제할까요?`;
    if (!confirm(warn)) return;

    const res = await fetch(`/api/recruit/slots?id=${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMessage(`❌ 슬롯 삭제 실패: ${data.message || data.error || res.status}`);
      return;
    }
    // 서버에서 지워졌으니 화면에서도 바로 뺀다. 배정됐던 지원자는 slot_id 가 null 이 된다(set null).
    setSlots((prev) => prev.filter((s) => s.id !== id));
    setSlotInterviewersMap((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setApplicants((prev) => prev.map((a) => (a.slotId === id ? { ...a, slotId: null } : a)));
    setMessage('');
    setToast(
      assigned.length > 0
        ? `슬롯을 삭제하고 지원자 ${assigned.length}명의 배정을 해제했어요.`
        : '슬롯을 삭제했어요.'
    );
  };

  /**
   * 여러 명을 한 번에 배정한다(보드에서 고른 사람들 / 붙여넣은 표 한 장).
   *
   * 한 명씩 `handleAssignSlot` 을 돌리지 않는 이유: 70명이면 요청이 70번이고, 중간에 끊기면
   * 절반만 들어간 채로 끝나 어디까지 됐는지 아무도 모른다. 서버에서 한 문장으로 쓴다.
   *
   * `remember=false` 는 되돌리기 자신이 부를 때다 — 안 그러면 되돌린 것이 다시 되돌릴 거리로
   * 쌓여 Ctrl+Z 가 같은 자리를 오간다.
   */
  const handleBulkAssign = async (
    assignments: { applicantId: string; slotId: string | null }[],
    remember = true
  ): Promise<boolean> => {
    if (assignments.length === 0) return true;
    const bySlot = new Map(assignments.map((a) => [a.applicantId, a.slotId]));

    // 되돌릴 수 있으려면 **바꾸기 전 자리**를 남겨야 한다. 한 번에 수십 명을 옮기는 화면이라
    // 잘못 눌렀을 때 한 명씩 되돌리게 하면 실수 하나가 수십 번의 클릭이 된다(엑셀에는 Ctrl+Z 가 있다).
    if (remember) {
      const before = assignments.map(({ applicantId }) => ({
        applicantId,
        slotId: (applicants.find((a) => a.id === applicantId)?.slotId ?? null) as string | null,
      }));
      setUndoStack((prev) => [...prev.slice(-19), { label: `${assignments.length}명 배정`, before }]);
    }
    // 먼저 화면을 바꾼다 — 200명을 옮기는 요청을 기다리는 동안 표가 그대로면 두 번 누른다.
    setApplicants((prev) =>
      prev.map((a) => (bySlot.has(a.id) ? { ...a, slotId: bySlot.get(a.id) ?? null } : a))
    );

    try {
      const res = await fetch('/api/recruit/applicants', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'assign_slot_bulk', cohortId: selectedCohortId, assignments }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(`❌ 배정 실패: ${data.message || data.error || res.status}`);
        // 낙관적 반영이 남아 있으면 저장되지 않은 배정을 저장된 것처럼 본다 — 서버 값으로 되돌린다.
        await fetchSlotsAndApplicants();
        return false;
      }
      const skipped = data.outOfScopeCount ?? 0;
      const updated = data.updatedCount ?? assignments.length;
      if (skipped > 0) {
        setMessage(`✅ ${updated}명을 배정했습니다. (이 기수에 없는 ${skipped}명은 제외)`);
      } else {
        setMessage('');
        setToast(`${updated}명 배정을 저장했어요.`);
      }
      return true;
    } catch {
      setMessage('❌ 배정을 저장하지 못했습니다. 연결을 확인해 주세요.');
      await fetchSlotsAndApplicants();
      return false;
    }
  };

  /** 방금 한 배정을 통째로 되돌린다(Ctrl+Z). 앞자리를 그대로 다시 쓰면 되므로 역연산이 따로 없다. */
  const handleUndo = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    const ok = await handleBulkAssign(last.before, false);
    if (ok) {
      setUndoStack((prev) => prev.slice(0, -1));
      setMessage('');
      setToast(`방금 배정을 되돌렸어요 (${last.label}).`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undoStack]);

  // Ctrl+Z / Cmd+Z. 글자를 치는 중(비고 칸·이름 칸)에는 그 칸의 되돌리기가 먼저다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.key === 'z' && (e.ctrlKey || e.metaKey)) || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return;
      e.preventDefault();
      handleUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo]);

  /**
   * 면접관 칸을 한 벌로 덮어쓴다 — 한 칸이면 그 칸만, 여러 칸이면 엑셀의 채우기 핸들이다.
   * 더하기·빼기를 따로 두지 않는 이유는 서버가 '이 칸을 이렇게 만든다' 하나만 알면 되기 때문이다.
   */
  const handleFillInterviewers = async (slotIds: string[], people: InterviewerRef[]) => {
    if (slotIds.length === 0) return;
    // 계정이 있으면 이름을 운영진 목록에서 찾고, 이름만 적은 사람은 그대로 쓴다(0028).
    const picked = people
      .map((p) => {
        if (!p.userId) return { userId: null, name: p.name, role: undefined };
        const st = staffMembers.find((s) => s.id === p.userId);
        return { userId: p.userId, name: st?.name ?? '', role: st?.role };
      })
      .filter((p) => p.name !== '');
    // 화면을 먼저 바꾼다 — 드래그로 열 칸을 채우면서 응답을 기다리면 손이 멈춘 것처럼 보인다.
    setSlotInterviewersMap((prev) => {
      const next = { ...prev };
      for (const id of slotIds) next[id] = picked.map((p) => ({ slotId: id, ...p }));
      return next;
    });

    try {
      const res = await fetch('/api/recruit/slot-interviewers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cohortId: selectedCohortId, slotIds, people }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setMessage(`❌ 면접관 배정 실패: ${data.message || data.error || res.status}`);
        await fetchSlotsAndApplicants();
        return;
      }
      if (slotIds.length > 1) {
        setMessage('');
        setToast(`${slotIds.length}칸에 면접관을 채웠어요.`);
      }
    } catch {
      setMessage('❌ 면접관 배정을 저장하지 못했습니다. 연결을 확인해 주세요.');
      await fetchSlotsAndApplicants();
    }
  };

  /** 그 줄의 비고(예비석·정비 안내). 칸을 떠날 때 한 번만 저장한다. */
  const handleNoteChange = async (slotId: string, note: string) => {
    setSlots((prev) => prev.map((s) => (s.id === slotId ? { ...s, note } : s)));
    try {
      const res = await fetch('/api/recruit/slots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: slotId, note }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setMessage(`❌ 비고 저장 실패: ${data.message || data.error || res.status}`);
        await fetchSlotsAndApplicants();
      }
    } catch {
      setMessage('❌ 비고를 저장하지 못했습니다. 연결을 확인해 주세요.');
      await fetchSlotsAndApplicants();
    }
  };

  // 만들기 전에 몇 칸이 생기는지 버튼에 적어 준다 — 10:00~18:00 을 20분으로 자르면 24칸이고,
  // 그걸 모른 채 누르면 지우는 데 24번을 눌러야 한다.
  const plannedSlotCount = (() => {
    const step = parseInt(slotDuration, 10);
    const from = new Date(`${slotDate}T${slotTime}:00`).getTime();
    const to = new Date(`${slotDate}T${slotEndTime}:00`).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || !step || to <= from) return 0;
    return Math.ceil((to - from) / (step * 60_000));
  })();

  // 이미 있는 조 이름(중복 생성 방지 + 안내). 슬롯이 곧 조 목록이다.
  const existingPanels = [...new Set(slots.map((s) => (s.panel ?? '').trim()).filter(Boolean))];
  const isCreateOpen = createOpen ?? existingPanels.length === 0;

  // 2단계 머리글이 쓰는 두 숫자. 진행 막대는 "몇 명 남았나", 경고는 "당일 빌 자리가 있나"를 본다.
  const unassignedCount = applicants.filter((a) => !a.slotId).length;
  const slotsMissingInterviewer = slots.filter(
    (s) => (slotInterviewersMap[s.id] ?? []).length === 0 && applicants.some((a) => a.slotId === s.id)
  ).length;
  const panelsKey = existingPanels.join('|');

  // 기수를 바꾸거나 슬롯을 다시 받으면 그 기수에 **없는** 이름으로 기본값을 맞춘다.
  // 없으면 앞 기수에서 쓰던 이름이 칸에 남아, 누르자마자 "이미 있는 이름"에서 막힌다.
  // 의존성은 접은 문자열(panelsKey)로 둔다 — 배열은 렌더마다 새로 생겨 effect 가 매번 돈다.
  // 조 이름을 손으로 고치는 중에는 panelsKey 가 안 바뀌므로 입력을 빼앗지 않는다.
  useEffect(() => {
    const next = suggestNextPanelName(panelsKey ? panelsKey.split('|') : []);
    // Z조까지 찼으면 빈 문자열이 온다 — 그때는 칸을 비우지 말고 사람이 쓴 값을 그대로 둔다.
    if (next) setPanelName(next);
  }, [panelsKey]);

  // 시간표 팝업에 넘길 모양으로 한 번만 접는다.
  // 이름만 넣는다 — 팀까지 붙이면 칸이 길어져 표가 지저분해지고, 공지에 필요하지도 않다.
  const applicantsBySlot: Record<string, string[]> = {};
  applicants.forEach((a) => {
    if (!a.slotId) return;
    (applicantsBySlot[a.slotId] ??= []).push(a.name);
  });
  const interviewerNamesBySlot: Record<string, string[]> = {};
  Object.entries(slotInterviewersMap).forEach(([slotId, list]) => {
    interviewerNamesBySlot[slotId] = (list ?? []).map((i: any) => i.name);
  });

  // 대기실 표는 면접 시간표와 같은 시간축을 쓴다 — 줄이 어긋나면 나란히 볼 수 없다.
  // useMemo 가 없으면 렌더마다 새 배열이 나오고, 그것을 prop 으로 받은 DutyRoster 의 effect 가
  // 매번 다시 돌아 부모 setState → 재렌더 → 새 배열…로 무한 루프가 된다(실제로 터졌다).
  const { startTimes, durationAt } = React.useMemo(() => timeAxisOf(slots), [slots]);

  const handleDutiesLoaded = React.useCallback((roles: string[], rows: DutyRow[]) => {
    setDutyRoles(roles);
    setDutyRows(rows);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-bold text-ink-900">3. 면접 배정</h1>
            <HelpButton screen="recruit-assign" />
          </div>
          {/* 옛 제목은 '10분 단위 & 면접관 배정'이었다 — 칸을 하나씩 만들던 시절의 말이라
              지금 화면(조 단위로 한 번에 만들고 시간표에 앉힌다)과 맞지 않았다. */}
          <p className="mt-1 text-sm text-ink-500">조를 만들고, 지원자와 면접관을 시간표에 앉힙니다.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 배정을 하다 말고 "지금까지 누가 어디에 들어갔더라"를 확인하는 자리다.
              아래 '현재 현황 보기'는 지원자까지 넣은 공지용 표이고, 이쪽은 운영진 배정만 본다. */}
          <StaffTimetableButton cohortId={selectedCohortId} />

          <ToolbarSelect
            label="팀"
            loading={teamsLoading}
            value={selectedTeam}
            onChange={(e) => setSelectedTeam(e.target.value)}
          >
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

      <RecruitNav role={role} />

      <ScreenNotes
        screen="interview-assign"
        cohortId={selectedCohortId}
        team={selectedTeam}
        title="면접 배정 운영진 공용 메모지"
      />

      {/* 1. 조 만들기 — 조 = 방 하나를 잡고 하루 종일 유지되는 트랙(지난 기수 시간표의 A조·B조·비대면 파견).
             시작~종료를 소요 시간으로 잘라 슬롯을 한 번에 만든다. 예전에는 칸을 하나씩 만들게 해서
             10:00~18:00 을 30분으로 쪼개면 같은 폼을 16번 채워야 했다.

             조를 다 만들고 나면 이 폼은 다시 쓸 일이 거의 없다. 그런데도 늘 펼쳐져 있어서
             화면 첫 판을 통째로 차지했고, 정작 매일 쓰는 배정 보드는 스크롤 아래에 있었다.
             **이미 조가 있으면 접어 둔다** — 필요하면 '조 추가'로 편다. */}
      <Card className={isCreateOpen ? 'space-y-5' : 'space-y-0'}>
        <StepHeading
          step={1}
          divider={isCreateOpen}
          title="조 만들기"
          hint={
            existingPanels.length > 0
              ? `${existingPanels.join(' · ')} — 슬롯 ${slots.length}칸`
              : '먼저 조를 만들어야 지원자를 앉힐 자리가 생깁니다'
          }
          state={existingPanels.length > 0 ? 'done' : 'current'}
          right={
            <SecondaryButton type="button" onClick={() => setCreateOpen(!isCreateOpen)} aria-expanded={isCreateOpen}>
              <Icon name={isCreateOpen ? 'chevronDown' : 'plus'} size={14} className="mr-1 inline" />
              {isCreateOpen ? '접기' : '조 추가'}
            </SecondaryButton>
          }
        />

        {isCreateOpen && (
        <>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {/* 두 값 중 하나를 고르는 것이므로 라디오 그룹으로 묶는다(키보드 화살표 이동·스크린리더 대응). */}
          <div
            role="radiogroup"
            aria-label="면접 방식"
            className="inline-flex items-center gap-0.5 rounded-xl bg-cream-100 p-1 text-[13px] font-semibold"
          >
            {[
              { remote: false, label: '대면' },
              { remote: true, label: '비대면' },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                role="radio"
                aria-checked={isRemote === opt.remote}
                onClick={() => setIsRemote(opt.remote)}
                className={`flex min-h-tap items-center rounded-lg px-4 transition-colors ${
                  isRemote === opt.remote
                    ? 'bg-white text-ink-900 shadow-card'
                    : 'text-ink-500 hover:text-ink-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 라벨은 전부 한 줄짜리로 맞추고 도움말은 표 아래 한 곳에 모은다.
            예전에는 items-end 였는데 장소 필드에만 hint 가 붙어 있어서, 아래를 기준으로 정렬되는 바람에
            그 셀렉트만 한 줄 위로 떠 다른 컨트롤과 높이가 어긋났다. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* 조 구성은 기수마다 다르다 — 대면만 3개일 수도, 비대면이 없을 수도 있다.
              그래서 이름은 자유 입력이고 목록도 코드에 두지 않는다. */}
          <Field
            label="조 이름"
            hint={existingPanels.length > 0 ? `이미 있는 조: ${existingPanels.join(' · ')}` : '원하는 대로 지으세요(예: A조 · 비대면 파견)'}
          >
            <Input
              type="text"
              placeholder="예: A조"
              value={panelName}
              onChange={(e) => setPanelName(e.target.value)}
            />
          </Field>

          <Field label="면접 날짜">
            <Input type="date" value={slotDate} onChange={(e) => setSlotDate(e.target.value)} />
          </Field>

          <Field label="시작 시각">
            <Select value={slotTime} onChange={(e) => setSlotTime(e.target.value)}>
              {timeOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>

          {/* 종료 시각은 **그 시각 전까지** 만든다 — 18:00 을 고르면 17:30~18:00 이 마지막 칸이다.
              "18:00 까지"라고 말했을 때 사람이 기대하는 것이 그것이다. */}
          <Field label="종료 시각" hint="이 시각 전까지 만듭니다">
            <Select value={slotEndTime} onChange={(e) => setSlotEndTime(e.target.value)}>
              {timeOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="한 칸 길이">
            <Select value={slotDuration} onChange={(e) => setSlotDuration(e.target.value)}>
              <option value="10">10분</option>
              <option value="15">15분</option>
              <option value="20">20분</option>
              <option value="30">30분</option>
              <option value="40">40분</option>
            </Select>
          </Field>

          {!isRemote ? (
            <Field
              label="면접 장소"
              hint={
                !venuesLoading && venuePresets.length === 0
                  ? '이 기수에 등록된 장소가 없습니다. 0. 공고 설정에서 먼저 등록해 주세요.'
                  : undefined
              }
            >
              <Select
                loading={venuesLoading}
                value={selectedVenue}
                onChange={(e) => setSelectedVenue(e.target.value)}
              >
                {venuePresets.length > 0 ? (
                  venuePresets.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))
                ) : (
                  <option value="">등록된 면접 장소가 없습니다</option>
                )}
              </Select>
            </Field>
          ) : (
            <Field label="화상 링크">
              <Input
                type="text"
                placeholder="https://zoom.us/j/..."
                value={slotLink}
                onChange={(e) => setSlotLink(e.target.value)}
              />
            </Field>
          )}

          {/* 셀 높이가 모두 같으므로 items-end 로 버튼 바닥을 컨트롤 바닥에 맞춘다. */}
          <div className="flex h-full items-end">
            <Button type="button" disabled={loading} onClick={handleCreatePanel} className="w-full">
              {loading ? '만드는 중…' : `조 만들기${plannedSlotCount > 0 ? ` (${plannedSlotCount}칸)` : ''}`}
            </Button>
          </div>
        </div>

        <p className="text-[13px] text-ink-500">
          조는 <strong>방 하나를 잡고 하루 종일 유지되는 트랙</strong>입니다. 조를 만든 뒤 아래에서 시간대마다
          면접관과 지원자를 배정하세요.{' '}
          {isRemote
            ? '비대면 조는 화상 링크가 지원자 조회 화면에 그대로 노출됩니다.'
            : '면접 장소는 “0. 공고·마감 설정”에서 등록한 프리셋 중에서 고릅니다.'}
        </p>
        </>
        )}
      </Card>

      <StatusMessage text={message} />

      {/* 3. 지원자 배정 보드 — 미배정 명단에서 골라 시간표에 앉힌다.
          예전에는 지원자 한 줄에 슬롯 드롭다운 하나였다(200명 = 드롭다운 200번). */}
      <Card className="space-y-4">
        <StepHeading
          step={2}
          title="지원자·면접관 배정"
          hint="왼쪽에서 사람을 고르고, 오른쪽 시간표의 줄을 누르면 앉습니다"
          state={existingPanels.length === 0 ? 'todo' : unassignedCount === 0 ? 'done' : 'current'}
          right={
            <>
              <AssignProgress done={applicants.length - unassignedCount} total={applicants.length} />
              {/* 면접관을 빠뜨린 줄은 당일 그 시간대에 아무도 없다는 뜻이다 — 숫자로 남겨 둔다. */}
              {slotsMissingInterviewer > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-700">
                  <Icon name="alert" size={12} className="inline" />
                  면접관 없는 줄 {slotsMissingInterviewer}
                </span>
              )}
            </>
          }
        />

        {/* 가장 빠른 길을 가장 눈에 띄게 둔다. 회장단은 대개 엑셀에서 표를 이미 완성해 오는데,
            그 버튼이 카드 구석의 회색 글씨면 아무도 못 찾고 200번을 손으로 넣는다. */}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => setShowPaste(true)} disabled={existingPanels.length === 0}>
            <Icon name="layers" size={15} className="inline" />
            엑셀 시간표 붙여넣기
          </Button>
          <SecondaryButton type="button" onClick={() => setShowTimetable(true)} disabled={slots.length === 0}>
            <Icon name="doc" size={14} className="inline" />
            시간표 한 장으로 보기
          </SecondaryButton>
          {/* 단축키만 두면 아무도 있는 줄 모른다 — 버튼으로도 보여 주고 단축키를 옆에 적는다. */}
          {undoStack.length > 0 && (
            <SecondaryButton type="button" onClick={handleUndo} title="Ctrl+Z">
              <Icon name="refresh" size={14} className="inline" />
              되돌리기 ({undoStack[undoStack.length - 1]!.label}) · Ctrl+Z
            </SecondaryButton>
          )}
        </div>

        {fetching && slots.length === 0 && applicants.length === 0 ? (
          <CardSkeleton rows={3} label="배정 보드 불러오는 중" />
        ) : (
          <AssignBoard
            applicants={applicants}
            slots={slots}
            interviewersBySlot={slotInterviewersMap}
            staffMembers={staffMembers}
            teamFilter={selectedTeam}
            canManage={isPrivileged(role)}
            onAssign={(ids, slotId) => handleBulkAssign(ids.map((applicantId) => ({ applicantId, slotId })))}
            onUnassign={(applicantId) => handleBulkAssign([{ applicantId, slotId: null }])}
            onFillInterviewers={handleFillInterviewers}
            onNoteChange={handleNoteChange}
            onDeleteSlot={handleDeleteSlot}
          />
        )}
      </Card>


      <DutyRoster
        step={3}
        cohortId={selectedCohortId}
        startTimes={startTimes}
        durationAt={durationAt}
        staffMembers={staffMembers}
        canManage={isPrivileged(role)}
        onLoaded={handleDutiesLoaded}
      />

      {showPaste && (
        <PasteImportModal
          slots={slots}
          applicants={applicants}
          panelNames={existingPanels}
          onClose={() => setShowPaste(false)}
          onApply={(assignments) => handleBulkAssign(assignments)}
        />
      )}

      {showTimetable && (
        <TimetableModal
          slots={slots}
          applicantsBySlot={applicantsBySlot}
          interviewersBySlot={interviewerNamesBySlot}
          dutyRoles={dutyRoles}
          dutyRows={dutyRows}
          durationAt={durationAt}
          onClose={() => setShowTimetable(false)}
        />
      )}

      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
