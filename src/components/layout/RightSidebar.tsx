'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, Bell } from 'lucide-react';

import { useSearch } from '@/context/SearchContext';
import { useReminders } from '@/context/ReminderContext';
import { useCalendar } from '@/context/CalendarContext';
import { getTodayDateKey } from '@/utils/dailyRoutineReminder';
import ThemeOrbButton from './ThemeOrbButton';
import styles from './RightSidebar.module.css';

export default function RightSidebar() {
  const { openSearch } = useSearch();
  const { unreadCount } = useReminders();
  const { getDeadlinesForDate, getEventsForDate, getScheduledBlocksForDate } = useCalendar();

  const todayStr = getTodayDateKey();
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateKey());
  const [calendarExpanded, setCalendarExpanded] = useState(false);
  const [viewDate, setViewDate] = useState<Date>(() => new Date());

  const formatDayDateStr = (y: number, m: number, d: number) => {
    const mm = String(m + 1).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    return `${y}-${mm}-${dd}`;
  };

  const formatFriendlyDate = (dateStr: string) => {
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      return dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const prevMonth = () => {
    setViewDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };
  const nextMonth = () => {
    setViewDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const monthName = viewDate.toLocaleDateString([], { month: 'long', year: 'numeric' });
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const calendarDays = useMemo(() => {
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDayIndex; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [year, month]);

  const hasNotifications = unreadCount > 0;
  const bellTooltip = hasNotifications
    ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`
    : 'Notifications';

  const selectedDeadlines = useMemo(
    () => getDeadlinesForDate(selectedDate),
    [getDeadlinesForDate, selectedDate]
  );
  const selectedEvents = useMemo(
    () => getEventsForDate(selectedDate),
    [getEventsForDate, selectedDate]
  );
  const selectedBlocks = useMemo(
    () => getScheduledBlocksForDate(selectedDate),
    [getScheduledBlocksForDate, selectedDate]
  );
  const totalSelectedMarks =
    selectedDeadlines.length + selectedEvents.length + selectedBlocks.length;

  return (
    <aside className={styles.rightSidebar} aria-label="Today companion rail">
      {/* ── Top Utility Search & Icon Actions ── */}
      <div className={styles.topUtilityRow} data-tour="right-utility">
        <div
          className={styles.searchBox}
          onClick={openSearch}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') openSearch();
          }}
          role="button"
          tabIndex={0}
        >
          <Search size={15} className={styles.searchIcon} />
          <span className={styles.searchPlaceholder}>Search...</span>
        </div>

        <div className={styles.utilityIcons}>
          <ThemeOrbButton size={17} />

          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => window.dispatchEvent(new CustomEvent('open-reminders'))}
            title={bellTooltip}
            aria-label={bellTooltip}
          >
            <Bell size={17} />
            {hasNotifications && (
              <span
                className={styles.notificationBadge}
                aria-label={`${unreadCount} unread notifications`}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ── Schedule & Collapsible Month Grid ── */}
      <div className={styles.widgetCard}>
        <div className={styles.calendarHeader}>
          <span className={styles.calendarTitle}>Schedule</span>
          <button
            type="button"
            className={styles.jumpTodayBtn}
            onClick={() => setCalendarExpanded((v) => !v)}
            aria-expanded={calendarExpanded}
          >
            {calendarExpanded ? 'Hide month' : 'Month'}
          </button>
        </div>

        {calendarExpanded && (
          <div className={styles.monthCollapseWrap}>
            <div className={styles.monthNavRow}>
              <span className={styles.monthName}>{monthName}</span>
              <div className={styles.navArrows}>
                <button
                  type="button"
                  onClick={prevMonth}
                  className={styles.arrowBtn}
                  aria-label="Previous month"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={nextMonth}
                  className={styles.arrowBtn}
                  aria-label="Next month"
                >
                  ›
                </button>
              </div>
            </div>

            <div className={styles.calendarGrid}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
                <div key={`${d}-${idx}`} className={styles.calDayLabel}>
                  {d}
                </div>
              ))}

              {calendarDays.map((d, index) => {
                if (d === null) {
                  return <div key={`empty-${index}`} className={styles.calEmptyCell} />;
                }

                const dayDateStr = formatDayDateStr(year, month, d);
                const dayDeadlines = getDeadlinesForDate(dayDateStr);
                const dayEvents = getEventsForDate(dayDateStr);
                const dayBlocks = getScheduledBlocksForDate(dayDateStr);
                const hasDeadline = dayDeadlines.length > 0;
                const isSelected = dayDateStr === selectedDate;
                const active = dayDateStr === todayStr;

                const dotKinds: Array<'deadline' | 'event' | 'block'> = [
                  ...dayDeadlines.map(() => 'deadline' as const),
                  ...dayEvents.map(() => 'event' as const),
                  ...dayBlocks.map(() => 'block' as const),
                ].slice(0, 4);

                return (
                  <div
                    key={`day-${d}`}
                    onClick={() => setSelectedDate(dayDateStr)}
                    className={`${styles.calDayCell} ${active ? styles.calActiveDay : ''} ${
                      isSelected ? styles.calSelectedDay : ''
                    } ${hasDeadline ? styles.calHasDeadline : ''}`}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setSelectedDate(dayDateStr);
                    }}
                  >
                    <span className={styles.calDayNumber}>{d}</span>
                    <div className={styles.calDotsRow}>
                      {dotKinds.map((kind, dIdx) => (
                        <span
                          key={`${kind}-${dIdx}`}
                          className={`${styles.calDot} ${
                            kind === 'deadline'
                              ? styles.calDotDeadline
                              : kind === 'event'
                              ? styles.calDotEvent
                              : styles.calDotBlock
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div
          className={styles.selectedDayAgenda}
          style={!calendarExpanded ? { marginTop: 6, paddingTop: 8 } : undefined}
        >
          <div className={styles.agendaHeader}>
            <div className={styles.agendaDateTitle}>
              <span>{formatFriendlyDate(selectedDate)}</span>
              {selectedDate === todayStr && <span className={styles.todayBadge}>Today</span>}
            </div>
            {selectedDate !== todayStr && (
              <button
                type="button"
                className={styles.jumpTodayBtn}
                onClick={() => {
                  setSelectedDate(todayStr);
                  setViewDate(new Date());
                }}
              >
                Today
              </button>
            )}
          </div>

          <div className={styles.agendaItemsList}>
            {selectedDeadlines.map((dl) => {
              const href =
                dl.sourceType === 'project'
                  ? `/projects?highlight=${dl.entityId}`
                  : dl.sourceType === 'goal'
                  ? `/goals?highlight=${dl.entityId}`
                  : dl.sourceType === 'milestone'
                  ? `/milestones?highlight=${dl.entityId}`
                  : `/tasks?highlight=${dl.entityId}`;
              return (
                <Link
                  key={dl.id}
                  href={href}
                  className={styles.agendaItem}
                  style={{ textDecoration: 'none' }}
                >
                  <span
                    className={`${styles.calDot} ${styles.calDotDeadline}`}
                    style={{ marginTop: 6 }}
                  />
                  <div className={styles.agendaItemContent}>
                    <span className={styles.agendaItemTitle}>{dl.title}</span>
                    <div className={styles.agendaItemMetaRow}>
                      <span className={styles.agendaSourceBadge}>{dl.sourceType}</span>
                    </div>
                  </div>
                </Link>
              );
            })}

            {selectedEvents.map((evt) => (
              <Link
                key={evt.id}
                href="/calendar"
                className={styles.agendaItem}
                style={{ textDecoration: 'none' }}
              >
                <span
                  className={`${styles.calDot} ${styles.calDotEvent}`}
                  style={{ marginTop: 6 }}
                />
                <div className={styles.agendaItemContent}>
                  <span className={styles.agendaItemTitle}>{evt.title}</span>
                  <div className={styles.agendaItemMetaRow}>
                    <span>
                      {evt.startTime}
                      {evt.endTime ? ` – ${evt.endTime}` : ''}
                    </span>
                  </div>
                </div>
              </Link>
            ))}

            {selectedBlocks.map((blk) => (
              <Link
                key={blk.id}
                href={`/tasks?highlight=${blk.taskId}`}
                className={styles.agendaItem}
                style={{ textDecoration: 'none' }}
              >
                <span
                  className={`${styles.calDot} ${styles.calDotBlock}`}
                  style={{ marginTop: 6 }}
                />
                <div className={styles.agendaItemContent}>
                  <span className={styles.agendaItemTitle}>{blk.taskTitle}</span>
                  <div className={styles.agendaItemMetaRow}>
                    <span>
                      {blk.startTime} ({blk.durationMinutes}m)
                    </span>
                  </div>
                </div>
              </Link>
            ))}

            {totalSelectedMarks === 0 && (
              <div className={styles.agendaEmptyState}>No deadlines today</div>
            )}
          </div>

          <Link href="/calendar" className={styles.openCalendarLink}>
            Open Calendar
          </Link>
        </div>
      </div>
    </aside>
  );
}
