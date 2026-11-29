'use client';

import { useState, useEffect, useCallback } from 'react';

export interface RoutineBlock {
  id: string;
  timeRange: string;
  title: string;
  subLabel?: string;
  steps: string[];
  color?: string;
  /** Start and end minutes from midnight (0-1440) for highlighting the active block. */
  startMinute?: number;
  endMinute?: number;
}

export interface DailyProgressState {
  date: string;
  completedStepKeys: string[];
  completedBlockIds: string[];
}

export type RoutineDayMark = 'done' | 'partial' | 'missed' | 'today_pending' | 'untracked';

export interface RoutineDayRecord {
  date: string;
  completedBlockIds: string[];
  completedStepKeys: string[];
  totalBlocks: number;
  updatedAt: number;
}

export type RoutineHistoryMap = Record<string, RoutineDayRecord>;

export const ROUTINE_STORAGE_KEY = 'life_os_daily_routine_blocks_v1';
export const PROGRESS_STORAGE_KEY = 'life_os_daily_routine_progress_v1';
export const ROUTINE_HISTORY_STORAGE_KEY = 'life_os_daily_routine_history_v1';
export const ROUTINE_STARTED_AT_KEY = 'life_os_daily_routine_started_at_v1';
export const ROUTINE_REMINDER_DONE_DATE_KEY = 'life_os_daily_routine_reminder_done_date_v1';
export const ROUTINE_REMINDER_EVENT = 'life_os_daily_routine_reminder_updated';

export const DEFAULT_DAILY_ROUTINE: RoutineBlock[] = [
  {
    id: 'routine-1',
    timeRange: '7:00 – 8:00 AM',
    title: 'Morning reset',
    startMinute: 7 * 60,
    endMinute: 8 * 60,
    steps: [
      'Wake up and make your bed',
      'Brush teeth, wash face',
      'Drink water and eat breakfast',
      'Avoid scrolling on your phone',
    ],
  },
  {
    id: 'routine-2',
    timeRange: '8:00 – 9:00 AM',
    title: 'Exercise',
    startMinute: 8 * 60,
    endMinute: 9 * 60,
    steps: [
      'Push-ups, squats, pull-ups or walking',
      'Stretch',
      'Build strength consistently',
    ],
  },
  {
    id: 'routine-3',
    timeRange: '9:00 – 10:00 AM',
    title: 'Learning & skill practice',
    startMinute: 9 * 60,
    endMinute: 10 * 60,
    steps: [
      'Read one short chapter or article',
      'Practice a core skill for 20 minutes',
      'Write 2 quick takeaways in your own words',
    ],
  },
  {
    id: 'routine-4',
    timeRange: '10:00 – 12:00 PM',
    title: 'Main priority',
    startMinute: 10 * 60,
    endMinute: 12 * 60,
    steps: [
      'Work, studies, or your #1 responsibility',
      'Focus on one task at a time',
    ],
  },
  {
    id: 'routine-5',
    timeRange: '1:00 – 2:00 PM',
    title: 'Creative or hobby block',
    startMinute: 13 * 60,
    endMinute: 14 * 60,
    steps: [
      '10 minutes: warm up without pressure',
      '30 minutes: hands-on creative practice',
      '15 minutes: enjoy making something freely',
    ],
  },
  {
    id: 'routine-6',
    timeRange: '2:00 – 4:00 PM',
    title: 'Build useful skills',
    subLabel: 'Rotate between:',
    startMinute: 14 * 60,
    endMinute: 16 * 60,
    steps: [
      'Business and money',
      'Technology and projects',
      'Practical knowledge',
    ],
  },
  {
    id: 'routine-7',
    timeRange: '4:00 – 5:00 PM',
    title: 'Personal time',
    startMinute: 16 * 60,
    endMinute: 17 * 60,
    steps: ['Walk, relax, socialize or enjoy a hobby.'],
  },
  {
    id: 'routine-8',
    timeRange: '7:00 – 8:00 PM',
    title: 'Learning and reflection',
    startMinute: 19 * 60,
    endMinute: 20 * 60,
    steps: [
      'Read about philosophy or Stoicism',
      'Review what you learned',
      'Write down your thoughts',
    ],
  },
  {
    id: 'routine-9',
    timeRange: '8:00 – 9:00 PM',
    title: 'Prepare for tomorrow',
    startMinute: 20 * 60,
    endMinute: 21 * 60,
    steps: [
      'Organize your things',
      'Review unfinished tasks',
      "Write tomorrow's most important task",
      'Sleep at a consistent time',
    ],
  },
];

