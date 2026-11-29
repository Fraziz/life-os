'use client';

import React from 'react';
import DailyRoutineChecklist from '@/components/habits/DailyRoutineChecklist';
import PairedPageSwitcher from '@/components/layout/PairedPageSwitcher';
import styles from './page.module.css';

const ROUTINE_CALENDAR_TABS = [
  { label: 'Daily Routine', href: '/routine' },
  { label: 'Calendar', href: '/calendar' },
];

export default function RoutinePage() {
  return (
    <div className={styles.page}>
      <PairedPageSwitcher
        ariaLabel="Routines and Calendar views"
        tabs={ROUTINE_CALENDAR_TABS}
      />
      <DailyRoutineChecklist />
    </div>
  );
}
