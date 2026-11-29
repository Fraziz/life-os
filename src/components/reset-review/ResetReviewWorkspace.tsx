'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Play,
  Trash2,
} from 'lucide-react';
import { useTasks } from '@/context/TaskContext';
import { useTodayPlan } from '@/context/TodayPlanContext';
import { useProjects } from '@/context/ProjectContext';
import { useGoals } from '@/context/GoalContext';
import { useInbox } from '@/context/InboxContext';
import { useFocus } from '@/context/FocusContext';
import { useHabits } from '@/context/HabitContext';
import { useReview } from '@/context/ReviewContext';
import { useSettings } from '@/context/SettingsContext';
import { useConfirm } from '@/context/ConfirmContext';
import { makeTaskEasierSteps } from '@/utils/makeTaskEasier';
import { draftWeeklyReviewWithAI } from '@/utils/aiEngine';
import {
  playSubtaskTick,
  playSuccessChime,
  triggerDopamineBurst,
} from '@/utils/soundAndDopamine';
import PageSkeleton from '@/components/ui/PageSkeleton';
import type { Task } from '@/types';
import styles from './ResetReviewWorkspace.module.css';

export type ResetReviewMode = 'reset' | 'review' | 'archive';

interface ResetReviewWorkspaceProps {
  initialMode: 'reset' | 'review';
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addLocalDaysKey(base: Date, days: number): string {
  const copy = new Date(base);
  copy.setDate(copy.getDate() + days);
  return toLocalDateKey(copy);
}

function formatShortDateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatFocusDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export default function ResetReviewWorkspace({ initialMode }: ResetReviewWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const {
    tasks,
    addTask,
    updateTask,
    toggleTaskDone,
    toggleSubtask,
    deleteTask,
    addSubtask,
    breakdownTask,
    isLoaded: tasksLoaded,
  } = useTasks();

  const {
    todayPlan,
    removeFromToday,
    setMainFocus,
    isLoaded: planLoaded,
  } = useTodayPlan();

  const { projects, activeProjects, isLoaded: projectsLoaded } = useProjects();
  const { activeGoals, isLoaded: goalsLoaded } = useGoals();
  const {
    activeItems: inboxItems,
    quickDump,
    deleteInboxItem,
    isLoaded: inboxLoaded,
  } = useInbox();
  const {
    focusHistory,
    selectFocusTask,
    setTimerMode,
    startTimer,
    isLoaded: focusLoaded,
  } = useFocus();
  const { habits, getWeeklyCompletionsCount, isLoaded: habitsLoaded } = useHabits();
  const {
    reviews,
    saveWeeklyReview,
    deleteWeeklyReview,
    isLoaded: reviewLoaded,
  } = useReview();
  const { settings } = useSettings();
  const { confirm: confirmDialog } = useConfirm();

  const paramTab = searchParams.get('tab');
  const [mode, setMode] = useState<ResetReviewMode>(() => {
    if (paramTab === 'archive') return 'archive';
    if (paramTab === 'review') return 'review';
    if (paramTab === 'reset') return 'reset';
    return initialMode;
  });

  const switchMode = (next: ResetReviewMode) => {
    setMode(next);
    if (typeof window !== 'undefined') {
      const targetUrl =
        next === 'reset'
          ? '/reset'
          : next === 'archive'
          ? '/review?tab=archive'
          : '/review';
      window.history.replaceState(null, '', targetUrl);
    }
  };

  // Shared calm status notice
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // Local calendar anchors
  const { todayStr, tomorrowStr, nextWeekStr, weekStartStr, weekEndStr } = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    const day = start.getDay();
    const diff = start.getDate() - day + (day === 0 ? -6 : 1);
    start.setDate(diff);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);

