'use client';

import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import type { Task, FocusModeType, FocusSession, KnowledgeDocument } from '@/types';
import { useTasks } from './TaskContext';
import { useSettings } from './SettingsContext';
import { useKnowledge } from './KnowledgeContext';
import { playTimerAlarmSound, stopTimerAlarm } from '@/utils/soundAndDopamine';
import {
  ROUTINE_STORAGE_KEY,
  ROUTINE_REMINDER_EVENT,
  computeRoutineFocusMinutes,
  getRoutineProgressToday,
  setRoutineBlockCompletedToday,
  type RoutineBlock,
} from '@/utils/dailyRoutineReminder';

const FOCUS_HISTORY_KEY = 'life_os_focus_history_v1';
export const ACTIVE_FOCUS_STORAGE_KEY = 'life_os_active_focus_v1';
export const FOCUS_UPDATED_EVENT = 'life_os_focus_updated';

export type FocusTargetType = 'task' | 'knowledge' | 'routine';

export interface PersistedFocusState {
  targetType: FocusTargetType;
  targetId: string | null;
  targetTitle: string;
  targetTimeRange?: string;
  mode: FocusModeType;
  durationSeconds: number;
  isRunning: boolean;
  endTimeMs: number | null;
  pausedSecondsRemaining: number;
  accumulatedElapsedSeconds: number;
  runStartedAtMs: number | null;
  sessionStartedAt: string | null;
  updatedAtMs: number;
}

export const DEFAULT_FOCUS_HISTORY: FocusSession[] = [];

interface FocusContextType {
  activeTask: Task | null;
  activeDoc: KnowledgeDocument | null;
  activeRoutineBlock: RoutineBlock | null;
  activeTargetType: FocusTargetType;
  customTaskTitle: string;
  mode: FocusModeType;
  timerDurationSeconds: number;
  secondsRemaining: number;
  secondsElapsed: number;
  isRunning: boolean;
  isZenMode: boolean;
  focusHistory: FocusSession[];
  startTimer: () => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  deferSession: () => void;
  finishSession: (notes?: string, markTaskCompleted?: boolean) => void;
  selectFocusTask: (task: Task | null, customTitle?: string, options?: { autoStart?: boolean }) => void;
  selectFocusRoutine: (block: RoutineBlock | null, options?: { autoStart?: boolean }) => void;
  selectFocusDoc: (doc: KnowledgeDocument | null) => void;
  setTimerMode: (newMode: FocusModeType, customMinutes?: number) => void;
  toggleZenMode: () => void;
  clearFocusHistory: () => void;
  resetToDefaultHistory: () => void;
  isLoaded: boolean;
}

const FocusContext = createContext<FocusContextType | undefined>(undefined);

