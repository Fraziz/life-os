'use client';

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTasks } from '@/context/TaskContext';
import { useProjects } from '@/context/ProjectContext';
import { useGoals } from '@/context/GoalContext';
import { useMilestones } from '@/context/MilestoneContext';
import { useSettings } from '@/context/SettingsContext';
import type { Task, TaskStatus, TaskPriority } from '@/types';
import { makeTaskEasierSteps } from '@/utils/makeTaskEasier';
import {
  CheckSquare,
  Square,
  Check,
  Plus,
  Edit2,
  Trash2,
  Calendar,
  Clock,
  Tag,
  ArrowRight,
  X,
  RotateCcw,
  ChevronRight,
  ChevronDown,
  ListTodo,
  ListTree,
  ExternalLink,
  GitFork,
  Layers,
  LayoutList,
  Archive,
  Columns,
  LayoutGrid,
  Bell,
  Eye,
  EyeOff,
} from 'lucide-react';
import { playSuccessChime, playSubtaskTick, triggerDopamineBurst } from '@/utils/soundAndDopamine';
import { formatTagLabel } from '@/utils/tagUtils';
import styles from './page.module.css';
import EntityFiles from '@/components/files/EntityFiles';
import PageSkeleton from '@/components/ui/PageSkeleton';
import AutoLinkText from '@/components/ui/AutoLinkText';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import BulkActionBar from '@/components/ui/BulkActionBar';
import SelectCheckbox, { shouldToggleSelectionOnCardClick } from '@/components/ui/SelectCheckbox';
import MasonryGrid from '@/components/ui/MasonryGrid';
import { handleCleanPasteEvent, cleanMarkdownText } from '@/utils/textCleaner';
import { resolveTaskHierarchy } from '@/utils/hierarchyResolver';

const STATUS_COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To Do' },
  { id: 'doing', label: 'Doing' },
  { id: 'done', label: 'Done' },
];

