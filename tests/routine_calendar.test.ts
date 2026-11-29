import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_DAILY_ROUTINE,
  ROUTINE_HISTORY_STORAGE_KEY,
  ROUTINE_STARTED_AT_KEY,
  evaluateRoutineDayMark,
  computeRoutineStreak,
  type RoutineHistoryMap,
} from '../src/utils/dailyRoutineReminder';
import { isManagedKvKey } from '../src/lib/cloudStore';

test('Routine history and start-date keys are synced via Cloud KV', () => {
  assert.equal(isManagedKvKey(ROUTINE_HISTORY_STORAGE_KEY), true);
  assert.equal(isManagedKvKey(ROUTINE_STARTED_AT_KEY), true);
  assert.equal(DEFAULT_DAILY_ROUTINE.length, 9);
});

test('evaluateRoutineDayMark classifies Done, Partial, Missed, Today, and Untracked accurately', () => {
  const todayKey = '2026-11-29';
  const startedAtKey = '2026-11-25';
  const blockIds = ['b1', 'b2', 'b3'];

  // 1. Before startedAtKey with no completions -> untracked (never falsely marked missed)
  const beforeStart = evaluateRoutineDayMark({
    dateKey: '2026-11-20',
    todayKey,
    startedAtKey,
    record: undefined,
    currentBlocksCount: 3,
    activeBlockIds: blockIds,
  });
  assert.equal(beforeStart.mark, 'untracked');

  // 2. Past day >= startedAtKey with 0 completed -> missed
  const missedDay = evaluateRoutineDayMark({
    dateKey: '2026-11-26',
    todayKey,
    startedAtKey,
    record: undefined,
    currentBlocksCount: 3,
    activeBlockIds: blockIds,
  });
  assert.equal(missedDay.mark, 'missed');
  assert.equal(missedDay.completedCount, 0);

  // 3. Past day with 1..N-1 blocks completed -> partial
  const partialDay = evaluateRoutineDayMark({
    dateKey: '2026-11-27',
    todayKey,
    startedAtKey,
    record: {
      date: '2026-11-27',
      completedBlockIds: ['b1', 'b2'],
      completedStepKeys: [],
      totalBlocks: 3,
      updatedAt: 1,
    },
    currentBlocksCount: 3,
    activeBlockIds: blockIds,
  });
  assert.equal(partialDay.mark, 'partial');
  assert.equal(partialDay.completedCount, 2);

  // 4. Past day with 100% blocks completed -> done
  const doneDay = evaluateRoutineDayMark({
    dateKey: '2026-11-28',
    todayKey,
    startedAtKey,
    record: {
      date: '2026-11-28',
      completedBlockIds: ['b1', 'b2', 'b3'],
      completedStepKeys: [],
      totalBlocks: 3,
      updatedAt: 1,
    },
    currentBlocksCount: 3,
    activeBlockIds: blockIds,
  });
  assert.equal(doneDay.mark, 'done');
  assert.equal(doneDay.completedCount, 3);

  // 5. Today with 0 completed -> today_pending (not missed)
  const todayPending = evaluateRoutineDayMark({
    dateKey: todayKey,
    todayKey,
    startedAtKey,
    record: undefined,
    currentBlocksCount: 3,
    activeBlockIds: blockIds,
  });
  assert.equal(todayPending.mark, 'today_pending');

  // 6. Future day -> untracked
  const futureDay = evaluateRoutineDayMark({
    dateKey: '2026-11-30',
    todayKey,
    startedAtKey,
    record: undefined,
    currentBlocksCount: 3,
    activeBlockIds: blockIds,
  });
  assert.equal(futureDay.mark, 'untracked');

  // 7. Brand-new user with 0 blocks -> untracked
  const newUser = evaluateRoutineDayMark({
    dateKey: todayKey,
    todayKey,
    startedAtKey: null,
    record: undefined,
    currentBlocksCount: 0,
    activeBlockIds: [],
  });
  assert.equal(newUser.mark, 'untracked');
});

test('computeRoutineStreak preserves yesterday streak while today is in progress and increments when today completes', () => {
  const todayKey = '2026-11-29';
  const startedAtKey = '2026-11-20';
  const blockIds = ['b1', 'b2'];

  const history: RoutineHistoryMap = {
    '2026-11-26': {
      date: '2026-11-26',
      completedBlockIds: ['b1'], // partial breaks full streak before 27th
      completedStepKeys: [],
      totalBlocks: 2,
      updatedAt: 1,
    },
    '2026-11-27': {
      date: '2026-11-27',
      completedBlockIds: ['b1', 'b2'],
      completedStepKeys: [],
      totalBlocks: 2,
      updatedAt: 1,
    },
    '2026-11-28': {
      date: '2026-11-28',
      completedBlockIds: ['b1', 'b2'],
      completedStepKeys: [],
      totalBlocks: 2,
      updatedAt: 1,
    },
  };

  // Morning of Nov 29 (0/2 done today) -> streak from Nov 27 + Nov 28 = 2 days
  const morningStreak = computeRoutineStreak({
    todayKey,
    startedAtKey,
    history,
    currentBlocksCount: 2,
    activeBlockIds: blockIds,
  });
  assert.equal(morningStreak, 2);

  // Completing today (2/2) -> streak becomes 3 days
  history[todayKey] = {
    date: todayKey,
    completedBlockIds: ['b1', 'b2'],
    completedStepKeys: [],
    totalBlocks: 2,
    updatedAt: 2,
  };
  const completedTodayStreak = computeRoutineStreak({
    todayKey,
    startedAtKey,
    history,
    currentBlocksCount: 2,
    activeBlockIds: blockIds,
  });
  assert.equal(completedTodayStreak, 3);
});