    return {
      todayStr: toLocalDateKey(now),
      tomorrowStr: addLocalDaysKey(now, 1),
      nextWeekStr: addLocalDaysKey(now, 7),
      weekStartStr: toLocalDateKey(start),
      weekEndStr: toLocalDateKey(end),
    };
  }, []);

  // =========================================================================
  // MENTAL RESET STATE (1 Calm Step at a Time)
  // =========================================================================
  const [resetStep, setResetStep] = useState<1 | 2 | 3 | 4>(1);
  const [dumpInput, setDumpInput] = useState('');
  const [capturedThoughts, setCapturedThoughts] = useState<string[]>([]);
  const [showIndividualTriage, setShowIndividualTriage] = useState(false);
  const [selectedPriorityId, setSelectedPriorityId] = useState<string>('');
  const [newPriorityTitle, setNewPriorityTitle] = useState('');
  const [customTinyStep, setCustomTinyStep] = useState('');
  const [breakingStepsBusy, setBreakingStepsBusy] = useState(false);

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'done'),
    [tasks]
  );

  const priorityCandidates = useMemo(() => {
    const rank: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1 };
    return [...activeTasks]
      .sort((a, b) => {
        const aDo = a.tags?.includes('do-it-now') ? 1 : 0;
        const bDo = b.tags?.includes('do-it-now') ? 1 : 0;
        if (aDo !== bDo) return bDo - aDo;
        return (rank[b.priority] || 2) - (rank[a.priority] || 2);
      })
      .slice(0, 5);
  }, [activeTasks]);

  const effectivePriorityTask = useMemo(() => {
    if (selectedPriorityId) {
      return activeTasks.find((t) => t.id === selectedPriorityId) || null;
    }
    if (todayPlan.mainFocusTaskId) {
      const found = activeTasks.find((t) => t.id === todayPlan.mainFocusTaskId);
      if (found) return found;
    }
    return priorityCandidates[0] || null;
  }, [selectedPriorityId, todayPlan.mainFocusTaskId, activeTasks, priorityCandidates]);

  const todayOrOverdueTasks = useMemo(
    () =>
      activeTasks.filter(
        (t) =>
          todayPlan.selectedTaskIds.includes(t.id) ||
          Boolean(t.dueDate && t.dueDate <= todayStr)
      ),
    [activeTasks, todayPlan.selectedTaskIds, todayStr]
  );

  const handleCaptureThought = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = dumpInput.trim();
    if (!clean) return;
    quickDump(clean, { isReminder: false });
    setCapturedThoughts((prev) => [clean, ...prev]);
    setDumpInput('');
    playSubtaskTick();
    flashNotice('Saved to Brain Dump');
  };

  const handlePostponeExtrasTomorrow = () => {
    const keepId = effectivePriorityTask?.id;
    const targets = todayOrOverdueTasks.filter((t) => t.id !== keepId);
    if (targets.length === 0) {
      flashNotice('Schedule is already light');
      return;
    }
    targets.forEach((t) => {
      removeFromToday(t.id);
      updateTask(t.id, { dueDate: tomorrowStr });
    });
    flashNotice(`Moved ${targets.length} ${targets.length === 1 ? 'task' : 'tasks'} to Tomorrow`);
  };

  const handleParkExtrasInBacklog = async () => {
    const keepId = effectivePriorityTask?.id;
    const targets = todayOrOverdueTasks.filter((t) => t.id !== keepId);
    if (targets.length === 0) {
      flashNotice('No extra tasks to park');
      return;
    }
    const ok = await confirmDialog({
      title: 'Park Extras in Backlog',
      message: `Move ${targets.length} non-priority ${
        targets.length === 1 ? 'task' : 'tasks'
      } off Today into Backlog so you can breathe?`,
      confirmLabel: 'Park in Backlog',
      isDestructive: false,
    });
    if (!ok) return;

    targets.forEach((t) => {
      removeFromToday(t.id);
      updateTask(t.id, { status: 'backlog', dueDate: undefined });
    });
    flashNotice(`Parked ${targets.length} ${targets.length === 1 ? 'task' : 'tasks'} in Backlog`);
  };

  const handleKeepSinglePriority = () => {
    if (!effectivePriorityTask) {
      setResetStep(3);
      return;
    }
    setMainFocus(effectivePriorityTask.id);
    todayOrOverdueTasks
      .filter((t) => t.id !== effectivePriorityTask.id)
      .forEach((t) => removeFromToday(t.id));
    flashNotice(`Kept only "${effectivePriorityTask.title}" for Today`);
  };

  const handleSelectPriority = (task: Task) => {
    setSelectedPriorityId(task.id);
    setMainFocus(task.id);
    const nextTags = Array.from(new Set([...(task.tags || []), 'do-it-now']));
    tasks
      .filter((t) => t.id !== task.id && t.tags?.includes('do-it-now'))
      .forEach((t) =>
        updateTask(t.id, { tags: (t.tags || []).filter((tg) => tg !== 'do-it-now') })
      );
    updateTask(task.id, {
      dueDate: todayStr,
      status: task.status === 'backlog' ? 'todo' : task.status,
      tags: nextTags,
    });
    flashNotice('Priority selected');
  };

  const handleCreatePriority = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPriorityTitle.trim();
    if (!clean) return;

    tasks
      .filter((t) => t.tags?.includes('do-it-now'))
      .forEach((t) =>
        updateTask(t.id, { tags: (t.tags || []).filter((tg) => tg !== 'do-it-now') })
      );

    const created = addTask({
      title: clean,
      priority: 'high',
      status: 'todo',
      dueDate: todayStr,
      tags: ['do-it-now'],
      subtasks: [],
    });
    setSelectedPriorityId(created.id);
    setMainFocus(created.id);
    setNewPriorityTitle('');
    playSuccessChime();
    flashNotice('Priority set for today');
    setResetStep(4);
  };

  const handleBreakIntoSteps = async () => {
    if (!effectivePriorityTask || breakingStepsBusy) return;
    setBreakingStepsBusy(true);
    try {
      const { steps } = await makeTaskEasierSteps(effectivePriorityTask, settings.aiSettings);
      breakdownTask(effectivePriorityTask.id, steps);
      playSubtaskTick();
      flashNotice('Broken into starter steps');
    } finally {
      setBreakingStepsBusy(false);
    }
  };

  const handleAddCustomTinyStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectivePriorityTask || !customTinyStep.trim()) return;
    addSubtask(effectivePriorityTask.id, customTinyStep.trim(), 5);
    setCustomTinyStep('');
    playSubtaskTick();
    flashNotice('Starter step added');
  };

  const handleStartGentleFocus = () => {
    if (effectivePriorityTask) {
      selectFocusTask(effectivePriorityTask);
    }
    setTimerMode('pomodoro', 10);
    startTimer();
    router.push('/focus');
  };

  // =========================================================================
  // WEEKLY REVIEW STATE (3 Effortless Steps)
  // =========================================================================
  const [reviewStep, setReviewStep] = useState<1 | 2 | 3>(1);
  const [customWins, setCustomWins] = useState<string[]>([]);
  const [customWinInput, setCustomWinInput] = useState('');
  const [showAllOpenTasks, setShowAllOpenTasks] = useState(false);

  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [nextWeekFocusNote, setNextWeekFocusNote] = useState('');
  const [showReflectionNotes, setShowReflectionNotes] = useState(false);
  const [reflectionWentWell, setReflectionWentWell] = useState('');
  const [reflectionFriction, setReflectionFriction] = useState('');
  const [reflectionShouldChange, setReflectionShouldChange] = useState('');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const completedTasksThisWeek = useMemo(() => {
    return tasks
      .filter((t) => {
        if (t.status !== 'done') return false;
        const comp = t.completedAt || t.updatedAt;
        return !comp || comp.slice(0, 10) >= weekStartStr;
      })
      .sort((a, b) =>
        (b.completedAt || b.updatedAt || '').localeCompare(a.completedAt || a.updatedAt || '')
      );
  }, [tasks, weekStartStr]);

  const focusSessionsThisWeek = useMemo(
    () => focusHistory.filter((s) => s.completedAt && s.completedAt.slice(0, 10) >= weekStartStr),
    [focusHistory, weekStartStr]
  );

  const focusMinutesThisWeek = useMemo(
    () => focusSessionsThisWeek.reduce((acc, s) => acc + (s.durationMinutes || 0), 0),
    [focusSessionsThisWeek]
  );

  const habitStats = useMemo(() => {
    if (habits.length === 0) {
      return { hasHabits: false, pct: 0, actual: 0, expected: 0 };
    }
    let expected = 0;
    let actual = 0;
    habits.forEach((h) => {
      expected += h.targetCount || 1;
      actual += getWeeklyCompletionsCount(h.id);
    });
    const pct = expected > 0 ? Math.min(100, Math.round((actual / expected) * 100)) : 0;
    return { hasHabits: true, pct, actual, expected };
  }, [habits, getWeeklyCompletionsCount]);

  const sortedOpenTasks = useMemo(
    () =>
      [...activeTasks].sort((a, b) =>
        (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99')
      ),
    [activeTasks]
  );

  const overdueReviewTasks = useMemo(
    () => sortedOpenTasks.filter((t) => Boolean(t.dueDate && t.dueDate < todayStr)),
    [sortedOpenTasks, todayStr]
  );

  const displayedReviewTasks = showAllOpenTasks
    ? sortedOpenTasks
    : sortedOpenTasks.slice(0, 6);

  const handleAddCustomWin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customWinInput.trim();
    if (!clean) return;
    setCustomWins((prev) => [clean, ...prev]);
    setCustomWinInput('');
    playSubtaskTick();
  };

  const handleBatchPushOverdue = () => {
    if (overdueReviewTasks.length === 0) return;
    overdueReviewTasks.forEach((t) => updateTask(t.id, { dueDate: nextWeekStr }));
    flashNotice(`Rescheduled ${overdueReviewTasks.length} earlier tasks +7 days`);
  };

  const handlePromoteInboxToTask = (id: string, content: string) => {
    addTask({
      title: content.trim(),
      priority: 'medium',
      status: 'todo',
      tags: [],
      subtasks: [],
    });
    deleteInboxItem(id);
    playSubtaskTick();
    flashNotice('Converted to task');
  };

  const toggleProjectSelection = (projectId: string) => {
    setSelectedProjectIds((prev) => {
      if (prev.includes(projectId)) return prev.filter((id) => id !== projectId);
      if (prev.length >= 3) return [...prev.slice(1), projectId];
      return [...prev, projectId];
    });
  };

  const handleAiDraft = async () => {
    setAiDrafting(true);
    setShowReflectionNotes(true);
    try {
      const topGoal = activeGoals[0]?.title;
      const allWinTitles = [
        ...customWins,
        ...completedTasksThisWeek.map((t) => t.title),
      ];
      const draft = await draftWeeklyReviewWithAI(
        {
          completedTaskCount: allWinTitles.length,
          completedTaskTitles: allWinTitles,
          focusMinutes: focusMinutesThisWeek,
          habitStreak: habitStats.actual,
          activeGoalCount: activeGoals.length,
          topGoalTitle: topGoal,
        },
        settings.aiSettings
      );
      if (draft.nextWeekFocus) setNextWeekFocusNote(draft.nextWeekFocus);
      if (draft.wentWell) setReflectionWentWell(draft.wentWell);
      if (draft.didNotGoWell) setReflectionFriction(draft.didNotGoWell);
      if (draft.shouldChange) setReflectionShouldChange(draft.shouldChange);
      flashNotice('Drafted weekly reflection');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleFinalizeReview = (e: React.FormEvent) => {
    e.preventDefault();
    const chosenProjects = activeProjects.filter((p) => selectedProjectIds.includes(p.id));
    const projectTitles = chosenProjects.map((p) => p.title).join(', ');
    const combinedWins = [
      ...customWins,
      ...completedTasksThisWeek.map((t) => t.title),
    ].slice(0, 6);

    saveWeeklyReview({
      weekStartDate: weekStartStr,
      weekEndDate: weekEndStr,
      completedTaskCount: completedTasksThisWeek.length + customWins.length,
      openTaskCount: activeTasks.length,
      focusMinutesLogged: focusMinutesThisWeek,
      goalsProgressedCount: chosenProjects.length,
      projectsProgressedCount: chosenProjects.length,
      habitsConsistencyRate: habitStats.hasHabits ? habitStats.pct : 0,
      importantWins: combinedWins,
      wentWell:
        reflectionWentWell.trim() ||
        'Maintained steady momentum across focus blocks and priorities.',
      didNotGoWell:
        reflectionFriction.trim() ||
        'Cleared extra commitments to keep cognitive load sustainable.',
      shouldChange:
        reflectionShouldChange.trim() ||
        'Protect one clear daily priority before opening secondary tasks.',
      nextWeekFocus:
        nextWeekFocusNote.trim() ||
        (projectTitles
          ? `Focus projects: ${projectTitles}`
          : 'Move primary active goal one milestone forward.'),
    });

    playSuccessChime();
    triggerDopamineBurst();
    flashNotice('Weekly review saved');
    setReviewStep(1);
    setCustomWins([]);
    setSelectedProjectIds([]);
    setNextWeekFocusNote('');
    setReflectionWentWell('');
    setReflectionFriction('');
    setReflectionShouldChange('');
    setShowReflectionNotes(false);
    switchMode('archive');
  };

  const isDataReady =
    tasksLoaded &&
    planLoaded &&
    projectsLoaded &&
    goalsLoaded &&
    inboxLoaded &&
    focusLoaded &&
    habitsLoaded &&
    reviewLoaded;

  if (!isDataReady) {
    return <PageSkeleton variant="default" cardsCount={2} showMetrics={false} showControls={true} />;
  }

  const incompleteSubtasks = (effectivePriorityTask?.subtasks || []).filter((s) => !s.completed);

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        {/* ── Unified Minimalist Toolbar ── */}
        <div className={styles.topBar}>
          <div className={styles.modeTabs} role="tablist" aria-label="Reset and Review modes">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'reset'}
              className={`${styles.modeTab} ${mode === 'reset' ? styles.modeTabActive : ''}`}
              onClick={() => switchMode('reset')}
            >
              Mental Reset
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'review'}
              className={`${styles.modeTab} ${mode === 'review' ? styles.modeTabActive : ''}`}
              onClick={() => switchMode('review')}
            >
              Weekly Review
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'archive'}
              className={`${styles.modeTab} ${mode === 'archive' ? styles.modeTabActive : ''}`}
              onClick={() => switchMode('archive')}
            >
              Past Reviews{reviews.length > 0 ? ` (${reviews.length})` : ''}
            </button>
          </div>

          <div className={styles.topBarRight}>
            {statusNotice && (
              <span className={styles.noticePill} role="status" aria-live="polite">
                {statusNotice}
              </span>
            )}
            <Link href="/" className={styles.backTodayBtn}>
              <ArrowLeft size={13} />
              <span>Today</span>
            </Link>
          </div>
        </div>

        {/* =================================================================
            MODE 1: MENTAL RESET (1 Calm Step at a Time)
            ================================================================= */}
        {mode === 'reset' && (
          <div className={styles.flowWrap}>
            <nav className={styles.stepper} aria-label="Mental Reset steps">
              {(
                [
                  { id: 1, label: '1 · Unload' },
                  { id: 2, label: '2 · Let Go' },
                  { id: 3, label: '3 · One Priority' },
                  { id: 4, label: '4 · Tiny Start' },
                ] as const
              ).map((s) => {
                const isActive = resetStep === s.id;
                const isCompleted = resetStep > s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`${styles.stepPill} ${isActive ? styles.stepPillActive : ''} ${
                      isCompleted ? styles.stepPillDone : ''
                    }`}
                    onClick={() => setResetStep(s.id)}
                  >
                    {isCompleted && <span className={styles.stepDoneDot} aria-hidden="true" />}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* STEP 1: Unload Working Memory */}
            {resetStep === 1 && (
              <section className={styles.focusCard}>
                <div className={styles.cardHeader}>
                  <span className={styles.eyebrow}>Step 1 of 4 · Optional</span>
                  <h1 className={styles.cardTitle}>Unload what is crowding your head</h1>
                  <p className={styles.cardDesc}>
                    Write down racing thoughts, worries, or loose reminders. They go straight to
                    Brain Dump so your working memory doesn&apos;t have to hold them.
                  </p>
                </div>

                <form onSubmit={handleCaptureThought} className={styles.inlineForm}>
                  <input
                    type="text"
                    value={dumpInput}
                    onChange={(e) => setDumpInput(e.target.value)}
                    placeholder="Type a thought and press Enter..."
                    className={styles.textInput}
                    autoFocus
                  />
                  <button
                    type="submit"
                    className={styles.btnSecondary}
                    disabled={!dumpInput.trim()}
                  >
                    Save
                  </button>
                </form>

                {capturedThoughts.length > 0 && (
                  <div className={styles.chipRow}>
                    {capturedThoughts.map((item, idx) => (
                      <span key={`${idx}-${item}`} className={styles.neutralChip}>
                        <span className={styles.chipDot} />
                        <span>{item}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => setResetStep(3)}
                  >
                    Skip to choosing 1 priority
                  </button>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={() => setResetStep(2)}
                  >
                    <span>Next: Lower Pressure</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </section>
            )}

            {/* STEP 2: Lower Schedule Pressure */}
            {resetStep === 2 && (
              <section className={styles.focusCard}>
                <div className={styles.cardHeader}>
                  <span className={styles.eyebrow}>Step 2 of 4 · Zero-Guilt Relief</span>
                  <h1 className={styles.cardTitle}>Let go of nonessential pressure today</h1>
                  <p className={styles.cardDesc}>
                    {todayOrOverdueTasks.length > 0
                      ? `You have ${todayOrOverdueTasks.length} unfinished ${
                          todayOrOverdueTasks.length === 1 ? 'task' : 'tasks'
                        } scheduled for today or earlier. Clear the runway with one click—nothing is deleted.`
                      : 'Your today schedule has no extra overdue tasks piling up.'}
                  </p>
                </div>

                <div className={styles.presetGrid}>
                  <button
                    type="button"
                    className={styles.presetCardBtn}
                    onClick={handlePostponeExtrasTomorrow}
                  >
                    <span className={styles.presetTitle}>Move Extras to Tomorrow</span>
                    <span className={styles.presetSub}>
                      Reschedules non-priority tasks to tomorrow
                    </span>
                  </button>

                  <button
                    type="button"
                    className={styles.presetCardBtn}
                    onClick={handleKeepSinglePriority}
                  >
                    <span className={styles.presetTitle}>Keep Only 1 Priority</span>
                    <span className={styles.presetSub}>
                      Clears secondary tasks from Today&apos;s plan
                    </span>
                  </button>

                  <button
                    type="button"
                    className={styles.presetCardBtn}
                    onClick={() => void handleParkExtrasInBacklog()}
                  >
                    <span className={styles.presetTitle}>Park Extras in Backlog</span>
                    <span className={styles.presetSub}>
                      Removes due-date pressure until you&apos;re ready
                    </span>
                  </button>
                </div>

                {todayOrOverdueTasks.length > 0 && (
                  <div className={styles.disclosureBlock}>
                    <button
                      type="button"
                      className={styles.disclosureToggle}
                      onClick={() => setShowIndividualTriage((v) => !v)}
                      aria-expanded={showIndividualTriage}
                    >
                      <span>
                        {showIndividualTriage
                          ? 'Hide individual tasks'
                          : `Triage individual tasks (${todayOrOverdueTasks.length})`}
                      </span>
                      {showIndividualTriage ? (
                        <ChevronUp size={14} />
                      ) : (
                        <ChevronDown size={14} />
                      )}
                    </button>

                    {showIndividualTriage && (
                      <div className={styles.compactList}>
                        {todayOrOverdueTasks.map((t) => {
                          const isPast = Boolean(t.dueDate && t.dueDate < todayStr);
                          return (
                            <div key={t.id} className={styles.compactRow}>
                              <div className={styles.compactRowMain}>
                                <span className={styles.compactRowTitle}>{t.title}</span>
                                <span className={styles.compactRowMeta}>
                                  {isPast && t.dueDate
                                    ? `From ${formatShortDateLabel(t.dueDate)}`
                                    : 'Today'}
                                </span>
                              </div>
                              <div className={styles.compactRowActions}>
                                <button
                                  type="button"
                                  className={styles.rowPillBtn}
                                  onClick={() => toggleTaskDone(t.id)}
                                >
                                  Done
                                </button>
                                <button
                                  type="button"
                                  className={styles.rowPillBtn}
                                  onClick={() => {
                                    removeFromToday(t.id);
                                    updateTask(t.id, { dueDate: tomorrowStr });
                                  }}
                                >
                                  Tomorrow
                                </button>
                                <button
                                  type="button"
                                  className={styles.rowPillBtn}
                                  onClick={() => {
                                    removeFromToday(t.id);
                                    updateTask(t.id, { status: 'backlog', dueDate: undefined });
                                  }}
                                >
                                  Backlog
                                </button>
                                <button
                                  type="button"
                                  className={`${styles.rowPillBtn} ${styles.rowPillDanger}`}
                                  onClick={() => {
                                    deleteTask(t.id);
                                    removeFromToday(t.id);
                                  }}
                                >
                                  Drop
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => setResetStep(1)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={() => setResetStep(3)}
                  >
                    <span>Next: Choose 1 Priority</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </section>
            )}

            {/* STEP 3: Choose One Priority */}
            {resetStep === 3 && (
              <section className={styles.focusCard}>
                <div className={styles.cardHeader}>
                  <span className={styles.eyebrow}>Step 3 of 4 · Single Focus</span>
                  <h1 className={styles.cardTitle}>
                    If you only moved one thing forward today, what matters most?
                  </h1>
                  <p className={styles.cardDesc}>
                    Pick one realistic priority below, or write a fresh, gentle one.
                  </p>
                </div>

                {priorityCandidates.length > 0 && (
                  <div className={styles.choiceList}>
                    {priorityCandidates.map((task) => {
                      const isSelected = effectivePriorityTask?.id === task.id;
                      const project = projects.find((p) => p.id === task.projectId);
                      return (
                        <button
                          key={task.id}
                          type="button"
                          className={`${styles.choiceRow} ${
                            isSelected ? styles.choiceRowActive : ''
                          }`}
                          onClick={() => handleSelectPriority(task)}
                        >
                          <span className={styles.radioCircle} />
                          <span className={styles.choiceTitle}>{task.title}</span>
                          <span className={styles.choiceMeta}>
                            {isSelected
                              ? 'Selected'
                              : project
                              ? project.title
                              : task.estimatedDuration
                              ? `${task.estimatedDuration}m`
                              : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <form onSubmit={handleCreatePriority} className={styles.inlineForm}>
                  <input
                    type="text"
                    value={newPriorityTitle}
                    onChange={(e) => setNewPriorityTitle(e.target.value)}
                    placeholder="Or write a new gentle priority for today..."
                    className={styles.textInput}
                  />
                  <button
                    type="submit"
                    className={styles.btnSecondary}
                    disabled={!newPriorityTitle.trim()}
                  >
                    Set Priority
                  </button>
                </form>

                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => setResetStep(2)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={() => setResetStep(4)}
                    disabled={!effectivePriorityTask}
                  >
                    <span>Next: Make It Tiny</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </section>
            )}

            {/* STEP 4: Tiny First Step & Gentle Launch */}
            {resetStep === 4 && (
              <section className={styles.focusCard}>
                <div className={styles.cardHeader}>
                  <span className={styles.eyebrow}>Step 4 of 4 · Effortless Start</span>
                  <h1 className={styles.cardTitle}>
                    {effectivePriorityTask
                      ? effectivePriorityTask.title
                      : 'Choose one 2-minute starter step'}
                  </h1>
                  <p className={styles.cardDesc}>
                    Shrink the very first action until there is zero friction—like opening the file
                    or writing three bullet points—then start a calm 10-minute session.
                  </p>
                </div>

                {effectivePriorityTask ? (
                  <>
                    {incompleteSubtasks.length > 0 ? (
                      <div className={styles.subtaskList}>
                        {incompleteSubtasks.slice(0, 4).map((sub, idx) => (
                          <button
                            key={sub.id}
                            type="button"
                            className={`${styles.subtaskRow} ${
                              idx === 0 ? styles.subtaskRowFirst : ''
                            }`}
                            onClick={() => toggleSubtask(effectivePriorityTask.id, sub.id)}
                          >
                            <span className={styles.checkboxSquare} />
                            <span className={styles.subtaskText}>{sub.title}</span>
                            {idx === 0 && (
                              <span className={styles.firstStepPill}>Start here</span>
                            )}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className={styles.emptyMicroBox}>
                        <span>No starter steps yet. Generate tiny micro-steps or add one below.</span>
                        <button
                          type="button"
                          className={styles.btnSecondary}
                          disabled={breakingStepsBusy}
                          onClick={() => void handleBreakIntoSteps()}
                        >
                          {breakingStepsBusy ? 'Breaking down…' : 'Break Into Steps'}
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleAddCustomTinyStep} className={styles.inlineForm}>
                      <input
                        type="text"
                        value={customTinyStep}
                        onChange={(e) => setCustomTinyStep(e.target.value)}
                        placeholder="Add a 2-minute starter step..."
                        className={styles.textInput}
                      />
                      <button
                        type="submit"
                        className={styles.btnSecondary}
                        disabled={!customTinyStep.trim()}
                      >
                        Add Step
                      </button>
                    </form>
                  </>
                ) : (
                  <p className={styles.cardDesc}>
                    Select or create a priority in Step 3 first.
                  </p>
                )}

                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => setResetStep(3)}
                  >
                    Back
                  </button>
                  <div className={styles.footerActionsRight}>
                    <Link href="/" className={styles.btnSecondary}>
                      Done for Now
                    </Link>
                    <button
                      type="button"
                      className={styles.btnPrimary}
                      onClick={handleStartGentleFocus}
                      disabled={!effectivePriorityTask}
                    >
                      <Play size={13} />
                      <span>Start 10m Gentle Focus</span>
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        )}

        {/* =================================================================
            MODE 2: WEEKLY REVIEW (3 Calm, Low-Friction Steps)
            ================================================================= */}
        {mode === 'review' && (
          <div className={styles.flowWrap}>
            {/* Quiet Compact Metrics Strip */}
            <section className={styles.metricsStrip} aria-label="Weekly summary">
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>
                  Week · {formatShortDateLabel(weekStartStr)}–{formatShortDateLabel(weekEndStr)}
                </span>
                <span className={styles.metricValue}>
                  {completedTasksThisWeek.length + customWins.length} wins
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>Focus Logged</span>
                <span className={styles.metricValue}>
                  {formatFocusDuration(focusMinutesThisWeek)}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>Habits</span>
                <span className={styles.metricValue}>
                  {habitStats.hasHabits ? `${habitStats.pct}%` : '—'}
                </span>
              </div>
              <div className={styles.metricCell}>
                <span className={styles.metricLabel}>Open Queue</span>
                <span className={styles.metricValue}>{activeTasks.length}</span>
              </div>
            </section>

            {/* 3-Step Stepper */}
            <nav className={styles.stepper} aria-label="Weekly Review steps">
              {(
                [
                  { id: 1, label: '1 · Wins' },
                  {
                    id: 2,
                    label: `2 · Clear Loose Ends (${activeTasks.length + inboxItems.length})`,
                  },
                  { id: 3, label: '3 · Next Week' },
                ] as const
              ).map((s) => {
                const isActive = reviewStep === s.id;
                const isCompleted = reviewStep > s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`${styles.stepPill} ${isActive ? styles.stepPillActive : ''} ${
                      isCompleted ? styles.stepPillDone : ''
                    }`}
                    onClick={() => setReviewStep(s.id)}
                  >
                    {isCompleted && <span className={styles.stepDoneDot} aria-hidden="true" />}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* REVIEW STEP 1: Acknowledge Wins */}
            {reviewStep === 1 && (
              <section className={styles.focusCard}>
                <div className={styles.cardHeader}>
                  <span className={styles.eyebrow}>Step 1 of 3 · Acknowledge Progress</span>
                  <h1 className={styles.cardTitle}>Celebrate what you moved forward this week</h1>
                  <p className={styles.cardDesc}>
                    ADHD brains often gloss over completed work. Pause to recognize what you got
                    done—and jot down any off-list wins too.
                  </p>
                </div>

                <form onSubmit={handleAddCustomWin} className={styles.inlineForm}>
                  <input
                    type="text"
                    value={customWinInput}
                    onChange={(e) => setCustomWinInput(e.target.value)}
                    placeholder="Add an off-list win from this week..."
                    className={styles.textInput}
                  />
                  <button
                    type="submit"
                    className={styles.btnSecondary}
                    disabled={!customWinInput.trim()}
                  >
                    Add Win
                  </button>
                </form>

                {customWins.length === 0 && completedTasksThisWeek.length === 0 ? (
                  <div className={styles.sereneEmpty}>
                    No completed tasks recorded yet this week. Add any small personal win above or
                    continue to clear loose ends.
                  </div>
                ) : (
                  <div className={styles.compactList}>
                    {customWins.map((win, idx) => (
                      <div key={`win-${idx}`} className={styles.compactRow}>
                        <div className={styles.compactRowMain}>
                          <span className={styles.winDot} />
                          <span className={styles.compactRowTitle}>{win}</span>
                        </div>
                        <span className={styles.compactRowMeta}>Added win</span>
                      </div>
                    ))}

                    {completedTasksThisWeek.slice(0, 10).map((t) => (
                      <div key={t.id} className={styles.compactRow}>
                        <div className={styles.compactRowMain}>
                          <span className={styles.winDot} />
                          <span className={styles.compactRowTitle}>{t.title}</span>
                        </div>
                        <span className={styles.compactRowMeta}>Completed</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className={styles.cardFooter}>
                  <span className={styles.footerHint}>
                    {completedTasksThisWeek.length + customWins.length} total wins recognized
                  </span>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={(e) => {
                      playSuccessChime();
                      triggerDopamineBurst(e.clientX, e.clientY);
                      setReviewStep(2);
                    }}
                  >
                    <span>Next: Clear Loose Ends</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </section>
            )}

            {/* REVIEW STEP 2: Clear Loose Ends */}
            {reviewStep === 2 && (
              <section className={styles.focusCard}>
                <div className={styles.cardHeaderRow}>
                  <div className={styles.cardHeader}>
                    <span className={styles.eyebrow}>Step 2 of 3 · Clean Slate</span>
                    <h1 className={styles.cardTitle}>Sweep open tasks and Brain Dump</h1>
                    <p className={styles.cardDesc}>
                      Push forward what still matters, park maybes in Brain Dump, or drop stale
                      obligations without guilt.
                    </p>
                  </div>
                  {overdueReviewTasks.length > 0 && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={handleBatchPushOverdue}
                    >
                      Push {overdueReviewTasks.length} Earlier +7d
                    </button>
                  )}
                </div>

                {sortedOpenTasks.length === 0 && inboxItems.length === 0 ? (
                  <div className={styles.sereneEmpty}>
                    Your open tasks and Brain Dump are completely tidy.
                  </div>
                ) : (
                  <div className={styles.compactList}>
                    {displayedReviewTasks.map((t) => {
                      const isPast = Boolean(t.dueDate && t.dueDate < todayStr);
                      return (
                        <div key={t.id} className={styles.compactRow}>
                          <div className={styles.compactRowMain}>
                            <span className={styles.compactRowTitle}>{t.title}</span>
                            <span className={styles.compactRowMeta}>
                              {t.dueDate
                                ? isPast
                                  ? `From ${formatShortDateLabel(t.dueDate)}`
                                  : formatShortDateLabel(t.dueDate)
                                : 'Unscheduled'}
                            </span>
                          </div>
                          <div className={styles.compactRowActions}>
                            <button
                              type="button"
                              className={styles.rowPillBtn}
                              onClick={() => {
                                updateTask(t.id, { dueDate: nextWeekStr });
                                flashNotice('Rescheduled +7 days');
                              }}
                            >
                              +7d
                            </button>
                            <button
                              type="button"
                              className={styles.rowPillBtn}
                              onClick={() => {
                                quickDump(t.title, { isReminder: false });
                                deleteTask(t.id);
                                flashNotice('Moved to Brain Dump');
                              }}
                            >
                              Brain Dump
                            </button>
                            <button
                              type="button"
                              className={`${styles.rowPillBtn} ${styles.rowPillDanger}`}
                              onClick={() => {
                                deleteTask(t.id);
                                flashNotice('Cleared task');
                              }}
                            >
                              Drop
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {sortedOpenTasks.length > 6 && (
                      <button
                        type="button"
                        className={styles.disclosureToggle}
                        onClick={() => setShowAllOpenTasks((v) => !v)}
                      >
                        <span>
                          {showAllOpenTasks
                            ? 'Show fewer open tasks'
                            : `Show all ${sortedOpenTasks.length} open tasks`}
                        </span>
                      </button>
                    )}

                    {inboxItems.slice(0, 5).map((item) => (
                      <div key={item.id} className={styles.compactRow}>
                        <div className={styles.compactRowMain}>
                          <span className={styles.compactRowTitle}>{item.content}</span>
                          <span className={styles.compactRowMeta}>Brain Dump</span>
                        </div>
                        <div className={styles.compactRowActions}>
                          <button
                            type="button"
                            className={styles.rowPillBtn}
                            onClick={() => handlePromoteInboxToTask(item.id, item.content)}
                          >
                            Make Task
                          </button>
                          <button
                            type="button"
                            className={styles.rowPillBtn}
                            onClick={() => {
                              deleteInboxItem(item.id);
                              flashNotice('Cleared note');
                            }}
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => setReviewStep(1)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={() => setReviewStep(3)}
                  >
                    <span>Next: Plan Next Week</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </section>
            )}

            {/* REVIEW STEP 3: Lock In Next Week (No Wall of Textareas!) */}
            {reviewStep === 3 && (
              <form className={styles.focusCard} onSubmit={handleFinalizeReview}>
                <div className={styles.cardHeaderRow}>
                  <div className={styles.cardHeader}>
                    <span className={styles.eyebrow}>Step 3 of 3 · Direction</span>
                    <h1 className={styles.cardTitle}>Set a calm intention for next week</h1>
                    <p className={styles.cardDesc}>
                      Choose up to three active projects and name your single primary outcome.
                      Detailed reflection notes are optional.
                    </p>
                  </div>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() => void handleAiDraft()}
                    disabled={aiDrafting}
                  >
                    {aiDrafting ? 'Drafting…' : 'Auto-Draft Summary'}
                  </button>
                </div>

                {activeProjects.length > 0 && (
                  <div className={styles.fieldStack}>
                    <label className={styles.fieldLabel}>
                      Focus Projects ({selectedProjectIds.length}/3)
                    </label>
                    <div className={styles.projectPillGrid}>
                      {activeProjects.map((p) => {
                        const isSelected = selectedProjectIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            aria-pressed={isSelected}
                            className={`${styles.projectPill} ${
                              isSelected ? styles.projectPillActive : ''
                            }`}
                            onClick={() => toggleProjectSelection(p.id)}
                          >
                            <span className={styles.projectPillName}>{p.title}</span>
                            <span className={styles.projectPillPct}>
                              {isSelected ? 'Selected' : `${p.progress}%`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className={styles.fieldStack}>
                  <label className={styles.fieldLabel} htmlFor="next-week-intention">
                    #1 Outcome for Next Week
                  </label>
                  <input
                    id="next-week-intention"
                    type="text"
                    className={styles.textInput}
                    value={nextWeekFocusNote}
                    onChange={(e) => setNextWeekFocusNote(e.target.value)}
                    placeholder="What single outcome would make next week feel successful?"
                  />
                </div>

                <div className={styles.disclosureBlock}>
                  <button
                    type="button"
                    className={styles.disclosureToggle}
                    onClick={() => setShowReflectionNotes((v) => !v)}
                    aria-expanded={showReflectionNotes}
                  >
                    <span>
                      {showReflectionNotes
                        ? 'Hide optional reflection prompts'
                        : 'Add optional reflection notes (What worked · Friction · Adjustment)'}
                    </span>
                    {showReflectionNotes ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {showReflectionNotes && (
                    <div className={styles.reflectionStack}>
                      <div className={styles.fieldStack}>
                        <label className={styles.fieldLabel} htmlFor="rev-worked">
                          What worked well
                        </label>
                        <textarea
                          id="rev-worked"
                          className={styles.compactTextarea}
                          value={reflectionWentWell}
                          onChange={(e) => setReflectionWentWell(e.target.value)}
                          placeholder="Routines, energy patterns, or wins worth repeating..."
                        />
                      </div>

                      <div className={styles.fieldStack}>
                        <label className={styles.fieldLabel} htmlFor="rev-friction">
                          Where friction happened
                        </label>
                        <textarea
                          id="rev-friction"
                          className={styles.compactTextarea}
                          value={reflectionFriction}
                          onChange={(e) => setReflectionFriction(e.target.value)}
                          placeholder="Distractions, bottlenecks, or overcommitments..."
                        />
                      </div>

                      <div className={styles.fieldStack}>
                        <label className={styles.fieldLabel} htmlFor="rev-adjust">
                          One adjustment for next week
                        </label>
                        <textarea
                          id="rev-adjust"
                          className={styles.compactTextarea}
                          value={reflectionShouldChange}
                          onChange={(e) => setReflectionShouldChange(e.target.value)}
                          placeholder="One small tweak to make next week smoother..."
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => setReviewStep(2)}
                  >
                    Back
                  </button>
                  <button type="submit" className={styles.btnPrimary}>
                    <Check size={14} />
                    <span>Save Weekly Review</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* =================================================================
            MODE 3: PAST REVIEWS ARCHIVE
            ================================================================= */}
        {mode === 'archive' && (
          <div className={styles.flowWrap}>
            {reviews.length === 0 ? (
              <section className={styles.focusCard}>
                <div className={styles.sereneEmpty}>
                  <p style={{ margin: '0 0 12px 0' }}>
                    No saved weekly reviews yet. Complete a quick 3-step Weekly Review to log your
                    progress here.
                  </p>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={() => switchMode('review')}
                  >
                    Start Weekly Review
                  </button>
                </div>
              </section>
            ) : (
              <div className={styles.archiveGrid}>
                {reviews.map((rev) => (
                  <article key={rev.id} className={styles.archiveCard}>
                    <div className={styles.archiveHead}>
                      <span className={styles.archiveRange}>
                        {formatShortDateLabel(rev.weekStartDate)} –{' '}
                        {formatShortDateLabel(rev.weekEndDate)}
                      </span>

                      {confirmDeleteId === rev.id ? (
                        <div className={styles.compactRowActions}>
                          <button
                            type="button"
                            className={`${styles.rowPillBtn} ${styles.rowPillDanger}`}
                            onClick={() => {
                              deleteWeeklyReview(rev.id);
                              setConfirmDeleteId(null);
                            }}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className={styles.rowPillBtn}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={styles.deleteIconBtn}
                          onClick={() => setConfirmDeleteId(rev.id)}
                          aria-label="Delete archived review"
                          title="Delete review"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>

                    <div className={styles.chipRow}>
                      <span className={styles.neutralChip}>{rev.completedTaskCount} wins</span>
                      <span className={styles.neutralChip}>
                        {formatFocusDuration(rev.focusMinutesLogged)} focus
                      </span>
                      {rev.habitsConsistencyRate > 0 && (
                        <span className={styles.neutralChip}>
                          {rev.habitsConsistencyRate}% habits
                        </span>
                      )}
                    </div>

                    {rev.nextWeekFocus && (
                      <p className={styles.archiveLine}>
                        <strong>Next focus:</strong> {rev.nextWeekFocus}
                      </p>
                    )}
                    {rev.wentWell && (
                      <p className={styles.archiveLine}>
                        <strong>Worked well:</strong> {rev.wentWell}
                      </p>
                    )}
                    {rev.shouldChange && (
                      <p className={styles.archiveLine}>
                        <strong>Adjustment:</strong> {rev.shouldChange}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