export default function TasksPage() {
  const {
    tasks,
    quickAddTask,
    addTask,
    updateTask,
    updateTaskStatus,
    toggleTaskDone,
    toggleTaskReminder,
    addSubtask,
    breakdownTask,
    promoteSubtaskToTask,
    toggleSubtask,
    deleteSubtask,
    deleteTask,
    clearDoneTasks,
    resetToDefaultTasks,
    isLoaded,
  } = useTasks();

  const { projects } = useProjects();
  const { goals } = useGoals();
  const { milestones } = useMilestones();
  const { settings } = useSettings();
  const searchParams = useSearchParams();
  const highlightId = searchParams.get('highlight');

  useEffect(() => {
    if (highlightId) {
      const el = document.getElementById(`task-card-${highlightId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [highlightId, isLoaded]);

  // Quick Add State
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('medium');
  const [quickStatus, setQuickStatus] = useState<TaskStatus>('todo');
  const [quickProjectId, setQuickProjectId] = useState<string>('');
  const [quickGoalId, setQuickGoalId] = useState<string>('');

  // Filters & Views
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [hideDone, setHideDone] = useState<boolean>(false);
  const [doneTimeframe, setDoneTimeframe] = useState<'all' | 'today' | 'week' | 'month'>('all');

  // Done column optimization states (for managing 100+ completed tasks)
  const [doneViewMode, setDoneViewMode] = useState<'grouped' | 'compact' | 'all'>('grouped');
  const [doneDisplayLimit, setDoneDisplayLimit] = useState<number>(10);
  const [isOlderDoneExpanded, setIsOlderDoneExpanded] = useState<boolean>(false);

  // View mode switcher: 'board' (Kanban) vs 'notes' (Google Keep / Notes masonry)
  const [taskLayout, setTaskLayout] = useState<'board' | 'notes'>('board');

  // Mobile View Switcher & Column Collapse (for managing large task lists)
  const [mobileColFilter, setMobileColFilter] = useState<'all' | TaskStatus>('all');
  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});

  const toggleColumnCollapse = (colId: string) => {
    setCollapsedCols((prev) => ({ ...prev, [colId]: !prev[colId] }));
  };

  // Multi-selection for bulk delete/archive
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [isSelectMode, setIsSelectMode] = useState(false);

  const toggleSelectTask = (id: string) => {
    setSelectedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllTasks = () => {
    const visibleTasks = filteredTasks.filter((t) => mobileColFilter === 'all' || t.status === mobileColFilter);
    setSelectedTaskIds(new Set(visibleTasks.map((t) => t.id)));
    setIsSelectMode(true);
  };

  const handleDeselectAllTasks = () => {
    setSelectedTaskIds(new Set());
  };

  const handleBatchDeleteTasks = () => {
    selectedTaskIds.forEach((id) => deleteTask(id));
    setSelectedTaskIds(new Set());
    setIsSelectMode(false);
  };

  const handleBatchArchiveTasks = () => {
    selectedTaskIds.forEach((id) => updateTaskStatus(id, 'done'));
    setSelectedTaskIds(new Set());
    setIsSelectMode(false);
  };

  // Breakdown Modal State
  const [breakdownModalOpen, setBreakdownModalOpen] = useState(false);
  const [breakdownTargetTask, setBreakdownTargetTask] = useState<Task | null>(null);
  const [breakdownStepsText, setBreakdownStepsText] = useState('');
  const [makingEasierId, setMakingEasierId] = useState<string | null>(null);
  const [modalSuggestingBusy, setModalSuggestingBusy] = useState(false);
  const [rescheduleMenuTaskId, setRescheduleMenuTaskId] = useState<string | null>(null);

  // Collapsible subtask checklists
  const [expandedTasksMap, setExpandedTasksMap] = useState<Record<string, boolean>>({});

  const toggleTaskSubtasksExpand = (taskId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setExpandedTasksMap((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  // Safe in-app confirmation modal (eliminates browser-blocking confirm() calls)
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Inline Subtask Adder states (taskId -> newSubtaskTitle)
  const [activeSubtaskTaskId, setActiveSubtaskTaskId] = useState<string | null>(null);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');

  // Modal Editor State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const [modalTitle, setModalTitle] = useState('');
  const [modalDesc, setModalDesc] = useState('');
  const [modalStatus, setModalStatus] = useState<TaskStatus>('todo');
  const [modalPriority, setModalPriority] = useState<TaskPriority>('medium');
  const [modalDueDate, setModalDueDate] = useState('');
  const [modalEst, setModalEst] = useState<number | ''>('');
  const [modalAct, setModalAct] = useState<number | ''>('');
  const [modalProjectId, setModalProjectId] = useState('');
  const [modalGoalId, setModalGoalId] = useState('');
  const [modalMilestoneId, setModalMilestoneId] = useState('');
  const [modalTags, setModalTags] = useState('');
  const [modalColor, setModalColor] = useState('');

  if (!isLoaded) {
    return <PageSkeleton variant="tasks" cardsCount={6} showMetrics={true} showControls={true} />;
  }

  const handleQuickAddSubmit = (e?: React.FormEvent | React.KeyboardEvent) => {
    e?.preventDefault();
    const cleaned = cleanMarkdownText(quickTitle);
    if (!cleaned) return;

    const resolvedGoalId = quickGoalId || projects.find((p) => p.id === quickProjectId)?.goalId;
    quickAddTask(cleaned, {
      priority: quickPriority,
      status: quickStatus,
      projectId: quickProjectId || undefined,
      goalId: resolvedGoalId || undefined,
    });
    setQuickTitle('');
    setQuickProjectId('');
    setQuickGoalId('');
    playSuccessChime();
    triggerDopamineBurst();
  };

  const openCreateModal = () => {
    setEditingTask(null);
    setModalTitle('');
    setModalDesc('');
    setModalStatus('todo');
    setModalPriority('medium');
    setModalDueDate(new Date().toISOString().split('T')[0]);
    setModalEst('');
    setModalAct('');
    setModalProjectId(projects[0]?.id || '');
    setModalGoalId(projects[0]?.goalId || goals[0]?.id || '');
    setModalMilestoneId('');
    setModalTags('');
    setModalColor('');
    setModalOpen(true);
  };

  const openEditModal = (t: Task) => {
    setEditingTask(t);
    setModalTitle(t.title);
    setModalDesc(t.description || '');
    setModalStatus(t.status);
    setModalPriority(t.priority);
    setModalDueDate(t.dueDate || '');
    setModalEst(t.estimatedDuration ?? '');
    setModalAct(t.actualDuration ?? '');
    setModalProjectId(t.projectId || '');
    const parentProj = projects.find((p) => p.id === t.projectId);
    setModalGoalId(t.goalId || parentProj?.goalId || '');
    setModalMilestoneId(t.milestoneId || '');
    setModalTags((Array.isArray(t.tags) ? t.tags : []).join(', '));
    setModalColor(t.color || '');
    setModalOpen(true);
  };

  const openBreakdownModal = (t: Task) => {
    setBreakdownTargetTask(t);
    setBreakdownStepsText('');
    setBreakdownModalOpen(true);
  };

  const handleMakeTaskEasierInline = async (t: Task) => {
    if (makingEasierId) return;
    setMakingEasierId(t.id);
    try {
      const { steps } = await makeTaskEasierSteps(t, settings.aiSettings);
      breakdownTask(t.id, steps);
      setExpandedTasksMap((prev) => ({ ...prev, [t.id]: true }));
      playSubtaskTick();
    } finally {
      setMakingEasierId(null);
    }
  };

  const handleSuggestStepsInModal = async () => {
    if (!breakdownTargetTask || modalSuggestingBusy) return;
    setModalSuggestingBusy(true);
    try {
      const { steps } = await makeTaskEasierSteps(breakdownTargetTask, settings.aiSettings);
      setBreakdownStepsText(steps.join('\n'));
    } finally {
      setModalSuggestingBusy(false);
    }
  };

  const handleQuickReschedule = (task: Task, mode: 'today' | 'tomorrow' | 'next-week' | 'later') => {
    const now = new Date();
    const toLocalIso = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    if (mode === 'later') {
      updateTask(task.id, { dueDate: undefined, status: 'backlog' });
    } else if (mode === 'today') {
      updateTask(task.id, { dueDate: toLocalIso(now), status: task.status === 'backlog' ? 'todo' : task.status });
    } else if (mode === 'tomorrow') {
      const tmr = new Date(now.getTime() + 86_400_000);
      updateTask(task.id, { dueDate: toLocalIso(tmr) });
    } else if (mode === 'next-week') {
      const nw = new Date(now.getTime() + 7 * 86_400_000);
      updateTask(task.id, { dueDate: toLocalIso(nw) });
    }
    setRescheduleMenuTaskId(null);
  };

  const handleTaskToggle = (e: React.MouseEvent, taskId: string) => {
    toggleTaskDone(taskId);
    playSuccessChime();
    triggerDopamineBurst(e.clientX, e.clientY);
  };

  const handleSubtaskToggleDopamine = (e: React.MouseEvent, taskId: string, subId: string) => {
    toggleSubtask(taskId, subId);
    playSubtaskTick();
    triggerDopamineBurst(e.clientX, e.clientY);
  };

  const handleBreakdownSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!breakdownTargetTask || !breakdownStepsText.trim()) return;

    const lines = breakdownStepsText
      .split('\n')
      .map((l) => cleanMarkdownText(l))
      .filter((l) => l.length > 0);

    breakdownTask(breakdownTargetTask.id, lines);
    playSuccessChime();
    triggerDopamineBurst();
    setBreakdownModalOpen(false);
    setBreakdownStepsText('');
    setBreakdownTargetTask(null);
  };

  const handleModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTitle = cleanMarkdownText(modalTitle);
    if (!cleanedTitle) return;

    const parsedTags = modalTags
      .split(',')
      .map((tag) => cleanMarkdownText(tag))
      .filter(Boolean);

    const cleanedDesc = modalDesc.trim() ? cleanMarkdownText(modalDesc) : undefined;

    if (editingTask) {
      updateTask(editingTask.id, {
        title: cleanedTitle,
        description: cleanedDesc,
        status: modalStatus,
        priority: modalPriority,
        dueDate: modalDueDate || undefined,
        estimatedDuration: typeof modalEst === 'number' ? modalEst : undefined,
        actualDuration: typeof modalAct === 'number' ? modalAct : undefined,
        projectId: modalProjectId || undefined,
        goalId: modalGoalId || undefined,
        milestoneId: modalMilestoneId || undefined,
        tags: parsedTags,
        color: modalColor || undefined,
      });
    } else {
      addTask({
        title: cleanedTitle,
        description: cleanedDesc,
        status: modalStatus,
        priority: modalPriority,
        dueDate: modalDueDate || undefined,
        estimatedDuration: typeof modalEst === 'number' ? modalEst : undefined,
        actualDuration: typeof modalAct === 'number' ? modalAct : undefined,
        projectId: modalProjectId || undefined,
        goalId: modalGoalId || undefined,
        milestoneId: modalMilestoneId || undefined,
        tags: parsedTags,
        color: modalColor || undefined,
        subtasks: [],
      });
    }
    setModalOpen(false);
  };

  const handleAddSubtaskSubmit = (taskId: string, e?: React.FormEvent, keepOpen = false) => {
    e?.preventDefault();
    if (!newSubtaskTitle.trim()) {
      setActiveSubtaskTaskId(null);
      return;
    }

    if (newSubtaskTitle.includes('\n')) {
      const lines = newSubtaskTitle
        .split('\n')
        .map((l) => l.trim().replace(/^[-*•]\s*/, ''))
        .filter((l) => l.length > 0 && !l.startsWith('#'));
      lines.forEach((line) => addSubtask(taskId, line));
    } else {
      addSubtask(taskId, newSubtaskTitle.trim());
    }
    playSubtaskTick();
    setExpandedTasksMap((prev) => ({ ...prev, [taskId]: true }));
    setNewSubtaskTitle('');
    if (!keepOpen) {
      setActiveSubtaskTaskId(null);
    }
  };

  const isDateToday = (dateStr?: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  };

  const isDateThisWeek = (dateStr?: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - d.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays <= 7;
  };

  const isDateThisMonth = (dateStr?: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth()
    );
  };

  const filteredTasks = tasks.filter((t) => {
    const { parentProject, parentGoal } = resolveTaskHierarchy(t, projects, goals, milestones);
    void parentProject;
    void parentGoal;

    if (hideDone && t.status === 'done') return false;
    if (t.status === 'done' && doneTimeframe !== 'all') {
      const taskDate = t.completedAt || t.updatedAt || t.createdAt;
      if (doneTimeframe === 'today' && !isDateToday(taskDate)) return false;
      if (doneTimeframe === 'week' && !isDateThisWeek(taskDate)) return false;
      if (doneTimeframe === 'month' && !isDateThisMonth(taskDate)) return false;
    }
    if (projectFilter !== 'all') {
      const matchesProjId = t.projectId === projectFilter || parentProject?.id === projectFilter;
      if (!matchesProjId) return false;
    }
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    return true;
  });

  const renderCompactDoneRow = (task: Task) => {
    const { parentProject, parentGoal } = resolveTaskHierarchy(
      task,
      projects,
      goals,
      milestones
    );
    const doneDate = task.completedAt || task.updatedAt;
    const timeFormatted = doneDate
      ? new Date(doneDate).toLocaleDateString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    const isHighlighted = highlightId === task.id;

    const isCompactSelected = selectedTaskIds.has(task.id);
    const isSelectionActive = isSelectMode || selectedTaskIds.size > 0;

    return (
      <div
        key={task.id}
        id={`task-card-${task.id}`}
        className={styles.compactDoneRow}
        onClick={(e) => {
          if (shouldToggleSelectionOnCardClick(e, isSelectionActive)) {
            toggleSelectTask(task.id);
          }
        }}
        style={{
          boxShadow: isCompactSelected ? '0 0 0 1.5px var(--color-accent)' : isHighlighted ? '0 0 0 2px var(--color-accent)' : undefined,
          borderColor: isCompactSelected ? 'var(--color-accent)' : isHighlighted ? 'var(--color-accent)' : undefined,
          background: isCompactSelected ? 'var(--color-surface-2)' : undefined,
          cursor: isSelectionActive ? 'pointer' : undefined,
        }}
      >
        <SelectCheckbox
          checked={isCompactSelected}
          onToggle={() => toggleSelectTask(task.id)}
          selectionMode={isSelectMode || selectedTaskIds.size > 0}
          ariaLabel={`Select task ${task.title}`}
        />
        <button
          className={`${styles.checkboxBtn} ${styles.checked}`}
          onClick={(e) => handleTaskToggle(e, task.id)}
          title="Mark uncompleted"
        >
          <CheckSquare size={16} />
        </button>
        <div className={styles.compactDoneInfo}>
          <span className={styles.compactDoneTitle} title={task.title}>
            {task.title}
          </span>
          {parentGoal && (
            <span className={styles.compactGoalChip} title={`Goal: ${parentGoal.title}`}>
              Goal: {parentGoal.title}
            </span>
          )}
          {parentProject && (
            <span className={styles.compactProjectChip} title={`Project: ${parentProject.title}`}>
              Project: {parentProject.title}
            </span>
          )}
        </div>
        <span className={styles.compactDoneTime}>{timeFormatted}</span>
        <div className={styles.compactDoneActions}>
          <button
            className={styles.compactActionBtn}
            onClick={() => updateTaskStatus(task.id, 'doing')}
            title="Move back to Doing"
          >
            <RotateCcw size={12} />
          </button>
          <button
            className={styles.compactActionBtn}
            onClick={() => openEditModal(task)}
            title="Edit Task"
          >
            <Edit2 size={12} />
          </button>
          <button
            className={`${styles.compactActionBtn} ${styles.deleteBtn}`}
            onClick={() => {
              setConfirmDialog({
                isOpen: true,
                title: 'Delete Task',
                message: `Are you sure you want to delete "${task.title}"? This cannot be undone.`,
                confirmLabel: 'Delete Task',
                onConfirm: () => deleteTask(task.id),
              });
            }}
            title="Delete task"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    );
  };

  const renderTaskCard = (task: Task, col: typeof STATUS_COLUMNS[0]) => {
    const { parentProject, parentGoal, parentMilestone } = resolveTaskHierarchy(
      task,
      projects,
      goals,
      milestones
    );

    const isDone = task.status === 'done';
    const isCompound = task.isCompound || task.subtasks.length > 0;
    const completedSubs = task.subtasks.filter((s) => s.completed).length;
    const subPercent = task.subtasks.length > 0 ? Math.round((completedSubs / task.subtasks.length) * 100) : 0;

    const accentColor = task.color || null;
    const cardBg = accentColor && !isDone
      ? `linear-gradient(135deg, var(--color-surface) 0%, ${accentColor}18 100%)`
      : undefined;

    const isHighlighted = highlightId === task.id;
    const isSelected = selectedTaskIds.has(task.id);
    const isSelectionActive = isSelectMode || selectedTaskIds.size > 0;

    return (
      <article
        key={task.id}
        id={`task-card-${task.id}`}
        className={`${styles.taskCard} ${isDone ? styles.doneCard : ''}`}
        onClick={(e) => {
          if (shouldToggleSelectionOnCardClick(e, isSelectionActive)) {
            toggleSelectTask(task.id);
          }
        }}
        style={{
          background: isSelected ? 'var(--color-surface-2)' : cardBg,
          boxShadow: isSelected ? '0 0 0 1.5px var(--color-accent)' : isHighlighted ? '0 0 0 2px var(--color-accent)' : undefined,
          borderColor: isSelected ? 'var(--color-accent)' : isHighlighted ? 'var(--color-accent)' : undefined,
          cursor: isSelectionActive ? 'pointer' : undefined,
        }}
      >
        <div className={styles.taskTopRow}>
          <div className={styles.checkTitleRow}>
            <SelectCheckbox
              checked={isSelected}
              onToggle={() => toggleSelectTask(task.id)}
              selectionMode={isSelectMode || selectedTaskIds.size > 0}
              ariaLabel={`Select task ${task.title}`}
            />
            <button
              className={`${styles.checkboxBtn} ${isDone ? styles.checked : ''}`}
              onClick={(e) => handleTaskToggle(e, task.id)}
              title={isDone ? 'Mark uncompleted' : 'Mark done'}
            >
              {isDone ? <CheckSquare size={18} /> : <Square size={18} />}
            </button>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '2px' }}>
                <h3 className={`${styles.taskTitle} ${isDone ? styles.strikethrough : ''}`}>
                  <AutoLinkText text={task.title} />
                </h3>
                {isCompound && (
                  <span className={styles.compoundBadge}>
                    <ListTree size={10} /> Compound
                  </span>
                )}
                {task.subtasks.length > 0 && (
                  <button
                    type="button"
                    className={styles.subtaskBadgeBtn}
                    onClick={(e) => toggleTaskSubtasksExpand(task.id, e)}
                    title="Toggle subtask checklist"
                  >
                    <span>{completedSubs}/{task.subtasks.length} steps</span>
                    <span style={{ fontSize: '9px' }}>{expandedTasksMap[task.id] ? '▲' : '▼'}</span>
                  </button>
                )}
              </div>
              {task.description && (
                <p className={styles.taskDesc}><AutoLinkText text={task.description} /></p>
              )}
            </div>
          </div>

          <span className={`${styles.priorityBadge} ${styles[task.priority]}`}>
            {task.priority}
          </span>
        </div>

        {/* ── Subtask Progress Mini-bar (Interactive Toggle) ── */}
        {task.subtasks.length > 0 && (
          <button
            type="button"
            className={styles.subtaskCollapseTrigger}
            onClick={(e) => toggleTaskSubtasksExpand(task.id, e)}
            title={expandedTasksMap[task.id] ? 'Collapse subtasks' : 'Expand subtasks'}
          >
            <div className={styles.subtaskProgressHeader}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <ListTree size={11} style={{ color: 'var(--color-accent)' }} />
                <span>Subtasks</span>
              </span>
              <span style={{ fontWeight: 600 }}>
                {completedSubs}/{task.subtasks.length} ({subPercent}%) {expandedTasksMap[task.id] ? '▲' : '▼'}
              </span>
            </div>
            <div className={styles.subtaskMiniBar}>
              <div
                className={styles.subtaskMiniFill}
                style={{ width: `${subPercent}%` }}
              />
            </div>
          </button>
        )}

        {/* ── Subtasks Section (Collapsible) ── */}
        {task.subtasks.length > 0 && expandedTasksMap[task.id] && (
          <div className={styles.subtasksBox}>
            {task.subtasks.map((sub) => (
              <div
                key={sub.id}
                className={`${styles.subtaskRow} ${sub.completed ? styles.done : ''}`}
              >
                <button
                  className={styles.checkboxBtn}
                  onClick={(e) => handleSubtaskToggleDopamine(e, task.id, sub.id)}
                >
                  {sub.completed ? <CheckSquare size={13} /> : <Square size={13} />}
                </button>
                <span style={{ flex: 1 }}><AutoLinkText text={sub.title} /></span>

                {/* Promote subtask to standalone task */}
                <button
                  className={styles.actionBtn}
                  onClick={() => promoteSubtaskToTask(task.id, sub.id)}
                  title="Promote to standalone task"
                >
                  <ExternalLink size={12} />
                </button>

                <button
                  className={styles.actionBtn}
                  onClick={() => deleteSubtask(task.id, sub.id)}
                  title="Remove subtask"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* ── Inline Subtask Adder ── */}
        <div className={styles.subtaskActionsRow}>
          {activeSubtaskTaskId === task.id ? (
            <form
              onSubmit={(e) => handleAddSubtaskSubmit(task.id, e, true)}
              className={styles.subtaskAddForm}
            >
              <input
                type="text"
                className={styles.subtaskAddInput}
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubtaskSubmit(task.id, e, true);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setActiveSubtaskTaskId(null);
                  }
                }}
                placeholder="Add subtask... (Enter to add more)"
                autoFocus
              />
              <button type="submit" className={styles.subtaskInlineActionBtn} title="Save (Enter)">
                <Check size={13} />
              </button>
              <button
                type="button"
                className={styles.subtaskInlineActionBtn}
                onClick={() => setActiveSubtaskTaskId(null)}
                title="Done (Esc)"
              >
                <X size={13} />
              </button>
            </form>
          ) : (
            <div className={styles.easierActionsInline}>
              <button
                type="button"
                className={styles.addSubtaskBtn}
                onClick={() => {
                  setActiveSubtaskTaskId(task.id);
                  setNewSubtaskTitle('');
                  setExpandedTasksMap((prev) => ({ ...prev, [task.id]: true }));
                }}
                title="Add a subtask to this task"
              >
                <Plus size={12} /> Add subtask
              </button>

              {col.id !== 'done' && (
                <button
                  type="button"
                  className={styles.makeEasierBtn}
                  onClick={() => void handleMakeTaskEasierInline(task)}
                  disabled={makingEasierId === task.id}
                  title="Break this task into clear, actionable steps"
                >
                  <span>{makingEasierId === task.id ? 'Generating steps…' : 'Break Into Steps'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* ── Hierarchy & Formal Tag Pills (No # Hashtags, Deduplicated) ── */}
        {(() => {
          const usedNames = new Set(
            [parentGoal?.title, parentMilestone?.title, parentProject?.title]
              .filter(Boolean)
              .map((s) => String(s).trim().toLowerCase())
          );
          const cleanTags = (Array.isArray(task.tags) ? task.tags : []).filter((tg) => {
            const norm = String(tg || '').trim().toLowerCase();
            if (!norm || norm === 'do-it-now') return false;
            if (usedNames.has(norm)) return false;
            usedNames.add(norm);
            return true;
          });

          return (
            <div className={styles.tagsRow}>
              {parentGoal || parentMilestone || parentProject ? (
                <span className={styles.breadcrumbChain}>
                  {parentGoal && (
                    <span className={styles.goalBreadcrumbChip} title={`Goal: ${parentGoal.title}`}>
                      <span className={`${styles.chipDot} ${styles.chipDotGoal}`} />
                      <span className={styles.chipKindLabel}>Goal</span>
                      <span className={styles.chipText}>{parentGoal.title}</span>
                    </span>
                  )}
                  {parentMilestone && (
                    <span
                      className={styles.milestoneBreadcrumbChip}
                      title={`Milestone: ${parentMilestone.title}`}
                    >
                      <span className={`${styles.chipDot} ${styles.chipDotMilestone}`} />
                      <span className={styles.chipKindLabel}>Milestone</span>
                      <span className={styles.chipText}>{parentMilestone.title}</span>
                    </span>
                  )}
                  {parentProject && (
                    <span
                      className={styles.parentProjectChip}
                      title={`Project: ${parentProject.title}`}
                    >
                      <span className={`${styles.chipDot} ${styles.chipDotProject}`} />
                      <span className={styles.chipKindLabel}>Project</span>
                      <span className={styles.chipText}>{parentProject.title}</span>
                    </span>
                  )}
                </span>
              ) : (
                <button
                  type="button"
                  className={styles.assignHierarchyBtn}
                  onClick={() => openEditModal(task)}
                  title="Assign to Goal or Project"
                >
                  + Link Goal / Project
                </button>
              )}
              {cleanTags.map((tg) => (
                <span key={tg} className={styles.tagChip}>
                  {formatTagLabel(tg)}
                </span>
              ))}
            </div>
          );
        })()}

        {/* ── Card Footer ── */}
        <div className={styles.taskFooter}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
            {col.id !== 'done' ? (
              <button
                type="button"
                className={styles.calendarAddBtn}
                onClick={() =>
                  setRescheduleMenuTaskId((prev) => (prev === task.id ? null : task.id))
                }
                title="Reschedule task"
                aria-expanded={rescheduleMenuTaskId === task.id}
                style={
                  task.dueDate
                    ? { width: 'auto', padding: '2px 7px', gap: '4px', fontSize: '11px' }
                    : undefined
                }
              >
                <Calendar size={12} />
                {task.dueDate && <span>{task.dueDate}</span>}
              </button>
            ) : (
              task.dueDate && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <Calendar size={12} /> {task.dueDate}
                </span>
              )
            )}

            {rescheduleMenuTaskId === task.id && (
              <div className={styles.quickReschedulePopover} role="menu">
                <button
                  type="button"
                  className={styles.quickRescheduleItem}
                  onClick={() => handleQuickReschedule(task, 'today')}
                >
                  Today
                </button>
                <button
                  type="button"
                  className={styles.quickRescheduleItem}
                  onClick={() => handleQuickReschedule(task, 'tomorrow')}
                >
                  Tomorrow
                </button>
                <button
                  type="button"
                  className={styles.quickRescheduleItem}
                  onClick={() => handleQuickReschedule(task, 'next-week')}
                >
                  Next Week
                </button>
                <button
                  type="button"
                  className={styles.quickRescheduleItem}
                  onClick={() => handleQuickReschedule(task, 'later')}
                >
                  Move to Backlog
                </button>
              </div>
            )}

            {task.estimatedDuration && (
              <span className={styles.durationBadge} title="Estimated vs Actual Duration">
                <Clock size={12} /> {task.actualDuration || 0}/{task.estimatedDuration}m
              </span>
            )}
          </div>

          <div className={styles.cardActions}>
            {/* Quick Status Shift */}
            {col.id !== 'backlog' && (
              <button
                className={styles.actionBtn}
                onClick={() => {
                  const prev: Record<TaskStatus, TaskStatus> = {
                    done: 'doing',
                    doing: 'todo',
                    todo: 'backlog',
                    backlog: 'backlog',
                  };
                  updateTaskStatus(task.id, prev[task.status]);
                }}
                title="Move left"
              >
                ←
              </button>
            )}

            {col.id !== 'done' && (
              <button
                className={styles.actionBtn}
                onClick={() => {
                  const next: Record<TaskStatus, TaskStatus> = {
                    backlog: 'todo',
                    todo: 'doing',
                    doing: 'done',
                    done: 'done',
                  };
                  updateTaskStatus(task.id, next[task.status]);
                }}
                title="Move right"
              >
                →
              </button>
            )}

            <button
              className={`${styles.actionBtn} ${task.isReminder ? styles.actionBtnActive : ''}`}
              onClick={() => toggleTaskReminder(task.id)}
              title={task.isReminder ? "Remove reminder (clears from Today)" : "Set Reminder (Show on Today)"}
              style={task.isReminder ? { color: 'var(--color-warning, #f59e0b)' } : undefined}
            >
              <Bell size={13} style={task.isReminder ? { color: 'var(--color-warning, #f59e0b)' } : undefined} />
            </button>

            <EntityFiles variant="icon" entityType="task" entityId={task.id} title={task.title} />

            <button
              className={styles.actionBtn}
              onClick={() => openEditModal(task)}
              title="Edit Task"
            >
              <Edit2 size={14} />
            </button>

            <button
              className={`${styles.actionBtn} ${styles.deleteBtn}`}
              onClick={() => {
                setConfirmDialog({
                  isOpen: true,
                  title: 'Delete Task',
                  message: `Are you sure you want to delete "${task.title}"? This cannot be undone.`,
                  confirmLabel: 'Delete Task',
                  onConfirm: () => deleteTask(task.id),
                });
              }}
              title="Delete Task"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className={styles.page}>
      {/* ── Header ── */}
      <header className={styles.header}>
        <div className={styles.titleArea}>
          <h1 className={styles.title}>Tasks & Actions</h1>
        </div>

        <div className={styles.headerActions}>
          <button className={styles.quickAddBtn} onClick={openCreateModal}>
            <Plus size={16} /> Detailed Task
          </button>
        </div>
      </header>

      {/* ── Quick Add Bar ── */}
      <form className={styles.quickAddCard} onSubmit={handleQuickAddSubmit}>
        <div className={styles.quickAddRow}>
          <Plus size={16} className={styles.quickAddIcon} />
          <input
            type="text"
            className={styles.quickAddInput}
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            onPaste={(e) => handleCleanPasteEvent(e, setQuickTitle)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleQuickAddSubmit(e);
              }
            }}
            placeholder="Add a new task..."
            autoFocus
          />
          <div className={styles.quickAddActions}>
            <button
              type="button"
              className={styles.quickAddIconBtn}
              onClick={openCreateModal}
              title="Open Detailed Task Editor"
              aria-label="Open Detailed Task Editor"
            >
              <ListTodo size={15} />
            </button>
            <button
              type="submit"
              className={styles.quickAddBtn}
              onClick={handleQuickAddSubmit}
              aria-disabled={!quickTitle.trim()}
            >
              <span>Add</span>
              <kbd className={styles.quickAddKbd}>↵</kbd>
            </button>
          </div>
        </div>

        <div className={`${styles.quickAddMetaRow} ${quickTitle.trim() ? styles.quickAddMetaRowOpen : ''}`}>
          <div className={styles.quickAddPills}>
            <select
              className={styles.pillSelect}
              value={quickStatus}
              onChange={(e) => setQuickStatus(e.target.value as TaskStatus)}
            >
              <option value="todo">To Do</option>
              <option value="doing">Doing</option>
              <option value="backlog">Backlog</option>
              <option value="done">Done</option>
            </select>

            <select
              className={styles.pillSelect}
              value={quickPriority}
              onChange={(e) => setQuickPriority(e.target.value as TaskPriority)}
            >
              <option value="medium">Medium Priority</option>
              <option value="high">High Priority</option>
              <option value="urgent">Urgent</option>
              <option value="low">Low Priority</option>
            </select>

            <select
              className={styles.pillSelect}
              value={quickProjectId}
              onChange={(e) => {
                const pid = e.target.value;
                setQuickProjectId(pid);
                const proj = projects.find((p) => p.id === pid);
                if (proj?.goalId && !quickGoalId) {
                  setQuickGoalId(proj.goalId);
                }
              }}
              title="Assign Project"
              aria-label="Assign Project"
            >
              <option value="">No Project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Project: {p.title}
                </option>
              ))}
            </select>

            <select
              className={styles.pillSelect}
              value={quickGoalId}
              onChange={(e) => setQuickGoalId(e.target.value)}
              title="Assign Goal"
              aria-label="Assign Goal"
            >
              <option value="">No Goal</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  Goal: {g.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </form>

      {/* ── Minimalist Unified Task Controls Bar ── */}
      <div className={styles.controlsBar}>
        {/* Left: Status Column Tabs */}
        <div className={styles.taskTabsSwitcher} role="tablist" aria-label="Task status tabs">
          <button
            type="button"
            role="tab"
            aria-selected={mobileColFilter === 'all'}
            className={`${styles.taskTabBtn} ${mobileColFilter === 'all' ? styles.taskTabBtnActive : ''}`}
            onClick={() => setMobileColFilter('all')}
          >
            <span>All</span>
            <span className={styles.tabBadge}>{filteredTasks.length}</span>
          </button>
          {STATUS_COLUMNS.map((col) => {
            const count = filteredTasks.filter((t) => t.status === col.id).length;

            return (
              <button
                key={col.id}
                type="button"
                role="tab"
                aria-selected={mobileColFilter === col.id}
                className={`${styles.taskTabBtn} ${mobileColFilter === col.id ? styles.taskTabBtnActive : ''}`}
                onClick={() => setMobileColFilter(col.id)}
              >
                <span>{col.label}</span>
                <span className={styles.tabBadge}>{count}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Compact Filter Pills & View Switcher */}
        <div className={styles.controlsRightGroup}>
          <div className={styles.filtersGroup}>
            {/* Project Filter Pill */}
            <div className={styles.selectFilterWrap}>
              <select
                className={`${styles.selectFilter} ${projectFilter !== 'all' ? styles.selectFilterActive : ''}`}
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                title="Filter by Project"
                aria-label="Filter by Project"
              >
                <option value="all">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
              <ChevronDown size={11} className={styles.selectFilterChevron} />
            </div>

            {/* Priority Filter Pill */}
            <div className={styles.selectFilterWrap}>
              <select
                className={`${styles.selectFilter} ${priorityFilter !== 'all' ? styles.selectFilterActive : ''}`}
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                title="Filter by Priority"
                aria-label="Filter by Priority"
              >
                <option value="all">All Priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <ChevronDown size={11} className={styles.selectFilterChevron} />
            </div>

            {/* Done Timeframe Filter Pill */}
            {!hideDone && (
              <div className={styles.selectFilterWrap}>
                <select
                  className={`${styles.selectFilter} ${doneTimeframe !== 'all' ? styles.selectFilterActive : ''}`}
                  value={doneTimeframe}
                  onChange={(e) => setDoneTimeframe(e.target.value as any)}
                  title="Filter completed tasks by completion date"
                  aria-label="Filter completed tasks timeframe"
                >
                  <option value="all">Done: All Time</option>
                  <option value="today">Done: Today only</option>
                  <option value="week">Done: This Week</option>
                  <option value="month">Done: This Month</option>
                </select>
                <ChevronDown size={11} className={styles.selectFilterChevron} />
              </div>
            )}

            {/* Hide Done Toggle Pill */}
            <button
              type="button"
              className={`${styles.filterPillBtn} ${hideDone ? styles.filterPillBtnActive : ''}`}
              onClick={() => setHideDone(!hideDone)}
              title={hideDone ? 'Show completed tasks' : 'Hide completed tasks'}
              aria-label={hideDone ? 'Show completed tasks' : 'Hide completed tasks'}
            >
              {hideDone ? <EyeOff size={12} /> : <Eye size={12} />}
              <span>{hideDone ? 'Done Hidden' : 'Hide Done'}</span>
            </button>

            {/* Multi-Select Toggle Pill */}
            {!isSelectMode && selectedTaskIds.size === 0 ? (
              <button
                type="button"
                className={styles.filterPillBtn}
                onClick={() => setIsSelectMode(true)}
                title="Select tasks to delete or mark completed"
                aria-label="Enter selection mode"
              >
                <CheckSquare size={12} />
                <span>Select</span>
              </button>
            ) : (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <button
                  type="button"
                  className={`${styles.filterPillBtn} ${selectedTaskIds.size > 0 ? styles.filterPillBtnActive : ''}`}
                  onClick={() => {
                    const visibleTasks = filteredTasks.filter((t) => mobileColFilter === 'all' || t.status === mobileColFilter);
                    if (selectedTaskIds.size === visibleTasks.length) handleDeselectAllTasks();
                    else handleSelectAllTasks();
                  }}
                  title="Select all visible tasks"
                  aria-label="Select all tasks"
                >
                  <CheckSquare size={12} />
                  <span>{selectedTaskIds.size > 0 ? `${selectedTaskIds.size} Selected` : 'Select All'}</span>
                </button>
                <button
                  type="button"
                  className={styles.filterPillBtn}
                  onClick={() => {
                    setIsSelectMode(false);
                    handleDeselectAllTasks();
                  }}
                  title="Exit selection mode"
                >
                  <span>Done</span>
                </button>
              </div>
            )}
          </div>

          <div className={styles.toolbarDivider} />

          {/* View Mode Switcher: Board vs Google Notes Masonry */}
          <div className={styles.viewModeToggleGroup}>
            <button
              type="button"
              className={`${styles.viewModeBtn} ${taskLayout === 'board' ? styles.viewModeBtnActive : ''}`}
              onClick={() => setTaskLayout('board')}
              title="Kanban Board View"
              aria-label="Kanban Board View"
            >
              <Columns size={13} />
              <span>Board</span>
            </button>
            <button
              type="button"
              className={`${styles.viewModeBtn} ${taskLayout === 'notes' ? styles.viewModeBtnActive : ''}`}
              onClick={() => setTaskLayout('notes')}
              title="Google Notes View (Auto-adjusting cards)"
              aria-label="Google Notes View"
            >
              <LayoutGrid size={13} />
              <span>Notes</span>
            </button>
          </div>
        </div>
      </div>

      {taskLayout === 'notes' ? (
        <MasonryGrid
          items={filteredTasks.filter((t) => mobileColFilter === 'all' || t.status === mobileColFilter)}
          getKey={(t) => t.id}
          minColumnWidth={290}
          maxColumns={5}
          fallbackClassName={styles.notesMasonryGrid}
          estimateWeight={(t) =>
            110 +
            Math.ceil((t.title?.length || 0) / 30) * 18 +
            Math.ceil((t.description?.length || 0) / 34) * 16 +
            (t.subtasks?.length || 0) * 26
          }
          emptyState={
            <div style={{ textAlign: 'center', padding: 'var(--space-8) 16px', width: '100%' }}>
              <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: 0 }}>
                {tasks.length === 0 ? 'No tasks saved yet.' : 'No tasks match current filter'}
              </p>
              {tasks.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    resetToDefaultTasks();
                    playSuccessChime();
                  }}
                  style={{
                    marginTop: '12px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    minHeight: '38px',
                    padding: '0 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--color-surface-2)',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text)',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <RotateCcw size={13} />
                  <span>Restore Starter Tasks</span>
                </button>
              )}
            </div>
          }
          renderItem={(task) => {
            const col = STATUS_COLUMNS.find((c) => c.id === task.status) || STATUS_COLUMNS[0];
            return renderTaskCard(task, col);
          }}
        />
      ) : (
        /* ── Board Grid: Backlog | To Do | Doing | Done ── */
        <>
          {tasks.length === 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
                padding: '12px 16px',
                marginBottom: '12px',
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-lg)',
              }}
            >
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                No tasks in this workspace yet. Want to load your starter tasks?
              </span>
              <button
                type="button"
                onClick={() => {
                  resetToDefaultTasks();
                  playSuccessChime();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  minHeight: '34px',
                  padding: '0 12px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-surface-2)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <RotateCcw size={13} />
                <span>Restore Starter Tasks</span>
              </button>
            </div>
          )}
        <div className={`${styles.kanbanGrid} ${mobileColFilter !== 'all' ? styles.kanbanGridSingleCol : ''}`}>
        {STATUS_COLUMNS.filter((col) => mobileColFilter === 'all' || mobileColFilter === col.id).map((col) => {
          const colTasks = filteredTasks.filter((t) => t.status === col.id);
          const isCollapsed = Boolean(collapsedCols[col.id]);
          const columnAccents: Record<string, string> = {
            backlog: '#64748b',
            todo: '#38bdf8',
            doing: '#f59e0b',
            done: '#22d3a5',
          };
          const colAccent = columnAccents[col.id] || '#7c6fff';

          return (
            <div key={col.id} className={`${styles.column} ${isCollapsed ? styles.columnCollapsed : ''}`}>
              <div
                className={styles.columnHeader}
                style={{ borderBottom: `2px solid ${colAccent}` }}
                onClick={() => toggleColumnCollapse(col.id)}
                title="Tap to toggle column"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span className={styles.colChevron}>
                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </span>
                  <span className={styles.columnTitle} style={{ color: colAccent }}>
                    {col.label}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                  {col.id === 'done' && colTasks.length > 0 && (
                    <div className={styles.doneHeaderActions}>
                      <button
                        type="button"
                        className={`${styles.doneHeaderBtn} ${doneViewMode === 'grouped' ? styles.doneHeaderBtnActive : ''}`}
                        onClick={() => setDoneViewMode('grouped')}
                        title="Group completed tasks by Date (Today, This Week, Older)"
                      >
                        <Layers size={11} /> Grouped
                      </button>
                      <button
                        type="button"
                        className={`${styles.doneHeaderBtn} ${doneViewMode === 'compact' ? styles.doneHeaderBtnActive : ''}`}
                        onClick={() => setDoneViewMode('compact')}
                        title="Compact View (Dense rows, minimal scrolling)"
                      >
                        <LayoutList size={11} /> Compact
                      </button>
                      <button
                        type="button"
                        className={`${styles.doneHeaderBtn} ${doneViewMode === 'all' ? styles.doneHeaderBtnActive : ''}`}
                        onClick={() => setDoneViewMode('all')}
                        title="Show Flat stream"
                      >
                        Flat
                      </button>
                      <button
                        type="button"
                        className={`${styles.doneHeaderBtn} ${styles.doneClearBtn}`}
                        onClick={() => {
                          setConfirmDialog({
                            isOpen: true,
                            title: 'Clear Completed Tasks',
                            message: `Clear all ${colTasks.length} completed tasks from this board?`,
                            confirmLabel: 'Clear Completed',
                            onConfirm: () => colTasks.forEach((t) => deleteTask(t.id)),
                          });
                        }}
                        title="Clear completed tasks"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  )}
                  <span className={styles.columnCount}>{colTasks.length}</span>
                </div>
              </div>

              {!isCollapsed && (
                <div className={styles.taskList}>
                  {colTasks.length === 0 ? (
                    <p style={{ fontSize: '11px', color: 'var(--color-text-faint)', textAlign: 'center', padding: 'var(--space-6) 0' }}>
                      No {col.label.toLowerCase()} tasks
                    </p>
                  ) : col.id !== 'done' ? (
                    colTasks.map((task) => renderTaskCard(task, col))
                  ) : (
                    /* ── Done Column Optimization (handles 100+ tasks effortlessly) ── */
                    (() => {
                      const sortedDoneTasks = [...colTasks].sort((a, b) => {
                        const timeA = new Date(a.completedAt || a.updatedAt || a.createdAt).getTime();
                        const timeB = new Date(b.completedAt || b.updatedAt || b.createdAt).getTime();
                        return timeB - timeA;
                      });

                      const todayDoneTasks = sortedDoneTasks.filter((t) =>
                        isDateToday(t.completedAt || t.updatedAt || t.createdAt)
                      );
                      const weekDoneTasks = sortedDoneTasks.filter(
                        (t) =>
                          !isDateToday(t.completedAt || t.updatedAt || t.createdAt) &&
                          isDateThisWeek(t.completedAt || t.updatedAt || t.createdAt)
                      );
                      const olderDoneTasks = sortedDoneTasks.filter(
                        (t) => !isDateThisWeek(t.completedAt || t.updatedAt || t.createdAt)
                      );

                      if (doneViewMode === 'compact') {
                        return (
                          <>
                            {sortedDoneTasks.slice(0, doneDisplayLimit).map((task) => renderCompactDoneRow(task))}
                            {sortedDoneTasks.length > doneDisplayLimit && (
                              <div className={styles.donePaginationRow}>
                                <span>Showing {doneDisplayLimit} of {sortedDoneTasks.length} completed</span>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                  <button
                                    type="button"
                                    className={styles.loadMoreBtn}
                                    onClick={() => setDoneDisplayLimit((prev) => prev + 20)}
                                  >
                                    + Show 20 More
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.loadMoreBtn}
                                    onClick={() => setDoneDisplayLimit(sortedDoneTasks.length)}
                                  >
                                    Show All ({sortedDoneTasks.length})
                                  </button>
                                </div>
                              </div>
                            )}
                            {sortedDoneTasks.length <= doneDisplayLimit && sortedDoneTasks.length > 10 && (
                              <div style={{ textAlign: 'center', marginTop: '6px' }}>
                                <button
                                  type="button"
                                  className={styles.loadMoreBtn}
                                  onClick={() => setDoneDisplayLimit(10)}
                                  style={{ fontSize: '10px' }}
                                >
                                  Collapse to Recent 10
                                </button>
                              </div>
                            )}
                          </>
                        );
                      }

                      if (doneViewMode === 'all') {
                        return (
                          <>
                            {sortedDoneTasks.slice(0, doneDisplayLimit).map((task) => renderTaskCard(task, col))}
                            {sortedDoneTasks.length > doneDisplayLimit && (
                              <div className={styles.donePaginationRow}>
                                <span>Showing {doneDisplayLimit} of {sortedDoneTasks.length} completed</span>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                  <button
                                    type="button"
                                    className={styles.loadMoreBtn}
                                    onClick={() => setDoneDisplayLimit((prev) => prev + 15)}
                                  >
                                    + Show 15 More
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.loadMoreBtn}
                                    onClick={() => setDoneDisplayLimit(sortedDoneTasks.length)}
                                  >
                                    Show All ({sortedDoneTasks.length})
                                  </button>
                                </div>
                              </div>
                            )}
                            {sortedDoneTasks.length <= doneDisplayLimit && sortedDoneTasks.length > 10 && (
                              <div style={{ textAlign: 'center', marginTop: '6px' }}>
                                <button
                                  type="button"
                                  className={styles.loadMoreBtn}
                                  onClick={() => setDoneDisplayLimit(10)}
                                  style={{ fontSize: '10px' }}
                                >
                                  Collapse to Recent 10
                                </button>
                              </div>
                            )}
                          </>
                        );
                      }

                      // Default 'grouped' mode: Today + This Week + Collapsible Older Archive
                      return (
                        <>
                          {todayDoneTasks.length > 0 && (
                            <>
                              <div className={styles.doneGroupHeader}>
                                <span>Completed Today ({todayDoneTasks.length})</span>
                              </div>
                              {todayDoneTasks.map((task) => renderTaskCard(task, col))}
                            </>
                          )}

                          {weekDoneTasks.length > 0 && (
                            <>
                              <div className={`${styles.doneGroupHeader} ${styles.doneGroupHeaderSubtle}`}>
                                <span>Earlier This Week ({weekDoneTasks.length})</span>
                              </div>
                              {weekDoneTasks.map((task) => renderTaskCard(task, col))}
                            </>
                          )}

                          {olderDoneTasks.length > 0 && (
                            <div className={styles.olderDoneSection}>
                              <button
                                type="button"
                                className={styles.olderDoneToggleBtn}
                                onClick={() => setIsOlderDoneExpanded(!isOlderDoneExpanded)}
                                title={
                                  isOlderDoneExpanded
                                    ? 'Click to collapse older completed tasks'
                                    : 'Click to expand older completed tasks'
                                }
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  {isOlderDoneExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                  <span>Earlier Completed ({olderDoneTasks.length})</span>
                                </div>
                                <span className={styles.olderDoneHint}>
                                  {isOlderDoneExpanded ? '▲ Collapse' : '▼ Click to Expand'}
                                </span>
                              </button>

                              {isOlderDoneExpanded && (
                                <div className={styles.olderDoneList}>
                                  {olderDoneTasks.slice(0, doneDisplayLimit).map((task) => renderTaskCard(task, col))}
                                  {olderDoneTasks.length > doneDisplayLimit && (
                                    <div className={styles.donePaginationRow}>
                                      <span>Showing {doneDisplayLimit} of {olderDoneTasks.length} older tasks</span>
                                      <div style={{ display: 'flex', gap: '6px' }}>
                                        <button
                                          type="button"
                                          className={styles.loadMoreBtn}
                                          onClick={() => setDoneDisplayLimit((prev) => prev + 15)}
                                        >
                                          + Show 15 More
                                        </button>
                                        <button
                                          type="button"
                                          className={styles.loadMoreBtn}
                                          onClick={() => setDoneDisplayLimit(olderDoneTasks.length)}
                                        >
                                          Show All ({olderDoneTasks.length})
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                  {olderDoneTasks.length <= doneDisplayLimit && olderDoneTasks.length > 10 && (
                                    <div style={{ textAlign: 'center', marginTop: '6px' }}>
                                      <button
                                        type="button"
                                        className={styles.loadMoreBtn}
                                        onClick={() => setDoneDisplayLimit(10)}
                                        style={{ fontSize: '10px' }}
                                      >
                                        Collapse to Recent 10
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {todayDoneTasks.length === 0 && weekDoneTasks.length === 0 && olderDoneTasks.length === 0 && (
                            <p style={{ fontSize: '11px', color: 'var(--color-text-faint)', textAlign: 'center', padding: 'var(--space-6) 0' }}>
                              No completed tasks matching filters
                            </p>
                          )}
                        </>
                      );
                    })()
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
        </>
      )}

      {/* ── Modal Dialog for Full Edit / Create ── */}
      {modalOpen && (
        <div className={styles.modalOverlay} onClick={() => setModalOpen(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>
                {editingTask ? 'Edit Task' : 'Detailed Task Creation'}
              </h2>
              <button className={styles.closeBtn} onClick={() => setModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleModalSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="modal-title">Task Title</label>
                <input
                  id="modal-title"
                  type="text"
                  className={styles.input}
                  value={modalTitle}
                  onChange={(e) => setModalTitle(e.target.value)}
                  onPaste={(e) => handleCleanPasteEvent(e, setModalTitle)}
                  placeholder="Task title..."
                  required
                  autoFocus
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="modal-desc">Description (Optional)</label>
                <textarea
                  id="modal-desc"
                  className={styles.textarea}
                  value={modalDesc}
                  onChange={(e) => setModalDesc(e.target.value)}
                  onPaste={(e) => handleCleanPasteEvent(e, setModalDesc)}
                  placeholder="Additional context or details..."
                />
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="modal-status">Status</label>
                  <select
                    id="modal-status"
                    className={styles.select}
                    value={modalStatus}
                    onChange={(e) => setModalStatus(e.target.value as TaskStatus)}
                  >
                    <option value="backlog">Backlog</option>
                    <option value="todo">To Do</option>
                    <option value="doing">Doing</option>
                    <option value="done">Done</option>
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="modal-priority">Priority</label>
                  <select
                    id="modal-priority"
                    className={styles.select}
                    value={modalPriority}
                    onChange={(e) => setModalPriority(e.target.value as TaskPriority)}
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="modal-project">Parent Project</label>
                  <select
                    id="modal-project"
                    className={styles.select}
                    value={modalProjectId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setModalProjectId(pid);
                      const proj = projects.find((p) => p.id === pid);
                      if (proj?.goalId && !modalGoalId) {
                        setModalGoalId(proj.goalId);
                      }
                    }}
                  >
                    <option value="">-- No Project --</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="modal-goal">Parent Goal</label>
                  <select
                    id="modal-goal"
                    className={styles.select}
                    value={modalGoalId}
                    onChange={(e) => setModalGoalId(e.target.value)}
                  >
                    <option value="">-- No Goal --</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="modal-due">Due Date</label>
                  <input
                    id="modal-due"
                    type="date"
                    className={styles.input}
                    value={modalDueDate}
                    onChange={(e) => setModalDueDate(e.target.value)}
                  />
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="modal-est">Estimated Duration (Minutes)</label>
                  <input
                    id="modal-est"
                    type="number"
                    min="0"
                    step="5"
                    className={styles.input}
                    value={modalEst}
                    onChange={(e) => setModalEst(e.target.value ? parseInt(e.target.value) : '')}
                    placeholder="e.g. 30"
                  />
                </div>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="modal-act">Actual Duration (Minutes)</label>
                <input
                  id="modal-act"
                  type="number"
                  min="0"
                  step="5"
                  className={styles.input}
                  value={modalAct}
                  onChange={(e) => setModalAct(e.target.value ? parseInt(e.target.value) : '')}
                  placeholder="e.g. 45"
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="modal-tags">Tags (Comma-separated)</label>
                <input
                  id="modal-tags"
                  type="text"
                  className={styles.input}
                  value={modalTags}
                  onChange={(e) => setModalTags(e.target.value)}
                  placeholder="e.g. physics, gameplay, sound"
                />
              </div>

              {/* ── Color Accent Picker ── */}
              <div className={styles.formGroup}>
                <label className={styles.label}>Card Accent Color (Optional)</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                  {[
                    { color: '', label: 'None' },
                    { color: '#7c6fff', label: 'Violet' },
                    { color: '#38bdf8', label: 'Sky' },
                    { color: '#22d3a5', label: 'Teal' },
                    { color: '#f59e0b', label: 'Amber' },
                    { color: '#ef4444', label: 'Red' },
                    { color: '#ec4899', label: 'Pink' },
                    { color: '#a855f7', label: 'Purple' },
                    { color: '#84cc16', label: 'Lime' },
                    { color: '#fb923c', label: 'Orange' },
                  ].map(({ color, label }) => (
                    <button
                      key={color || 'none'}
                      type="button"
                      title={label}
                      onClick={() => setModalColor(color)}
                      style={{
                        width: color ? '28px' : 'auto',
                        height: '28px',
                        borderRadius: color ? '50%' : 'var(--radius-md)',
                        padding: color ? 0 : '0 10px',
                        background: color || 'var(--color-surface-2)',
                        border: modalColor === color
                          ? `3px solid white`
                          : `2px solid transparent`,
                        outline: modalColor === color ? `2px solid ${color || 'var(--color-accent)'}` : 'none',
                        outlineOffset: '2px',
                        cursor: 'pointer',
                        fontSize: color ? 0 : '11px',
                        color: 'var(--color-text-muted)',
                        fontWeight: 600,
                        transition: 'all 0.15s',
                      }}
                    >
                      {!color && 'None'}
                    </button>
                  ))}
                </div>
                {modalColor && (
                  <p style={{ fontSize: '11px', color: 'var(--color-text-faint)', marginTop: '4px' }}>
                    Card will get a <span style={{ color: modalColor, fontWeight: 700 }}>colored accent</span> bar. Done tasks show it muted automatically.
                  </p>
                )}
              </div>

              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnSecondary} onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className={styles.quickAddBtn}>
                  {editingTask ? 'Save Task' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Manual Task Breakdown Modal ── */}
      {breakdownModalOpen && breakdownTargetTask && (
        <div className={styles.modalOverlay} onClick={() => setBreakdownModalOpen(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div>
                <h2 className={styles.modalTitle}>
                  Break Down: &ldquo;{breakdownTargetTask.title}&rdquo;
                </h2>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', margin: 0, marginTop: '4px' }}>
                  Decompose this large or vague task into concrete, bite-sized actionable steps.
                </p>
              </div>
              <button className={styles.closeBtn} onClick={() => setBreakdownModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleBreakdownSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div className={styles.formGroup}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
                  <label className={styles.label}>Actionable Steps (One step per line)</label>
                  <button
                    type="button"
                    className={styles.makeEasierBtn}
                    onClick={() => void handleSuggestStepsInModal()}
                    disabled={modalSuggestingBusy}
                  >
                    <span>{modalSuggestingBusy ? 'Suggesting…' : 'Suggest Steps'}</span>
                  </button>
                </div>
                <textarea
                  className={styles.textarea}
                  style={{ minHeight: '160px', fontFamily: 'var(--font-mono, monospace)', fontSize: 'var(--text-xs)' }}
                  value={breakdownStepsText}
                  onChange={(e) => setBreakdownStepsText(e.target.value)}
                  placeholder={`Create terrain\nAdd trees\nAdd buildings\nAdd lighting\nTest environment`}
                  autoFocus
                  required
                />
              </div>

              <div style={{ background: 'var(--color-surface-2)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', fontSize: '11px', color: 'var(--color-text-muted)' }}>
                <strong>Tip:</strong> Type or paste one step per line. Each line becomes a checklist item on this task.
              </div>

              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnSecondary} onClick={() => setBreakdownModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className={styles.quickAddBtn}>
                  Generate {breakdownStepsText.split('\n').filter((l) => l.trim().length > 0).length || 0} Steps
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Safe In-App Confirmation Modal ── */}
      {confirmDialog && (
        <ConfirmDialog
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          cancelLabel="Cancel"
          isDestructive={true}
          onConfirm={() => {
            confirmDialog.onConfirm();
            setConfirmDialog(null);
          }}
          onCancel={() => setConfirmDialog(null)}
        />
      )}
      {/* ── Professional Bulk Action Bar ── */}
      <BulkActionBar
        selectedCount={selectedTaskIds.size}
        totalCount={filteredTasks.filter((t) => mobileColFilter === 'all' || t.status === mobileColFilter).length}
        itemLabel="tasks"
        onSelectAll={handleSelectAllTasks}
        onDeselectAll={() => {
          handleDeselectAllTasks();
          setIsSelectMode(false);
        }}
        onDelete={handleBatchDeleteTasks}
        onArchive={handleBatchArchiveTasks}
        archiveLabel="Mark Done"
      />
    </div>
  );
}