export function formatRoutineDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTodayDateKey(): string {
  return formatRoutineDateKey(new Date());
}

export function readSavedRoutineBlocksCount(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(ROUTINE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export function readRoutineHistory(): RoutineHistoryMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ROUTINE_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: RoutineHistoryMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
      const rec = v as Partial<RoutineDayRecord>;
      out[k] = {
        date: k,
        completedBlockIds: Array.isArray(rec.completedBlockIds) ? rec.completedBlockIds : [],
        completedStepKeys: Array.isArray(rec.completedStepKeys) ? rec.completedStepKeys : [],
        totalBlocks: typeof rec.totalBlocks === 'number' && rec.totalBlocks > 0 ? rec.totalBlocks : 0,
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function writeRoutineHistory(history: RoutineHistoryMap): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ROUTINE_HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {}
}

export function upsertRoutineHistoryDay(
  date: string,
  completedBlockIds: string[],
  completedStepKeys: string[],
  totalBlocks: number
): RoutineHistoryMap {
  const history = readRoutineHistory();
  history[date] = {
    date,
    completedBlockIds: Array.from(new Set(completedBlockIds)),
    completedStepKeys: Array.from(new Set(completedStepKeys)),
    totalBlocks: Math.max(0, totalBlocks),
    updatedAt: Date.now(),
  };
  writeRoutineHistory(history);
  return history;
}

/**
 * Ensures any previously saved PROGRESS_STORAGE_KEY entry (from today or yesterday before rollover)
 * is preserved into ROUTINE_HISTORY_STORAGE_KEY before resetting daily progress.
 */
export function archiveCurrentProgressIntoHistory(blocksCount: number): RoutineHistoryMap {
  const history = readRoutineHistory();
  if (typeof window === 'undefined') return history;
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return history;
    const parsed = JSON.parse(raw) as Partial<DailyProgressState>;
    if (
      parsed &&
      typeof parsed.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
    ) {
      const completedBlockIds = Array.isArray(parsed.completedBlockIds) ? parsed.completedBlockIds : [];
      const completedStepKeys = Array.isArray(parsed.completedStepKeys) ? parsed.completedStepKeys : [];
      const existing = history[parsed.date];
      if (!existing || completedBlockIds.length > 0 || completedStepKeys.length > 0) {
        if (!existing || parsed.date === getTodayDateKey()) {
          history[parsed.date] = {
            date: parsed.date,
            completedBlockIds,
            completedStepKeys,
            totalBlocks: existing?.totalBlocks || blocksCount,
            updatedAt: Date.now(),
          };
          writeRoutineHistory(history);
        }
      }
    }
  } catch {}
  return history;
}

/**
 * Returns the date (YYYY-MM-DD) when the user created/activated their routine.
 * Returns null when the user has 0 routine blocks (new user onboarding state).
 */
export function ensureRoutineStartedAt(
  blocksCount: number,
  history?: RoutineHistoryMap
): string | null {
  if (blocksCount <= 0) return null;
  const hist = history ?? readRoutineHistory();
  const completedDates = Object.values(hist)
    .filter((r) => r.completedBlockIds.length > 0)
    .map((r) => r.date)
    .sort();
  const earliestCompleted = completedDates[0] || null;

  if (typeof window === 'undefined') {
    return earliestCompleted || getTodayDateKey();
  }

  let stored: string | null = null;
  try {
    const raw = localStorage.getItem(ROUTINE_STARTED_AT_KEY);
    if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      stored = raw;
    }
  } catch {}

  let resolved = stored || earliestCompleted || getTodayDateKey();
  if (earliestCompleted && earliestCompleted < resolved) {
    resolved = earliestCompleted;
  }

  if (resolved !== stored) {
    try {
      localStorage.setItem(ROUTINE_STARTED_AT_KEY, resolved);
    } catch {}
  }
  return resolved;
}