function readRoutineBlocksFromStorage(): RoutineBlock[] {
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

function pushDesktopFocusState(state: PersistedFocusState) {
  if (typeof window === 'undefined') return;
  try {
    const win = window as Window & {
      sarilingDesktop?: {
        syncFocus?: (payload: PersistedFocusState) => void;
      };
    };
    win.sarilingDesktop?.syncFocus?.(state);
  } catch {}
}

export function FocusProvider({ children }: { children: React.ReactNode }) {
  const { tasks, updateTask } = useTasks();
  const { settings } = useSettings();
  const { docs } = useKnowledge();

  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [activeDoc, setActiveDoc] = useState<KnowledgeDocument | null>(null);
  const [activeRoutineBlock, setActiveRoutineBlock] = useState<RoutineBlock | null>(null);
  const [activeTargetType, setActiveTargetType] = useState<FocusTargetType>('task');
  const [customTaskTitle, setCustomTaskTitle] = useState<string>('');
  const [mode, setMode] = useState<FocusModeType>('pomodoro');
  const [timerDurationSeconds, setTimerDurationSeconds] = useState<number>(25 * 60);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(25 * 60);
  const [secondsElapsed, setSecondsElapsed] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isZenMode, setIsZenMode] = useState<boolean>(false);
  const [focusHistory, setFocusHistory] = useState<FocusSession[]>([]);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [hydratedActiveFocus, setHydratedActiveFocus] = useState<boolean>(false);

  const sessionStartRef = useRef<string | null>(null);
  const focusHistoryRef = useRef<FocusSession[]>([]);
  const liveStateRef = useRef<PersistedFocusState>({
    targetType: 'task',
    targetId: null,
    targetTitle: 'Focus Session',
    mode: 'pomodoro',
    durationSeconds: 25 * 60,
    isRunning: false,
    endTimeMs: null,
    pausedSecondsRemaining: 25 * 60,
    accumulatedElapsedSeconds: 0,
    runStartedAtMs: null,
    sessionStartedAt: null,
    updatedAtMs: 0,
  });
  const suppressSelfEventRef = useRef<boolean>(false);

  const persistLiveFocus = useCallback((next: PersistedFocusState) => {
    liveStateRef.current = next;
    sessionStartRef.current = next.sessionStartedAt;
    if (typeof window === 'undefined') return;
    try {
      suppressSelfEventRef.current = true;
      localStorage.setItem(ACTIVE_FOCUS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(FOCUS_UPDATED_EVENT));
    } catch {} finally {
      suppressSelfEventRef.current = false;
    }
    pushDesktopFocusState(next);
  }, []);

  const hydrateFromStorage = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const savedHistory = localStorage.getItem(FOCUS_HISTORY_KEY);
      if (savedHistory) {
        const parsed = JSON.parse(savedHistory);
        const list = Array.isArray(parsed) ? parsed : [];
        focusHistoryRef.current = list;
        setFocusHistory(list);
      } else {
        focusHistoryRef.current = [];
        setFocusHistory([]);
      }
    } catch (err) {
      console.error('Failed to load focus history:', err);
    }

    try {
      const rawFocus = localStorage.getItem(ACTIVE_FOCUS_STORAGE_KEY);
      if (!rawFocus) return;
      const parsed: PersistedFocusState = JSON.parse(rawFocus);
      if (!parsed || typeof parsed !== 'object') return;

      const now = Date.now();
      let resolvedRunning = Boolean(parsed.isRunning);
      let resolvedRem = typeof parsed.pausedSecondsRemaining === 'number'
        ? parsed.pausedSecondsRemaining
        : parsed.durationSeconds || 25 * 60;
      let resolvedElapsed = typeof parsed.accumulatedElapsedSeconds === 'number'
        ? parsed.accumulatedElapsedSeconds
        : 0;

      if (resolvedRunning) {
        if (parsed.mode === 'flow') {
          const delta = parsed.runStartedAtMs ? Math.max(0, Math.floor((now - parsed.runStartedAtMs) / 1000)) : 0;
          resolvedElapsed += delta;
          resolvedRem = resolvedElapsed;
        } else if (typeof parsed.endTimeMs === 'number') {
          const left = Math.ceil((parsed.endTimeMs - now) / 1000);
          const delta = parsed.runStartedAtMs ? Math.max(0, Math.floor((now - parsed.runStartedAtMs) / 1000)) : 0;
          if (left <= 0) {
            resolvedRunning = false;
            resolvedRem = 0;
            resolvedElapsed += delta;
          } else {
            resolvedRem = left;
            resolvedElapsed += delta;
          }
        }
      }

      liveStateRef.current = {
        ...parsed,
        isRunning: resolvedRunning,
        pausedSecondsRemaining: resolvedRunning ? parsed.pausedSecondsRemaining : resolvedRem,
      };
      sessionStartRef.current = parsed.sessionStartedAt || null;

      setMode(parsed.mode || 'pomodoro');
      setTimerDurationSeconds(parsed.durationSeconds || 25 * 60);
      setSecondsRemaining(resolvedRem);
      setSecondsElapsed(resolvedElapsed);
      setIsRunning(resolvedRunning);
      setActiveTargetType(parsed.targetType || 'task');
      setCustomTaskTitle(parsed.targetTitle || 'Focus Session');

      if (parsed.targetType === 'routine' && parsed.targetId) {
        const blocks = readRoutineBlocksFromStorage();
        const foundBlock = blocks.find((b) => b.id === parsed.targetId) || {
          id: parsed.targetId,
          title: parsed.targetTitle || 'Daily Routine',
          timeRange: parsed.targetTimeRange || 'Today',
          steps: [],
        };
        setActiveRoutineBlock(foundBlock);
        setActiveTask(null);
        setActiveDoc(null);
      } else if (parsed.targetType === 'knowledge' && parsed.targetId) {
        const foundDoc = docs.find((d) => d.id === parsed.targetId) || null;
        setActiveDoc(foundDoc);
        setActiveTask(null);
        setActiveRoutineBlock(null);
      } else if (parsed.targetId) {
        const foundTask = tasks.find((t) => t.id === parsed.targetId) || null;
        setActiveTask(foundTask);
        setActiveDoc(null);
        setActiveRoutineBlock(null);
      } else {
        setActiveTask(null);
        setActiveDoc(null);
        setActiveRoutineBlock(null);
      }
      setHydratedActiveFocus(true);
      pushDesktopFocusState(liveStateRef.current);
    } catch {}
  }, [tasks, docs]);

  useEffect(() => {
    hydrateFromStorage();
    setIsLoaded(true);

    const onExternalUpdate = () => {
      if (suppressSelfEventRef.current) return;
      hydrateFromStorage();
    };

    window.addEventListener('life_os_cloud_synced', onExternalUpdate);
    window.addEventListener(FOCUS_UPDATED_EVENT, onExternalUpdate);
    window.addEventListener('storage', onExternalUpdate);
    return () => {
      window.removeEventListener('life_os_cloud_synced', onExternalUpdate);
      window.removeEventListener(FOCUS_UPDATED_EVENT, onExternalUpdate);
      window.removeEventListener('storage', onExternalUpdate);
    };
  }, [hydrateFromStorage]);

  // Automatically stop & log Focus timer whenever the active Task or Routine Block is marked Done
  const stopTimerOnTargetCompleted = useCallback(
    (completedTitle: string, completedId: string | undefined, targetKind: 'task' | 'routine') => {
      const cur = liveStateRef.current;
      const dur = cur.durationSeconds || 25 * 60;
      const wasStarted =
        cur.isRunning ||
        (cur.accumulatedElapsedSeconds || 0) > 0 ||
        Boolean(cur.sessionStartedAt);
      const isMidTimer = wasStarted || (dur > 0 && cur.pausedSecondsRemaining < dur);

      if (!isMidTimer) return;

      stopTimerAlarm();
      const now = Date.now();
      const runDelta =
        cur.isRunning && cur.runStartedAtMs
          ? Math.max(0, Math.floor((now - cur.runStartedAtMs) / 1000))
          : 0;
      const totalSec = (cur.accumulatedElapsedSeconds || 0) + runDelta;

      const stoppedState: PersistedFocusState = {
        ...cur,
        isRunning: false,
        endTimeMs: null,
        pausedSecondsRemaining: dur,
        accumulatedElapsedSeconds: 0,
        runStartedAtMs: null,
        sessionStartedAt: null,
        updatedAtMs: now,
      };
      setIsRunning(false);
      setSecondsRemaining(dur);
      setSecondsElapsed(0);
      persistLiveFocus(stoppedState);

      if (wasStarted && totalSec >= 3) {
        const elapsedMinutes = Math.max(1, Math.round(totalSec / 60));
        const newSession: FocusSession = {
          id: `foc-${now}`,
          taskId: completedId,
          taskTitle: targetKind === 'routine' ? `Routine: ${completedTitle}` : completedTitle,
          durationMinutes: elapsedMinutes,
          mode: cur.mode || 'pomodoro',
          startedAt: cur.sessionStartedAt || sessionStartRef.current || new Date(now).toISOString(),
          completedAt: new Date(now).toISOString(),
        };
        const nextHist = [newSession, ...focusHistoryRef.current];
        focusHistoryRef.current = nextHist;
        setFocusHistory(nextHist);
        try {
          localStorage.setItem(FOCUS_HISTORY_KEY, JSON.stringify(nextHist));
        } catch {}
      }
    },
    [persistLiveFocus]
  );

  // Keep activeRoutineBlock synced and auto-stop timer when routine block is checked Done
  useEffect(() => {
    const syncRoutine = () => {
      const cur = liveStateRef.current;
      const targetRoutineId = activeRoutineBlock?.id || (cur.targetType === 'routine' ? cur.targetId : null);
      if (!targetRoutineId) return;

      const blocks = readRoutineBlocksFromStorage();
      const fresh = blocks.find((b) => b.id === targetRoutineId);
      if (fresh && activeRoutineBlock && fresh !== activeRoutineBlock) {
        setActiveRoutineBlock(fresh);
      }

      if (cur.targetType === 'routine' && cur.targetId === targetRoutineId) {
        const todayProg = getRoutineProgressToday();
        if (todayProg.completedBlockIds.includes(targetRoutineId)) {
          stopTimerOnTargetCompleted(
            fresh?.title || activeRoutineBlock?.title || cur.targetTitle || 'Routine Block',
            targetRoutineId,
            'routine'
          );
        }
      }
    };
    window.addEventListener(ROUTINE_REMINDER_EVENT, syncRoutine);
    window.addEventListener('storage', syncRoutine);
    window.addEventListener('life_os_cloud_synced', syncRoutine);
    return () => {
      window.removeEventListener(ROUTINE_REMINDER_EVENT, syncRoutine);
      window.removeEventListener('storage', syncRoutine);
      window.removeEventListener('life_os_cloud_synced', syncRoutine);
    };
  }, [activeRoutineBlock, stopTimerOnTargetCompleted]);

  // Sync default active task from tasks list (only when nothing has been selected or hydrated)
  useEffect(() => {
    if (!hydratedActiveFocus && !activeTask && !activeDoc && !activeRoutineBlock && tasks.length > 0) {
      const candidate = tasks.find((t) => t.status === 'doing') || tasks.find((t) => t.status !== 'done') || tasks[0];
      if (candidate) {
        setActiveTask(candidate);
        setActiveTargetType('task');
        setCustomTaskTitle(candidate.title);
        liveStateRef.current = {
          ...liveStateRef.current,
          targetType: 'task',
          targetId: candidate.id,
          targetTitle: candidate.title,
        };
      }
    }
  }, [tasks, activeTask, activeDoc, activeRoutineBlock, hydratedActiveFocus]);

  // Keep activeTask synced and auto-stop timer when task is marked Done
  useEffect(() => {
    const cur = liveStateRef.current;
    const targetTaskId = activeTask?.id || (cur.targetType === 'task' ? cur.targetId : null);
    if (!targetTaskId) return;

    const fresh = tasks.find((t) => t.id === targetTaskId);
    if (fresh && activeTask && fresh !== activeTask) {
      setActiveTask(fresh);
    }
    if (fresh && fresh.status === 'done' && cur.targetType === 'task' && cur.targetId === targetTaskId) {
      stopTimerOnTargetCompleted(
        fresh.title || cur.targetTitle || 'Task',
        fresh.id,
        'task'
      );
    }
  }, [tasks, activeTask, stopTimerOnTargetCompleted]);

  // Keep activeDoc synced if knowledge doc content is updated
  useEffect(() => {
    if (activeDoc) {
      const fresh = docs.find((d) => d.id === activeDoc.id);
      if (fresh && fresh !== activeDoc) {
        setActiveDoc(fresh);
      }
    }
  }, [docs, activeDoc]);

  const saveHistory = (newHistory: FocusSession[]) => {
    focusHistoryRef.current = newHistory;
    setFocusHistory(newHistory);
    try {
      localStorage.setItem(FOCUS_HISTORY_KEY, JSON.stringify(newHistory));
    } catch (err) {
      console.error('Failed to save focus history:', err);
    }
  };

  // Wall-clock accurate Timer Tick Interval (drift-free even in background/minimized windows)
  useEffect(() => {
    if (!isRunning) return;

    const tick = () => {
      const cur = liveStateRef.current;
      if (!cur.isRunning) return;
      const now = Date.now();
      const runDelta = cur.runStartedAtMs ? Math.max(0, Math.floor((now - cur.runStartedAtMs) / 1000)) : 0;
      const totalElapsed = (cur.accumulatedElapsedSeconds || 0) + runDelta;
      setSecondsElapsed(totalElapsed);

      if (cur.mode === 'flow') {
        setSecondsRemaining(totalElapsed);
      } else if (typeof cur.endTimeMs === 'number') {
        const rem = Math.max(0, Math.ceil((cur.endTimeMs - now) / 1000));
        setSecondsRemaining(rem);
        if (rem <= 0) {
          setIsRunning(false);
          playTimerAlarmSound();
          persistLiveFocus({
            ...cur,
            isRunning: false,
            endTimeMs: null,
            pausedSecondsRemaining: 0,
            accumulatedElapsedSeconds: totalElapsed,
            runStartedAtMs: null,
            updatedAtMs: now,
          });
        }
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [isRunning, persistLiveFocus]);

  const startTimer = () => {
    stopTimerAlarm();
    const cur = liveStateRef.current;
    const now = Date.now();
    const startSec = cur.pausedSecondsRemaining > 0 ? cur.pausedSecondsRemaining : cur.durationSeconds || 25 * 60;
    const startedIso = cur.sessionStartedAt || new Date(now).toISOString();

    setSecondsRemaining(cur.mode === 'flow' ? cur.accumulatedElapsedSeconds : startSec);
    setIsRunning(true);

    persistLiveFocus({
      ...cur,
      isRunning: true,
      pausedSecondsRemaining: startSec,
      endTimeMs: cur.mode === 'flow' ? null : now + startSec * 1000,
      runStartedAtMs: now,
      sessionStartedAt: startedIso,
      updatedAtMs: now,
    });
  };

  const pauseTimer = () => {
    stopTimerAlarm();
    const cur = liveStateRef.current;
    const now = Date.now();
    const runDelta = cur.isRunning && cur.runStartedAtMs
      ? Math.max(0, Math.floor((now - cur.runStartedAtMs) / 1000))
      : 0;
    const totalElapsed = (cur.accumulatedElapsedSeconds || 0) + runDelta;
    const rem = cur.isRunning && typeof cur.endTimeMs === 'number'
      ? Math.max(0, Math.ceil((cur.endTimeMs - now) / 1000))
      : cur.pausedSecondsRemaining;

    setIsRunning(false);
    setSecondsRemaining(rem);
    setSecondsElapsed(totalElapsed);

    persistLiveFocus({
      ...cur,
      isRunning: false,
      endTimeMs: null,
      pausedSecondsRemaining: rem,
      accumulatedElapsedSeconds: totalElapsed,
      runStartedAtMs: null,
      updatedAtMs: now,
    });
  };

  const resetTimer = () => {
    stopTimerAlarm();
    const cur = liveStateRef.current;
    const dur = cur.durationSeconds || timerDurationSeconds || 25 * 60;
    setIsRunning(false);
    setSecondsRemaining(dur);
    setSecondsElapsed(0);

    persistLiveFocus({
      ...cur,
      isRunning: false,
      endTimeMs: null,
      pausedSecondsRemaining: dur,
      accumulatedElapsedSeconds: 0,
      runStartedAtMs: null,
      sessionStartedAt: null,
      updatedAtMs: Date.now(),
    });
  };

  const deferSession = () => {
    stopTimerAlarm();
    const prefPomo = settings?.focusPreferences?.pomodoroDuration || 25;
    const dur = prefPomo * 60;
    const now = Date.now();

    setActiveTask(null);
    setActiveDoc(null);
    setActiveRoutineBlock(null);
    setActiveTargetType('task');
    setCustomTaskTitle('Focus Session');
    setMode('pomodoro');
    setTimerDurationSeconds(dur);
    setSecondsRemaining(dur);
    setSecondsElapsed(0);
    setIsRunning(false);
    setHydratedActiveFocus(true);

    persistLiveFocus({
      targetType: 'task',
      targetId: null,
      targetTitle: 'Focus Session',
      targetTimeRange: undefined,
      mode: 'pomodoro',
      durationSeconds: dur,
      isRunning: false,
      endTimeMs: null,
      pausedSecondsRemaining: dur,
      accumulatedElapsedSeconds: 0,
      runStartedAtMs: null,
      sessionStartedAt: null,
      updatedAtMs: now,
    });
  };

  const setTimerMode = (newMode: FocusModeType, customMinutes?: number) => {
    stopTimerAlarm();
    let durationSec = 25 * 60;
    if (newMode === 'pomodoro') {
      const prefPomo = settings?.focusPreferences?.pomodoroDuration || 25;
      durationSec = prefPomo * 60;
    } else if (newMode === 'short_break') {
      const prefBreak = settings?.focusPreferences?.shortBreakDuration || 5;
      durationSec = prefBreak * 60;
    } else if (newMode === 'long_break') {
      const prefLong = settings?.focusPreferences?.longBreakDuration || 15;
      durationSec = prefLong * 60;
    } else if (newMode === 'custom') {
      durationSec = (customMinutes || 30) * 60;
    } else if (newMode === 'flow') {
      durationSec = 0;
    }

    setIsRunning(false);
    setMode(newMode);
    setTimerDurationSeconds(durationSec);
    setSecondsRemaining(durationSec);
    setSecondsElapsed(0);

    persistLiveFocus({
      ...liveStateRef.current,
      mode: newMode,
      durationSeconds: durationSec,
      isRunning: false,
      endTimeMs: null,
      pausedSecondsRemaining: durationSec,
      accumulatedElapsedSeconds: 0,
      runStartedAtMs: null,
      sessionStartedAt: null,
      updatedAtMs: Date.now(),
    });
  };

  const selectFocusTask = (task: Task | null, customTitle?: string, options?: { autoStart?: boolean }) => {
    stopTimerAlarm();
    setActiveTask(task);
    setActiveDoc(null);
    setActiveRoutineBlock(null);
    setActiveTargetType('task');
    setHydratedActiveFocus(true);

    const nextTitle = task ? task.title : customTitle || 'Focus Session';
    setCustomTaskTitle(nextTitle);

    const hasEst = Boolean(task && task.estimatedDuration && task.estimatedDuration > 0);
    const prefPomo = settings?.focusPreferences?.pomodoroDuration || 25;
    const nextMode: FocusModeType = hasEst ? 'custom' : 'pomodoro';
    const nextDurSec = (hasEst ? task!.estimatedDuration! : prefPomo) * 60;
    const shouldStart = Boolean(options?.autoStart);
    const now = Date.now();

    setMode(nextMode);
    setTimerDurationSeconds(nextDurSec);
    setSecondsRemaining(nextDurSec);
    setSecondsElapsed(0);
    setIsRunning(shouldStart);

    persistLiveFocus({
      targetType: 'task',
      targetId: task ? task.id : null,
      targetTitle: nextTitle,
      targetTimeRange: undefined,
      mode: nextMode,
      durationSeconds: nextDurSec,
      isRunning: shouldStart,
      endTimeMs: shouldStart ? now + nextDurSec * 1000 : null,
      pausedSecondsRemaining: nextDurSec,
      accumulatedElapsedSeconds: 0,
      runStartedAtMs: shouldStart ? now : null,
      sessionStartedAt: shouldStart ? new Date(now).toISOString() : null,
      updatedAtMs: now,
    });
  };

  const selectFocusRoutine = (block: RoutineBlock | null, options?: { autoStart?: boolean }) => {
    stopTimerAlarm();
    setActiveRoutineBlock(block);
    setActiveTask(null);
    setActiveDoc(null);
    setHydratedActiveFocus(true);

    if (!block) {
      setActiveTargetType('task');
      return;
    }

    setActiveTargetType('routine');
    setCustomTaskTitle(block.title);

    const prefPomo = settings?.focusPreferences?.pomodoroDuration || 25;
    const { durationMinutes } = computeRoutineFocusMinutes(block, prefPomo);
    const nextDurSec = durationMinutes * 60;
    const shouldStart = Boolean(options?.autoStart);
    const now = Date.now();

    setMode('custom');
    setTimerDurationSeconds(nextDurSec);
    setSecondsRemaining(nextDurSec);
    setSecondsElapsed(0);
    setIsRunning(shouldStart);

    persistLiveFocus({
      targetType: 'routine',
      targetId: block.id,
      targetTitle: block.title,
      targetTimeRange: block.timeRange,
      mode: 'custom',
      durationSeconds: nextDurSec,
      isRunning: shouldStart,
      endTimeMs: shouldStart ? now + nextDurSec * 1000 : null,
      pausedSecondsRemaining: nextDurSec,
      accumulatedElapsedSeconds: 0,
      runStartedAtMs: shouldStart ? now : null,
      sessionStartedAt: shouldStart ? new Date(now).toISOString() : null,
      updatedAtMs: now,
    });
  };

  const selectFocusDoc = (doc: KnowledgeDocument | null) => {
    stopTimerAlarm();
    setActiveDoc(doc);
    setActiveTask(null);
    setActiveRoutineBlock(null);
    setHydratedActiveFocus(true);

    const prefPomo = settings?.focusPreferences?.pomodoroDuration || 25;
    const nextDurSec = prefPomo * 60;
    const nextType: FocusTargetType = doc ? 'knowledge' : 'task';
    const nextTitle = doc ? `Reading: ${doc.title}` : 'Focus Session';

    setActiveTargetType(nextType);
    setCustomTaskTitle(nextTitle);
    setMode('pomodoro');
    setTimerDurationSeconds(nextDurSec);
    setSecondsRemaining(nextDurSec);
    setSecondsElapsed(0);
    setIsRunning(false);

    persistLiveFocus({
      targetType: nextType,
      targetId: doc ? doc.id : null,
      targetTitle: nextTitle,
      targetTimeRange: undefined,
      mode: 'pomodoro',
      durationSeconds: nextDurSec,
      isRunning: false,
      endTimeMs: null,
      pausedSecondsRemaining: nextDurSec,
      accumulatedElapsedSeconds: 0,
      runStartedAtMs: null,
      sessionStartedAt: null,
      updatedAtMs: Date.now(),
    });
  };

  const finishSession = (notes?: string, markTaskCompleted = false) => {
    stopTimerAlarm();
    const cur = liveStateRef.current;
    const now = Date.now();
    const runDelta = cur.isRunning && cur.runStartedAtMs
      ? Math.max(0, Math.floor((now - cur.runStartedAtMs) / 1000))
      : 0;
    const totalSec = Math.max(secondsElapsed, (cur.accumulatedElapsedSeconds || 0) + runDelta);
    const elapsedMinutes = Math.max(1, Math.round(totalSec / 60));

    const title = activeDoc
      ? `Reading: ${activeDoc.title}`
      : activeRoutineBlock
      ? `Routine: ${activeRoutineBlock.title}`
      : activeTask
      ? activeTask.title
      : customTaskTitle || 'Focus Session';

    const newSession: FocusSession = {
      id: `foc-${now}`,
      taskId: activeDoc ? activeDoc.id : activeRoutineBlock ? activeRoutineBlock.id : activeTask?.id,
      taskTitle: title,
      durationMinutes: elapsedMinutes,
      mode,
      startedAt: cur.sessionStartedAt || sessionStartRef.current || new Date(now).toISOString(),
      completedAt: new Date(now).toISOString(),
      notes: notes || undefined,
    };

    saveHistory([newSession, ...focusHistory]);

    if (activeTask) {
      const currentActual = activeTask.actualDuration || 0;
      updateTask(activeTask.id, {
        actualDuration: currentActual + elapsedMinutes,
        status: markTaskCompleted ? 'done' : 'doing',
        completedAt: markTaskCompleted ? new Date(now).toISOString() : undefined,
      });
    } else if (activeRoutineBlock && markTaskCompleted) {
      setRoutineBlockCompletedToday(activeRoutineBlock, true);
    }

    resetTimer();
  };

  const toggleZenMode = () => {
    setIsZenMode((prev) => !prev);
  };

  const clearFocusHistory = () => {
    saveHistory([]);
  };

  const resetToDefaultHistory = () => {
    saveHistory(DEFAULT_FOCUS_HISTORY);
  };

  return (
    <FocusContext.Provider
      value={{
        activeTask,
        activeDoc,
        activeRoutineBlock,
        activeTargetType,
        customTaskTitle,
        mode,
        timerDurationSeconds,
        secondsRemaining,
        secondsElapsed,
        isRunning,
        isZenMode,
        focusHistory,
        startTimer,
        pauseTimer,
        resetTimer,
        deferSession,
        finishSession,
        selectFocusTask,
        selectFocusRoutine,
        selectFocusDoc,
        setTimerMode,
        toggleZenMode,
        clearFocusHistory,
        resetToDefaultHistory,
        isLoaded,
      }}
    >
      {children}
    </FocusContext.Provider>
  );
}

export function useFocus(): FocusContextType {
  const context = useContext(FocusContext);
  if (!context) {
    throw new Error('useFocus must be used within a FocusProvider');
  }
  return context;
}
