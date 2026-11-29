'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { playSuccessChime } from '@/utils/soundAndDopamine';
import { useConfirm } from '@/context/ConfirmContext';
import { useFocus } from '@/context/FocusContext';
import { useSettings } from '@/context/SettingsContext';
import { useDreams } from '@/context/DreamContext';
import { useGoals } from '@/context/GoalContext';
import { useTasks } from '@/context/TaskContext';
import { generateWorkspacePlanFromPrompt } from '@/utils/aiWorkspaceBuilder';
import {
  DEFAULT_DAILY_ROUTINE,
  ROUTINE_STORAGE_KEY,
  PROGRESS_STORAGE_KEY,
  ROUTINE_STARTED_AT_KEY,
  ROUTINE_REMINDER_EVENT,
  formatRoutineDateKey,
  getTodayDateKey,
  parseMinutesRange,
  computeRoutineFocusMinutes,
  notifyDailyRoutineUpdated,
  clearDailyRoutineReminderDoneToday,
  archiveCurrentProgressIntoHistory,
  readRoutineHistory,
  upsertRoutineHistoryDay,
  ensureRoutineStartedAt,
  evaluateRoutineDayMark,
  computeRoutineStreak,
  saveRoutineBlocksExternal,
  type RoutineBlock,
  type DailyProgressState,
  type RoutineHistoryMap,
} from '@/utils/dailyRoutineReminder';
import styles from './DailyRoutineChecklist.module.css';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatHumanDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatMonthYear(year: number, monthIndex: number): string {
  const dt = new Date(year, monthIndex, 1);
  return dt.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
}

function formatFocusCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function DailyRoutineChecklist() {
  const router = useRouter();
  const {
    activeTargetType,
    activeRoutineBlock,
    isRunning: focusIsRunning,
    secondsRemaining: focusSecondsRemaining,
    secondsElapsed: focusSecondsElapsed,
    timerDurationSeconds: focusDurationSeconds,
    startTimer: startFocusTimer,
    pauseTimer: pauseFocusTimer,
    selectFocusRoutine,
  } = useFocus();
  const { confirm: confirmDialog } = useConfirm();

  const [todayKey, setTodayKey] = useState<string>(() => getTodayDateKey());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateKey());
  const [blocks, setBlocks] = useState<RoutineBlock[]>([]);
  const [todayProgress, setTodayProgress] = useState<DailyProgressState>({
    date: getTodayDateKey(),
    completedStepKeys: [],
    completedBlockIds: [],
  });
  const [history, setHistory] = useState<RoutineHistoryMap>({});
  const [startedAtKey, setStartedAtKey] = useState<string | null>(null);
  const [mobileCalendarOpen, setMobileCalendarOpen] = useState<boolean>(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const [viewYear, setViewYear] = useState<number>(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => new Date().getMonth());

  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<RoutineBlock | null>(null);
  const [formTimeRange, setFormTimeRange] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formSubLabel, setFormSubLabel] = useState('');
  const [formStepsText, setFormStepsText] = useState('');

  // AI Routine & Workspace Builder Modal State
  const { settings } = useSettings();
  const { addDream } = useDreams();
  const { addGoal } = useGoals();
  const { addTask } = useTasks();
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPromptText, setAiPromptText] = useState('');
  const [aiIncludeExtras, setAiIncludeExtras] = useState(true);
  const [aiBuilding, setAiBuilding] = useState(false);
  const [aiBannerMsg, setAiBannerMsg] = useState<string | null>(null);

  const handleBuildRoutineWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = aiPromptText.trim();
    if (!trimmed || aiBuilding) return;
    setAiBuilding(true);
    try {
      const { plan } = await generateWorkspacePlanFromPrompt(
        trimmed,
        settings.aiSettings,
        { forceRoutine: true, includeDreamGoalTasks: aiIncludeExtras }
      );

      let createdDreamId: string | undefined;
      if (aiIncludeExtras && Array.isArray(plan.dreams) && plan.dreams.length > 0) {
        const d = plan.dreams[0];
        const created = addDream({
          title: d.title,
          whyItMatters: d.whyItMatters,
          description: d.description,
          status: 'active',
        });
        createdDreamId = created.id;
      }

      let createdGoalId: string | undefined;
      if (aiIncludeExtras && Array.isArray(plan.goals) && plan.goals.length > 0) {
        const g = plan.goals[0];
        const target90 = new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0];
        const created = addGoal({
          title: g.title,
          why: g.why,
          description: g.description,
          parentDreamId: createdDreamId,
          horizon: g.horizon || '90-day',
          priority: g.priority || 'high',
          status: 'in-progress',
          progress: 0,
          targetDate: target90,
        });
        createdGoalId = created.id;
      }

      let addedTasks = 0;
      if (aiIncludeExtras && Array.isArray(plan.tasks) && plan.tasks.length > 0) {
        const todayStr = getTodayDateKey();
        plan.tasks.forEach((t, idx) => {
          addTask({
            title: t.title,
            description: t.description,
            priority: t.priority || 'high',
            status: 'todo',
            estimatedDuration: t.estimatedDuration || 25,
            dueDate: t.dueToday !== false ? todayStr : undefined,
            goalId: createdGoalId,
            tags: [],
            subtasks: (t.subtasks || []).map((st, sIdx) => ({
              id: `sub-ai-rt-${Date.now()}-${idx}-${sIdx}`,
              title: st,
              completed: false,
            })),
          });
          addedTasks += 1;
        });
      }

      if (Array.isArray(plan.routineBlocks) && plan.routineBlocks.length > 0) {
        const saved = saveRoutineBlocksExternal(plan.routineBlocks, 'replace');
        setBlocks(saved);
        setSelectedDate(todayKey);
      }

      playSuccessChime();
      setAiModalOpen(false);
      setAiPromptText('');
      const extrasNote =
        addedTasks > 0 || createdDreamId || createdGoalId
          ? ` + linked dream, goal & ${addedTasks} tasks`
          : '';
      setAiBannerMsg(
        `Built ${plan.routineBlocks?.length || 0}-block custom routine${extrasNote}`
      );
      setTimeout(() => setAiBannerMsg(null), 4500);
    } finally {
      setAiBuilding(false);
    }
  };

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [moreMenuOpen]);

  useEffect(() => {
    const loadFromStorage = () => {
      const currentToday = getTodayDateKey();
      setTodayKey((prev) => {
        if (prev !== currentToday) {
          setSelectedDate((sel) => (sel === prev ? currentToday : sel));
        }
        return currentToday;
      });

      let loadedBlocks: RoutineBlock[] = [];
      try {
        const saved = localStorage.getItem(ROUTINE_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          loadedBlocks = Array.isArray(parsed) ? parsed : [];
        }
      } catch {
        loadedBlocks = [];
      }
      setBlocks(loadedBlocks);

      const archivedHistory = archiveCurrentProgressIntoHistory(loadedBlocks.length);

      let resolvedToday: DailyProgressState = {
        date: currentToday,
        completedStepKeys: [],
        completedBlockIds: [],
      };

      try {
        const savedProgress = localStorage.getItem(PROGRESS_STORAGE_KEY);
        if (savedProgress) {
          const parsed: DailyProgressState = JSON.parse(savedProgress);
          if (parsed && parsed.date === currentToday) {
            resolvedToday = {
              date: currentToday,
              completedStepKeys: Array.isArray(parsed.completedStepKeys) ? parsed.completedStepKeys : [],
              completedBlockIds: Array.isArray(parsed.completedBlockIds) ? parsed.completedBlockIds : [],
            };
          } else {
            localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(resolvedToday));
          }
        } else if (archivedHistory[currentToday]) {
          resolvedToday = {
            date: currentToday,
            completedStepKeys: archivedHistory[currentToday].completedStepKeys,
            completedBlockIds: archivedHistory[currentToday].completedBlockIds,
          };
          localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(resolvedToday));
        } else {
          localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(resolvedToday));
        }
      } catch {}

      setTodayProgress(resolvedToday);
      const latestHistory = readRoutineHistory();
      setHistory(latestHistory);
      setStartedAtKey(ensureRoutineStartedAt(loadedBlocks.length, latestHistory));
    };

    loadFromStorage();
    window.addEventListener('life_os_cloud_synced', loadFromStorage);
    window.addEventListener('storage', loadFromStorage);
    window.addEventListener(ROUTINE_REMINDER_EVENT, loadFromStorage);
    return () => {
      window.removeEventListener('life_os_cloud_synced', loadFromStorage);
      window.removeEventListener('storage', loadFromStorage);
      window.removeEventListener(ROUTINE_REMINDER_EVENT, loadFromStorage);
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
      const nextToday = formatRoutineDateKey(d);
      setTodayKey((prev) => (prev !== nextToday ? nextToday : prev));
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const isViewingToday = selectedDate === todayKey;

  const activeProgressForSelectedDate = useMemo<DailyProgressState>(() => {
    if (selectedDate === todayKey) {
      return todayProgress;
    }
    const rec = history[selectedDate];
    return {
      date: selectedDate,
      completedBlockIds: rec ? rec.completedBlockIds : [],
      completedStepKeys: rec ? rec.completedStepKeys : [],
    };
  }, [selectedDate, todayKey, todayProgress, history]);

  const persistBlocks = (next: RoutineBlock[], markStartedTodayIfFirst = false) => {
    setBlocks(next);
    try {
      localStorage.setItem(ROUTINE_STORAGE_KEY, JSON.stringify(next));
      if (next.length > 0) {
        const existingStart = localStorage.getItem(ROUTINE_STARTED_AT_KEY);
        if (!existingStart || markStartedTodayIfFirst) {
          const resolved = ensureRoutineStartedAt(next.length, history);
          setStartedAtKey(resolved);
        } else {
          setStartedAtKey(existingStart);
        }
      } else {
        setStartedAtKey(null);
      }
    } catch {}
    notifyDailyRoutineUpdated();
  };

  const persistProgressForDate = (
    targetDate: string,
    completedBlockIds: string[],
    completedStepKeys: string[]
  ) => {
    const nextHistory = upsertRoutineHistoryDay(
      targetDate,
      completedBlockIds,
      completedStepKeys,
      blocks.length
    );
    setHistory(nextHistory);

    if (completedBlockIds.length > 0 && startedAtKey && targetDate < startedAtKey) {
      try {
        localStorage.setItem(ROUTINE_STARTED_AT_KEY, targetDate);
        setStartedAtKey(targetDate);
      } catch {}
    }

    if (targetDate === todayKey) {
      const nextToday: DailyProgressState = {
        date: todayKey,
        completedBlockIds,
        completedStepKeys,
      };
      setTodayProgress(nextToday);
      try {
        localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(nextToday));
      } catch {}
    }
    notifyDailyRoutineUpdated();
  };

  const toggleBlockDone = (block: RoutineBlock) => {
    const cur = activeProgressForSelectedDate;
    const isDone = cur.completedBlockIds.includes(block.id);
    const blockStepKeys = block.steps.map((_, idx) => `${block.id}:${idx}`);

    let nextBlockIds: string[];
    let nextStepKeys: string[];

    if (isDone) {
      nextBlockIds = cur.completedBlockIds.filter((id) => id !== block.id);
      nextStepKeys = cur.completedStepKeys.filter((k) => !blockStepKeys.includes(k));
    } else {
      nextBlockIds = Array.from(new Set([...cur.completedBlockIds, block.id]));
      nextStepKeys = Array.from(new Set([...cur.completedStepKeys, ...blockStepKeys]));
      playSuccessChime();
    }

    persistProgressForDate(selectedDate, nextBlockIds, nextStepKeys);
  };

  const toggleStepDone = (block: RoutineBlock, stepIdx: number) => {
    const cur = activeProgressForSelectedDate;
    const stepKey = `${block.id}:${stepIdx}`;
    const isStepDone = cur.completedStepKeys.includes(stepKey);

    const nextStepKeys = isStepDone
      ? cur.completedStepKeys.filter((k) => k !== stepKey)
      : [...cur.completedStepKeys, stepKey];

    const allStepsDone =
      block.steps.length > 0 &&
      block.steps.every((_, i) => nextStepKeys.includes(`${block.id}:${i}`));

    let nextBlockIds = cur.completedBlockIds;
    if (allStepsDone && !nextBlockIds.includes(block.id)) {
      nextBlockIds = [...nextBlockIds, block.id];
      playSuccessChime();
    } else if (!allStepsDone && nextBlockIds.includes(block.id)) {
      nextBlockIds = nextBlockIds.filter((id) => id !== block.id);
    }

    persistProgressForDate(selectedDate, nextBlockIds, nextStepKeys);
  };

  const handleMarkAllForSelectedDate = () => {
    const allBlockIds = blocks.map((b) => b.id);
    const allStepKeys = blocks.flatMap((b) => b.steps.map((_, idx) => `${b.id}:${idx}`));
    persistProgressForDate(selectedDate, allBlockIds, allStepKeys);
    playSuccessChime();
  };

  const handleResetSelectedDay = () => {
    persistProgressForDate(selectedDate, [], []);
    if (selectedDate === todayKey) {
      clearDailyRoutineReminderDoneToday();
    }
  };

  const handleAdoptStarterRoutine = () => {
    const cloned = DEFAULT_DAILY_ROUTINE.map((b) => ({
      ...b,
      steps: [...b.steps],
    }));
    const nowKey = getTodayDateKey();
    setSelectedDate(nowKey);
    persistBlocks(cloned, true);
    playSuccessChime();
  };

  const handleLoadExampleRoutine = async () => {
    setMoreMenuOpen(false);
    if (
      !(await confirmDialog({
        title: 'Load Example Routine',
        message:
          'Replace your current routine blocks with the 9-block Example Schedule? Your past calendar history will be kept.',
        confirmLabel: 'Load Example',
        isDestructive: false,
      }))
    ) {
      return;
    }
    const cloned = DEFAULT_DAILY_ROUTINE.map((b) => ({
      ...b,
      steps: [...b.steps],
    }));
    persistBlocks(cloned, false);
  };

  const openAddModal = () => {
    setEditingBlock(null);
    setFormTimeRange('');
    setFormTitle('');
    setFormSubLabel('');
    setFormStepsText('');
    setModalOpen(true);
  };

  const openEditModal = (block: RoutineBlock) => {
    setEditingBlock(block);
    setFormTimeRange(block.timeRange);
    setFormTitle(block.title);
    setFormSubLabel(block.subLabel || '');
    setFormStepsText(block.steps.join('\n'));
    setModalOpen(true);
  };

  const handleSaveBlock = (e: React.FormEvent) => {
    e.preventDefault();
    const title = formTitle.trim();
    if (!title) return;
    const timeRange = formTimeRange.trim() || 'Anytime';
    const steps = formStepsText
      .split('\n')
      .map((s) => s.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);
    const parsedTimes = parseMinutesRange(timeRange);

    if (editingBlock) {
      const updated = blocks.map((b) =>
        b.id === editingBlock.id
          ? {
              ...b,
              timeRange,
              title,
              subLabel: formSubLabel.trim() || undefined,
              steps,
              ...parsedTimes,
            }
          : b
      );
      persistBlocks(updated, false);
    } else {
      const wasEmpty = blocks.length === 0;
      const newBlock: RoutineBlock = {
        id: `routine-${Date.now()}`,
        timeRange,
        title,
        subLabel: formSubLabel.trim() || undefined,
        steps,
        ...parsedTimes,
      };
      persistBlocks([...blocks, newBlock], wasEmpty);
    }

    setModalOpen(false);
    playSuccessChime();
  };

  const handleDeleteBlock = async (block: RoutineBlock) => {
    if (
      !(await confirmDialog({
        title: 'Remove Routine Block',
        message: `Remove "${block.title}" from your daily routine?`,
        confirmLabel: 'Remove',
      }))
    ) {
      return;
    }
    persistBlocks(blocks.filter((b) => b.id !== block.id), false);
  };

  const activeBlockIds = useMemo(() => blocks.map((b) => b.id), [blocks]);

  const completedCount = useMemo(
    () => blocks.filter((b) => activeProgressForSelectedDate.completedBlockIds.includes(b.id)).length,
    [blocks, activeProgressForSelectedDate.completedBlockIds]
  );

  const completionPct = blocks.length > 0 ? Math.round((completedCount / blocks.length) * 100) : 0;

  const effectiveHistory = useMemo<RoutineHistoryMap>(() => {
    return {
      ...history,
      [todayKey]: {
        date: todayKey,
        completedBlockIds: todayProgress.completedBlockIds,
        completedStepKeys: todayProgress.completedStepKeys,
        totalBlocks: blocks.length,
        updatedAt: history[todayKey]?.updatedAt || 0,
      },
    };
  }, [history, todayKey, todayProgress.completedBlockIds, todayProgress.completedStepKeys, blocks.length]);

  const currentStreak = useMemo(
    () =>
      computeRoutineStreak({
        todayKey,
        startedAtKey,
        history: effectiveHistory,
        currentBlocksCount: blocks.length,
        activeBlockIds,
      }),
    [todayKey, startedAtKey, effectiveHistory, blocks.length, activeBlockIds]
  );

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstOfMonth.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: Array<
      | { kind: 'blank'; key: string }
      | {
          kind: 'day';
          key: string;
          dateKey: string;
          dayNumber: number;
          mark: ReturnType<typeof evaluateRoutineDayMark>['mark'];
          completedCount: number;
          totalCount: number;
          isFuture: boolean;
        }
    > = [];

    for (let i = 0; i < startWeekday; i++) {
      cells.push({ kind: 'blank', key: `blank-${i}` });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = formatRoutineDateKey(new Date(viewYear, viewMonth, day));
      const isFuture = dateKey > todayKey;
      const evaluated = evaluateRoutineDayMark({
        dateKey,
        todayKey,
        startedAtKey,
        record: effectiveHistory[dateKey],
        currentBlocksCount: blocks.length,
        activeBlockIds,
      });
      cells.push({
        kind: 'day',
        key: dateKey,
        dateKey,
        dayNumber: day,
        mark: evaluated.mark,
        completedCount: evaluated.completedCount,
        totalCount: evaluated.totalCount,
        isFuture,
      });
    }

    while (cells.length % 7 !== 0) {
      cells.push({ kind: 'blank', key: `blank-end-${cells.length}` });
    }

    return cells;
  }, [viewYear, viewMonth, todayKey, startedAtKey, effectiveHistory, blocks.length, activeBlockIds]);

  const monthSummary = useMemo(() => {
    let done = 0;
    let partial = 0;
    let missed = 0;
    for (const c of calendarCells) {
      if (c.kind !== 'day') continue;
      if (c.mark === 'done') done += 1;
      else if (c.mark === 'partial') partial += 1;
      else if (c.mark === 'missed') missed += 1;
    }
    const tracked = done + partial + missed;
    const consistencyPct = tracked > 0 ? Math.round(((done + partial * 0.5) / tracked) * 100) : 0;
    return { done, partial, missed, tracked, consistencyPct };
  }, [calendarCells]);

  const nowDateObj = new Date();
  const isAtCurrentMonth =
    viewYear === nowDateObj.getFullYear() && viewMonth === nowDateObj.getMonth();

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (isAtCurrentMonth) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const jumpToToday = () => {
    const d = new Date();
    const curKey = formatRoutineDateKey(d);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    setSelectedDate(curKey);
  };

  return (
    <div className={styles.container}>
      {blocks.length === 0 ? (
        /* NEW USER ONBOARDING: Calendar map stays hidden until they adopt the example or create their own routine */
        <section className={styles.starterCard} aria-label="Set up your daily routine">
          <div className={styles.starterTop}>
            <div className={styles.starterCopy}>
              <span className={styles.starterEyebrow}>Daily Routine Setup</span>
              <h1 className={styles.starterHeading}>Start with an example routine or build your own</h1>
              <p className={styles.starterDesc}>
                Use our structured 9-block daily schedule as a ready-made foundation—you can edit,
                reorder, or delete any block anytime—or start from a blank schedule. Your personal
                Routine Map unlocks automatically the day you begin.
              </p>
            </div>

            <div className={styles.starterCtaRow}>
              <button
                type="button"
                className={styles.btnPrimaryLarge}
                onClick={() => setAiModalOpen(true)}
              >
                <span>Build Routine with AI</span>
              </button>
              <button
                type="button"
                className={styles.btnGhostLarge}
                onClick={handleAdoptStarterRoutine}
              >
                <Check size={15} />
                <span>Use Example Routine (9 Blocks)</span>
              </button>
              <button type="button" className={styles.btnGhostLarge} onClick={openAddModal}>
                <Plus size={15} />
                <span>Add Manually</span>
              </button>
            </div>
          </div>

          <div className={styles.starterPreviewSection}>
            <div className={styles.starterPreviewHeader}>
              <span className={styles.starterPreviewLabel}>
                Example Schedule Preview · 7:00 AM – 9:00 PM
              </span>
              <span className={styles.starterPreviewHint}>Fully editable after adding</span>
            </div>

            <div className={styles.starterPreviewGrid}>
              {DEFAULT_DAILY_ROUTINE.map((sample) => (
                <div key={sample.id} className={styles.starterSampleCard}>
                  <span className={styles.timeLabel}>{sample.timeRange}</span>
                  <strong className={styles.starterSampleTitle}>{sample.title}</strong>
                  <span className={styles.starterSampleSteps}>
                    {sample.steps.slice(0, 2).join(' · ')}
                    {sample.steps.length > 2 ? ` · +${sample.steps.length - 2} more` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : (
        /* ACTIVE ROUTINE WORKSPACE: Single Unified Toolbar + 2-Column Split */
        <>
          <div className={styles.routineToolbarCard}>
            <div className={styles.toolbarProgressGroup}>
              <div className={styles.toolbarTitleRow}>
                <h1 className={styles.toolbarHeading}>
                  {isViewingToday ? 'Today’s Routine' : formatHumanDate(selectedDate)}
                </h1>
                {!isViewingToday && <span className={styles.pastDayTag}>Past Day</span>}
                <span className={styles.toolbarCountPill}>
                  {completedCount}/{blocks.length} · {completionPct}%
                </span>
              </div>
              <div className={styles.progressTrack}>
                <div className={styles.progressFill} style={{ width: `${completionPct}%` }} />
              </div>
            </div>

            <div className={styles.summaryActions}>
              {!isViewingToday ? (
                <>
                  {completedCount < blocks.length && (
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={handleMarkAllForSelectedDate}
                    >
                      <Check size={13} />
                      <span>Mark All Done</span>
                    </button>
                  )}
                  {completedCount > 0 && (
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={handleResetSelectedDay}
                    >
                      <span>Clear</span>
                    </button>
                  )}
                  <button type="button" className={styles.btnPrimary} onClick={jumpToToday}>
                    <span>Back to Today</span>
                  </button>
                </>
              ) : (
                <>
                  {completedCount > 0 && (
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={handleResetSelectedDay}
                      title="Reset today's routine checkmarks"
                    >
                      <RotateCcw size={13} />
                      <span>Reset</span>
                    </button>
                  )}

                  <div className={styles.moreMenuWrap} ref={moreMenuRef}>
                    <button
                      type="button"
                      className={styles.btnIconOutline}
                      onClick={() => setMoreMenuOpen((v) => !v)}
                      aria-label="Routine options"
                      aria-expanded={moreMenuOpen}
                      title="More routine options"
                    >
                      <MoreHorizontal size={15} />
                    </button>
                    {moreMenuOpen && (
                      <div className={styles.moreDropdown} role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          className={styles.moreDropdownItem}
                          onClick={handleLoadExampleRoutine}
                        >
                          Load 9-Block Example Routine
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => setAiModalOpen(true)}
                    title="Generate a personalized routine, dream, goal, and tasks with AI"
                  >
                    <span>Build with AI</span>
                  </button>

                  <button type="button" className={styles.btnPrimary} onClick={openAddModal}>
                    <Plus size={14} />
                    <span>Add Block</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className={styles.workspaceGrid}>
            <div className={styles.mainColumn}>
              <div className={styles.list}>
                {blocks.map((block) => {
                  const isDone = activeProgressForSelectedDate.completedBlockIds.includes(block.id);
                  const isNow =
                    isViewingToday &&
                    !isDone &&
                    typeof block.startMinute === 'number' &&
                    typeof block.endMinute === 'number' &&
                    nowMinutes >= block.startMinute &&
                    nowMinutes < block.endMinute;

                  return (
                    <article
                      key={block.id}
                      className={`${styles.blockCard} ${isNow ? styles.blockCardNow : ''} ${
                        isDone ? styles.blockCardDone : ''
                      }`}
                    >
                      <div className={styles.blockHeader}>
                        <div className={styles.blockHeaderLeft}>
                          <button
                            type="button"
                            className={`${styles.blockCheckBtn} ${isDone ? styles.blockCheckBtnDone : ''}`}
                            onClick={() => toggleBlockDone(block)}
                            aria-label={
                              isDone ? `Mark ${block.title} incomplete` : `Complete ${block.title}`
                            }
                          >
                            {isDone && <Check size={13} strokeWidth={2.5} />}
                          </button>

                          <div className={styles.blockTitleGroup}>
                            <div className={styles.blockMetaRow}>
                              <span className={styles.timeLabel}>{block.timeRange}</span>
                              {isNow && <span className={styles.nowBadge}>Current</span>}
                            </div>
                            <h2
                              className={`${styles.blockTitle} ${isDone ? styles.blockTitleDone : ''}`}
                            >
                              {block.title}
                            </h2>
                            {block.subLabel && (
                              <p className={styles.blockSubLabel}>{block.subLabel}</p>
                            )}
                          </div>
                        </div>

                        <div className={styles.blockActions}>
                          {isViewingToday &&
                            !isDone &&
                            (activeTargetType === 'routine' &&
                            activeRoutineBlock?.id === block.id &&
                            (focusIsRunning ||
                              focusSecondsElapsed > 0 ||
                              (focusDurationSeconds > 0 &&
                                focusSecondsRemaining < focusDurationSeconds)) ? (
                              <>
                                <button
                                  type="button"
                                  className={`${styles.focusBlockBtn} ${styles.focusBlockBtnActive}`}
                                  onClick={() =>
                                    focusIsRunning ? pauseFocusTimer() : startFocusTimer()
                                  }
                                  title={
                                    focusIsRunning
                                      ? 'Pause synced Focus timer'
                                      : 'Resume synced Focus timer'
                                  }
                                >
                                  {focusIsRunning ? <Pause size={11} /> : <Play size={11} />}
                                  <span>
                                    {focusIsRunning ? 'Focusing' : 'Paused'} ·{' '}
                                    {formatFocusCountdown(focusSecondsRemaining)}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className={styles.iconBtn}
                                  onClick={() => router.push('/focus')}
                                  title="Open Focus Space"
                                  aria-label="Open Focus Space"
                                >
                                  <ExternalLink size={13} />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className={styles.focusBlockBtn}
                                onClick={() => {
                                  selectFocusRoutine(block, { autoStart: true });
                                  router.push('/focus');
                                }}
                                title={`Start Focus Mode (${computeRoutineFocusMinutes(block).durationMinutes}m scheduled)`}
                              >
                                <Play size={11} />
                                <span>
                                  Focus · {computeRoutineFocusMinutes(block).durationMinutes}m
                                </span>
                              </button>
                            ))}
                          <button
                            type="button"
                            className={styles.iconBtn}
                            onClick={() => openEditModal(block)}
                            title="Edit block"
                            aria-label={`Edit ${block.title}`}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            onClick={() => handleDeleteBlock(block)}
                            title="Delete block"
                            aria-label={`Delete ${block.title}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {block.steps.length > 0 && (
                        <div className={styles.stepsList}>
                          {block.steps.map((step, stepIdx) => {
                            const stepKey = `${block.id}:${stepIdx}`;
                            const stepDone =
                              activeProgressForSelectedDate.completedStepKeys.includes(stepKey);
                            return (
                              <button
                                key={stepKey}
                                type="button"
                                className={`${styles.stepRow} ${stepDone ? styles.stepRowDone : ''}`}
                                onClick={() => toggleStepDone(block, stepIdx)}
                              >
                                <span
                                  className={`${styles.stepBox} ${stepDone ? styles.stepBoxDone : ''}`}
                                >
                                  {stepDone && <Check size={10} strokeWidth={3} />}
                                </span>
                                <span className={styles.stepText}>{step}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>

            <aside className={styles.calendarAside} aria-label="Routine consistency calendar">
              <div className={styles.calendarCard}>
                <button
                  type="button"
                  className={styles.calendarMobileToggle}
                  onClick={() => setMobileCalendarOpen((open) => !open)}
                  aria-expanded={mobileCalendarOpen}
                >
                  <div className={styles.calendarMobileTitleGroup}>
                    <span className={styles.calendarCardTitle}>Routine Map</span>
                    <span className={styles.calendarMobileMeta}>
                      {currentStreak}d streak · {monthSummary.done} done · {monthSummary.missed}{' '}
                      missed
                    </span>
                  </div>
                  <ChevronDown
                    size={16}
                    className={`${styles.calendarChevron} ${
                      mobileCalendarOpen ? styles.calendarChevronOpen : ''
                    }`}
                  />
                </button>

                <div
                  className={`${styles.calendarBody} ${
                    mobileCalendarOpen ? styles.calendarBodyOpen : ''
                  }`}
                >
                  <div className={styles.statsRow}>
                    <div className={styles.statTile}>
                      <span className={styles.statValue}>
                        {currentStreak} {currentStreak === 1 ? 'day' : 'days'}
                      </span>
                      <span className={styles.statLabel}>Current Streak</span>
                    </div>
                    <div className={styles.statTile}>
                      <span className={styles.statValue}>
                        {monthSummary.tracked > 0 ? `${monthSummary.consistencyPct}%` : 'Active'}
                      </span>
                      <span className={styles.statLabel}>
                        {monthSummary.done} done · {monthSummary.partial} partial ·{' '}
                        {monthSummary.missed} missed
                      </span>
                    </div>
                  </div>

                  <div className={styles.calMonthHeader}>
                    <button
                      type="button"
                      className={styles.calNavBtn}
                      onClick={goPrevMonth}
                      aria-label="Previous month"
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <span className={styles.calMonthLabel}>
                      {formatMonthYear(viewYear, viewMonth)}
                    </span>
                    <button
                      type="button"
                      className={styles.calNavBtn}
                      onClick={goNextMonth}
                      disabled={isAtCurrentMonth}
                      aria-label="Next month"
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>

                  <div className={styles.calWeekdayRow}>
                    {WEEKDAY_LABELS.map((lbl) => (
                      <span key={lbl} className={styles.calWeekday}>
                        {lbl}
                      </span>
                    ))}
                  </div>

                  <div className={styles.calGrid}>
                    {calendarCells.map((cell) => {
                      if (cell.kind === 'blank') {
                        return (
                          <div key={cell.key} className={styles.calBlank} aria-hidden="true" />
                        );
                      }

                      const isSelected = cell.dateKey === selectedDate;
                      const isTodayCell = cell.dateKey === todayKey;

                      const markClass =
                        cell.mark === 'done'
                          ? styles.calDayDone
                          : cell.mark === 'partial'
                          ? styles.calDayPartial
                          : cell.mark === 'missed'
                          ? styles.calDayMissed
                          : isTodayCell
                          ? styles.calDayTodayPending
                          : styles.calDayUntracked;

                      const statusTitle =
                        cell.mark === 'done'
                          ? `${formatHumanDate(cell.dateKey)}: Done (${cell.completedCount}/${cell.totalCount})`
                          : cell.mark === 'partial'
                          ? `${formatHumanDate(cell.dateKey)}: Partial (${cell.completedCount}/${cell.totalCount})`
                          : cell.mark === 'missed'
                          ? `${formatHumanDate(cell.dateKey)}: Missed (0/${cell.totalCount})`
                          : isTodayCell
                          ? `Today (${cell.completedCount}/${cell.totalCount})`
                          : formatHumanDate(cell.dateKey);

                      return (
                        <button
                          key={cell.key}
                          type="button"
                          disabled={cell.isFuture}
                          onClick={() => setSelectedDate(cell.dateKey)}
                          title={statusTitle}
                          aria-label={statusTitle}
                          aria-pressed={isSelected}
                          className={`${styles.calDayBtn} ${markClass} ${
                            isSelected ? styles.calDaySelected : ''
                          } ${isTodayCell ? styles.calDayIsToday : ''}`}
                        >
                          <span className={styles.calDayNum}>{cell.dayNumber}</span>
                          <span className={styles.calDayIndicator} aria-hidden="true">
                            {cell.mark === 'done' ? (
                              <span className={`${styles.statusDot} ${styles.dotDone}`} />
                            ) : cell.mark === 'partial' ? (
                              <span className={`${styles.statusDot} ${styles.dotPartial}`} />
                            ) : cell.mark === 'missed' ? (
                              <span className={`${styles.statusDot} ${styles.dotMissed}`} />
                            ) : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className={styles.calLegend}>
                    <span className={styles.legendItem}>
                      <span className={`${styles.statusDot} ${styles.dotDone}`} />
                      <span>Done</span>
                    </span>
                    <span className={styles.legendItem}>
                      <span className={`${styles.statusDot} ${styles.dotPartial}`} />
                      <span>Partial</span>
                    </span>
                    <span className={styles.legendItem}>
                      <span className={`${styles.statusDot} ${styles.dotMissed}`} />
                      <span>Missed</span>
                    </span>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {modalOpen && (
        <div className={styles.modalOverlay} onClick={() => setModalOpen(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle}>
                {editingBlock ? 'Edit Routine Block' : 'Add Routine Block'}
              </h3>
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => setModalOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <form className={styles.form} onSubmit={handleSaveBlock}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="routine-time-range">
                  Time Window
                </label>
                <input
                  id="routine-time-range"
                  type="text"
                  className={styles.input}
                  value={formTimeRange}
                  onChange={(e) => setFormTimeRange(e.target.value)}
                  placeholder="e.g. 7:00 – 8:00 AM"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="routine-title">
                  Block Title
                </label>
                <input
                  id="routine-title"
                  type="text"
                  className={styles.input}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g. Deep Focus Block"
                  autoFocus
                  required
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="routine-sublabel">
                  Subtitle (Optional)
                </label>
                <input
                  id="routine-sublabel"
                  type="text"
                  className={styles.input}
                  value={formSubLabel}
                  onChange={(e) => setFormSubLabel(e.target.value)}
                  placeholder="Optional context note"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="routine-steps">
                  Checklist Steps (One per line)
                </label>
                <textarea
                  id="routine-steps"
                  rows={4}
                  className={styles.textarea}
                  value={formStepsText}
                  onChange={(e) => setFormStepsText(e.target.value)}
                  placeholder={'Review top 3 priorities\nSilence phone notifications'}
                />
              </div>

              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnGhost} onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className={styles.btnPrimary}>
                  {editingBlock ? 'Save Changes' : 'Add Block'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── AI Routine, Dream & Task Builder Modal ── */}
      {aiModalOpen && (
        <div className={styles.modalBackdrop} onClick={() => !aiBuilding && setAiModalOpen(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div>
                <h2 className={styles.modalTitle}>Build Your Routine with AI</h2>
                <p className={styles.aiModalSub}>
                  Describe your wake-up time, priorities, study or work focus, and what you want to
                  achieve. AI will build your full schedule—plus optional Dream, Goal, and Tasks.
                </p>
              </div>
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => !aiBuilding && setAiModalOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <form className={styles.modalForm} onSubmit={handleBuildRoutineWithAI}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="ai-routine-prompt">
                  What kind of routine &amp; plan do you want?
                </label>
                <textarea
                  id="ai-routine-prompt"
                  rows={4}
                  className={styles.textarea}
                  value={aiPromptText}
                  onChange={(e) => setAiPromptText(e.target.value)}
                  placeholder="e.g. I wake up at 6:30 AM. I want morning exercise, 1 hour of English practice, 3 hours building my indie game, afternoon study, and wind down by 9:30 PM."
                  autoFocus
                  required
                />
              </div>

              <div className={styles.aiSampleChips}>
                {[
                  'Wake at 7 AM, workout, English study, deep project work, evening reading',
                  'Build a routine + dream + tasks to launch my own indie game',
                  'Calm ADHD-friendly student & creative schedule starting at 8 AM',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className={styles.aiSampleChip}
                    onClick={() => setAiPromptText(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <label className={styles.aiCheckboxRow}>
                <input
                  type="checkbox"
                  checked={aiIncludeExtras}
                  onChange={(e) => setAiIncludeExtras(e.target.checked)}
                />
                <span>Also create matching Dream, 90-Day Goal, and starter Tasks</span>
              </label>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={aiBuilding}
                  onClick={() => setAiModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.btnPrimary}
                  disabled={!aiPromptText.trim() || aiBuilding}
                >
                  {aiBuilding ? 'Building Your Routine…' : 'Create Routine'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {aiBannerMsg && (
        <div className="chatgptToast" role="status" aria-live="polite">
          <span>{aiBannerMsg}</span>
        </div>
      )}
    </div>
  );
}