export function evaluateRoutineDayMark(params: {
  dateKey: string;
  todayKey: string;
  startedAtKey: string | null;
  record?: RoutineDayRecord | null;
  currentBlocksCount: number;
  activeBlockIds?: string[];
}): { mark: RoutineDayMark; completedCount: number; totalCount: number } {
  const { dateKey, todayKey, startedAtKey, record, currentBlocksCount, activeBlockIds } = params;

  if (dateKey > todayKey || currentBlocksCount <= 0) {
    return { mark: 'untracked', completedCount: 0, totalCount: Math.max(0, currentBlocksCount) };
  }

  let totalCount = currentBlocksCount;
  let completedCount = 0;

  if (dateKey === todayKey && activeBlockIds) {
    const set = new Set(record?.completedBlockIds || []);
    completedCount = activeBlockIds.filter((id) => set.has(id)).length;
    totalCount = activeBlockIds.length;
  } else if (record) {
    if (activeBlockIds && activeBlockIds.length > 0) {
      const activeMatched = activeBlockIds.filter((id) => record.completedBlockIds.includes(id)).length;
      if (record.totalBlocks === activeBlockIds.length && activeMatched === record.completedBlockIds.length) {
        totalCount = activeBlockIds.length;
        completedCount = activeMatched;
      } else {
        totalCount = Math.max(1, record.totalBlocks || currentBlocksCount);
        completedCount = Math.min(totalCount, record.completedBlockIds.length);
      }
    } else {
      totalCount = Math.max(1, record.totalBlocks || currentBlocksCount);
      completedCount = Math.min(totalCount, record.completedBlockIds.length);
    }
  }

  if (totalCount > 0 && completedCount >= totalCount) {
    return { mark: 'done', completedCount, totalCount };
  }
  if (completedCount > 0) {
    return { mark: 'partial', completedCount, totalCount };
  }
  if (dateKey === todayKey) {
    return { mark: 'today_pending', completedCount: 0, totalCount };
  }
  if (startedAtKey && dateKey >= startedAtKey && dateKey < todayKey) {
    return { mark: 'missed', completedCount: 0, totalCount };
  }
  return { mark: 'untracked', completedCount: 0, totalCount };
}

function stepBackOneDay(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) - 1);
  return formatRoutineDateKey(dt);
}

export function computeRoutineStreak(params: {
  todayKey: string;
  startedAtKey: string | null;
  history: RoutineHistoryMap;
  currentBlocksCount: number;
  activeBlockIds?: string[];
}): number {
  const { todayKey, startedAtKey, history, currentBlocksCount, activeBlockIds } = params;
  if (currentBlocksCount <= 0) return 0;

  const todayEval = evaluateRoutineDayMark({
    dateKey: todayKey,
    todayKey,
    startedAtKey,
    record: history[todayKey],
    currentBlocksCount,
    activeBlockIds,
  });

  let streak = todayEval.mark === 'done' ? 1 : 0;
  let cursor = stepBackOneDay(todayKey);

  for (let i = 0; i < 3660; i++) {
    const ev = evaluateRoutineDayMark({
      dateKey: cursor,
      todayKey,
      startedAtKey,
      record: history[cursor],
      currentBlocksCount,
      activeBlockIds,
    });
    if (ev.mark === 'done') {
      streak += 1;
      cursor = stepBackOneDay(cursor);
    } else {
      break;
    }
  }

  return streak;
}

export function parseMinutesRange(timeRange: string): { startMinute?: number; endMinute?: number } {
  if (!timeRange) return {};
  const match = timeRange.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[–-]\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return {};
  const toMin = (hStr: string, mStr: string, mer?: string) => {
    let h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10) || 0;
    if (mer) {
      const upper = mer.toUpperCase();
      if (upper === 'PM' && h < 12) h += 12;
      if (upper === 'AM' && h === 12) h = 0;
    }
    return h * 60 + m;
  };
  const endMer = match[6];
  const startMer = match[3] || endMer;
  return {
    startMinute: toMin(match[1], match[2], startMer),
    endMinute: toMin(match[4], match[5], endMer),
  };
}

/**
 * Computes the exact Focus timer duration for a RoutineBlock:
 * - If currently inside the block's scheduled window, returns remaining minutes until endMinute.
 * - Otherwise returns the block's scheduled duration (endMinute - startMinute), or fallbackMinutes.
 */
export function computeRoutineFocusMinutes(
  block: RoutineBlock | null | undefined,
  fallbackMinutes = 25
): { durationMinutes: number; isRemainingWindow: boolean } {
  if (!block) return { durationMinutes: fallbackMinutes, isRemainingWindow: false };
  const parsed =
    typeof block.startMinute === 'number' && typeof block.endMinute === 'number'
      ? { startMinute: block.startMinute, endMinute: block.endMinute }
      : parseMinutesRange(block.timeRange || '');

  if (
    typeof parsed.startMinute === 'number' &&
    typeof parsed.endMinute === 'number' &&
    parsed.endMinute > parsed.startMinute
  ) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin >= parsed.startMinute && nowMin < parsed.endMinute) {
      return {
        durationMinutes: Math.max(1, parsed.endMinute - nowMin),
        isRemainingWindow: true,
      };
    }
    return {
      durationMinutes: Math.max(5, parsed.endMinute - parsed.startMinute),
      isRemainingWindow: false,
    };
  }

  return { durationMinutes: fallbackMinutes, isRemainingWindow: false };
}

export function getRoutineProgressToday(): DailyProgressState {
  const today = getTodayDateKey();
  if (typeof window === 'undefined') {
    return { date: today, completedStepKeys: [], completedBlockIds: [] };
  }
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (raw) {
      const parsed: DailyProgressState = JSON.parse(raw);
      if (parsed && parsed.date === today) {
        return {
          date: today,
          completedStepKeys: Array.isArray(parsed.completedStepKeys) ? parsed.completedStepKeys : [],
          completedBlockIds: Array.isArray(parsed.completedBlockIds) ? parsed.completedBlockIds : [],
        };
      }
    }
  } catch {}
  return { date: today, completedStepKeys: [], completedBlockIds: [] };
}

export function setRoutineBlockCompletedToday(block: RoutineBlock, completed: boolean): DailyProgressState {
  const cur = getRoutineProgressToday();
  const blockStepKeys = (block.steps || []).map((_, idx) => `${block.id}:${idx}`);
  const nextBlockIds = completed
    ? Array.from(new Set([...cur.completedBlockIds, block.id]))
    : cur.completedBlockIds.filter((id) => id !== block.id);
  const nextStepKeys = completed
    ? Array.from(new Set([...cur.completedStepKeys, ...blockStepKeys]))
    : cur.completedStepKeys.filter((k) => !blockStepKeys.includes(k));

  const next: DailyProgressState = {
    date: cur.date,
    completedBlockIds: nextBlockIds,
    completedStepKeys: nextStepKeys,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    upsertRoutineHistoryDay(cur.date, nextBlockIds, nextStepKeys, readSavedRoutineBlocksCount());
    notifyDailyRoutineUpdated();
  }
  return next;
}

export function toggleRoutineStepToday(
  block: RoutineBlock,
  stepIdx: number
): { progress: DailyProgressState; stepDone: boolean; blockCompleted: boolean } {
  const cur = getRoutineProgressToday();
  const stepKey = `${block.id}:${stepIdx}`;
  const wasDone = cur.completedStepKeys.includes(stepKey);
  const nextStepKeys = wasDone
    ? cur.completedStepKeys.filter((k) => k !== stepKey)
    : [...cur.completedStepKeys, stepKey];
  const stepDone = !wasDone;
  const steps = Array.isArray(block.steps) ? block.steps : [];
  const allStepsDone = steps.length > 0 && steps.every((_, i) => nextStepKeys.includes(`${block.id}:${i}`));

  let nextBlockIds = cur.completedBlockIds;
  let blockCompleted = false;
  if (allStepsDone && !nextBlockIds.includes(block.id)) {
    nextBlockIds = [...nextBlockIds, block.id];
    blockCompleted = true;
  } else if (!allStepsDone && nextBlockIds.includes(block.id)) {
    nextBlockIds = nextBlockIds.filter((id) => id !== block.id);
  }

  const next: DailyProgressState = {
    date: cur.date,
    completedBlockIds: nextBlockIds,
    completedStepKeys: nextStepKeys,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    upsertRoutineHistoryDay(cur.date, nextBlockIds, nextStepKeys, readSavedRoutineBlocksCount());
    notifyDailyRoutineUpdated();
  }
  return { progress: next, stepDone, blockCompleted };
}

export interface DailyRoutineSnapshot {
  today: string;
  blocks: RoutineBlock[];
  completedCount: number;
  totalCount: number;
  isDoneToday: boolean;
  isActiveToday: boolean;
  activeBlock: RoutineBlock | null;
  nextBlock: RoutineBlock | null;
  subtitle: string;
}

export function getDailyRoutineSnapshot(): DailyRoutineSnapshot {
  const today = getTodayDateKey();
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  let blocks: RoutineBlock[] = [];
  let completedIds: string[] = [];
  let doneDate: string | null = null;

  if (typeof window !== 'undefined') {
    try {
      const savedBlocks = localStorage.getItem(ROUTINE_STORAGE_KEY);
      if (savedBlocks) {
        const parsed = JSON.parse(savedBlocks);
        if (Array.isArray(parsed)) {
          blocks = parsed;
        }
      }
    } catch {}

    try {
      const savedProg = localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (savedProg) {
        const parsed: DailyProgressState = JSON.parse(savedProg);
        if (parsed && parsed.date === today && Array.isArray(parsed.completedBlockIds)) {
          completedIds = parsed.completedBlockIds;
        }
      }
    } catch {}

    try {
      doneDate = localStorage.getItem(ROUTINE_REMINDER_DONE_DATE_KEY);
    } catch {}
  }

  const totalCount = blocks.length;
  const completedCount = blocks.filter((b) => completedIds.includes(b.id)).length;
  const allBlocksDone = totalCount > 0 && completedCount >= totalCount;
  const isDoneToday = doneDate === today || allBlocksDone;
  const isActiveToday = totalCount > 0 && !isDoneToday;

  const activeBlock =
    blocks.find(
      (b) =>
        !completedIds.includes(b.id) &&
        typeof b.startMinute === 'number' &&
        typeof b.endMinute === 'number' &&
        nowMinutes >= b.startMinute &&
        nowMinutes < b.endMinute
    ) || null;

  const nextBlock =
    blocks.find(
      (b) =>
        !completedIds.includes(b.id) &&
        typeof b.startMinute === 'number' &&
        b.startMinute >= nowMinutes
    ) ||
    blocks.find((b) => !completedIds.includes(b.id)) ||
    null;

  const focusBlock = activeBlock || nextBlock;
  const progressLabel = `${completedCount}/${totalCount} done`;
  const subtitle = totalCount === 0
    ? 'No routine blocks yet'
    : activeBlock
    ? `Now: ${activeBlock.title} (${activeBlock.timeRange}) • ${progressLabel}`
    : focusBlock
    ? `Next: ${focusBlock.title} (${focusBlock.timeRange}) • ${progressLabel}`
    : `${progressLabel} • Repeats daily`;

  return {
    today,
    blocks,
    completedCount,
    totalCount,
    isDoneToday,
    isActiveToday,
    activeBlock,
    nextBlock,
    subtitle,
  };
}

export function notifyDailyRoutineUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ROUTINE_REMINDER_EVENT));
  }
}

export function markDailyRoutineReminderDoneToday(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ROUTINE_REMINDER_DONE_DATE_KEY, getTodayDateKey());
  } catch {}
  notifyDailyRoutineUpdated();
}

export function clearDailyRoutineReminderDoneToday(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(ROUTINE_REMINDER_DONE_DATE_KEY);
  } catch {}
  notifyDailyRoutineUpdated();
}

/**
 * Live hook synced across tabs, midnight rollovers, and routine checkoffs.
 * Automatically re-activates on every new calendar day.
 */
export function useDailyRoutineReminder() {
  const [snapshot, setSnapshot] = useState<DailyRoutineSnapshot>(() => ({
    today: getTodayDateKey(),
    blocks: [],
    completedCount: 0,
    totalCount: 0,
    isDoneToday: false,
    isActiveToday: false,
    activeBlock: null,
    nextBlock: null,
    subtitle: 'No routine blocks yet',
  }));

  const refresh = useCallback(() => {
    setSnapshot(getDailyRoutineSnapshot());
  }, []);

  useEffect(() => {
    refresh();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    window.addEventListener(ROUTINE_REMINDER_EVENT, refresh);
    window.addEventListener('storage', refresh);
    window.addEventListener('life_os_cloud_synced', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', handleVisibility);

    // Refresh every minute so current/next time block & midnight rollover auto-update
    const interval = setInterval(refresh, 60000);

    return () => {
      window.removeEventListener(ROUTINE_REMINDER_EVENT, refresh);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('life_os_cloud_synced', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, [refresh]);

  return {
    ...snapshot,
    markDoneToday: markDailyRoutineReminderDoneToday,
    refresh,
  };
}

/**
 * Reads saved routine blocks from localStorage safely.
 */
export function readSavedRoutineBlocks(): RoutineBlock[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ROUTINE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Persists externally generated routine blocks (e.g. from AI Assistant / AI Routine Builder),
 * normalizing startMinute/endMinute and broadcasting live sync events across web & desktop.
 */
export function saveRoutineBlocksExternal(
  incoming: Array<{
    id?: string;
    timeRange: string;
    title: string;
    subLabel?: string;
    steps: string[];
  }>,
  mode: 'replace' | 'append' = 'replace'
): RoutineBlock[] {
  const existing = readSavedRoutineBlocks();
  const baseTs = Date.now();
  const normalized: RoutineBlock[] = incoming
    .filter((b) => b && typeof b.title === 'string' && b.title.trim().length > 0)
    .map((b, idx) => {
      const timeRange = (b.timeRange || '8:00 – 9:00 AM').trim();
      const parsedRange = parseMinutesRange(timeRange);
      const cleanSteps = Array.isArray(b.steps)
        ? b.steps.map((s) => String(s || '').trim()).filter(Boolean)
        : [];
      return {
        id: b.id || `routine-ai-${baseTs}-${idx}`,
        timeRange,
        title: b.title.trim(),
        ...(b.subLabel ? { subLabel: b.subLabel.trim() } : {}),
        steps: cleanSteps.length > 0 ? cleanSteps : ['Focus on one clear step at a time'],
        ...parsedRange,
      };
    });

  const finalBlocks =
    mode === 'append'
      ? [...existing, ...normalized].sort(
          (a, b) => (a.startMinute ?? 9999) - (b.startMinute ?? 9999)
        )
      : normalized;

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(ROUTINE_STORAGE_KEY, JSON.stringify(finalBlocks));
      if (finalBlocks.length > 0) {
        ensureRoutineStartedAt(finalBlocks.length, readRoutineHistory());
      }
    } catch {}
    notifyDailyRoutineUpdated();
  }

  return finalBlocks;
}

/**
 * Restores an exact RoutineBlock[] snapshot (used by AI Undo).
 */
export function restoreRoutineBlocksSnapshot(snapshot: RoutineBlock[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ROUTINE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {}
  notifyDailyRoutineUpdated();
}

