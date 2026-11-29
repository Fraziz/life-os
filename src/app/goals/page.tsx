'use client';

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useGoals } from '@/context/GoalContext';
import { useDreams } from '@/context/DreamContext';
import { useProjects } from '@/context/ProjectContext';
import { useLifeAreas } from '@/context/LifeAreaContext';
import { useTasks } from '@/context/TaskContext';
import { useSettings } from '@/context/SettingsContext';
import { useConfirm } from '@/context/ConfirmContext';
import type { Goal, GoalHorizon, GoalPriority, GoalStatus } from '@/types';
import {
  Target,
  Plus,
  Edit2,
  Trash2,
  X,
  RotateCcw,
  Loader2,
  TrendingUp,
  AlertTriangle,
  CheckCircle,
} from 'lucide-react';
import styles from './page.module.css';
import BulkActionBar from '@/components/ui/BulkActionBar';
import SelectCheckbox, { shouldToggleSelectionOnCardClick } from '@/components/ui/SelectCheckbox';
import MasonryGrid from '@/components/ui/MasonryGrid';
import EntityFiles from '@/components/files/EntityFiles';
import PageSkeleton from '@/components/ui/PageSkeleton';
import PairedPageSwitcher from '@/components/layout/PairedPageSwitcher';
import AutoLinkText from '@/components/ui/AutoLinkText';
import { playSuccessChime } from '@/utils/soundAndDopamine';
import { coachGoalWithAI } from '@/utils/aiEngine';
import type { GoalCoachResult } from '@/utils/aiEngine';

const GOALS_VISION_TABS = [
  { label: 'Goals', href: '/goals' },
  { label: 'Dreams & Vision', href: '/dreams' },
];

const HORIZON_LABELS: Record<GoalHorizon, string> = {
  'long-term': 'Long-term',
  'yearly': 'Yearly',
  '90-day': '90-Day',
  'monthly': 'Monthly',
  'custom': 'Custom',
};

const PRIORITY_LABELS: Record<GoalPriority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

function formatTargetDate(dateStr?: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-').map(Number);
  if (parts.length === 3 && !parts.some(Number.isNaN)) {
    const [year, month, day] = parts;
    const localDate = new Date(year, month - 1, day);
    return localDate.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return dateStr;
}

export default function GoalsPage() {
  const { goals, addGoal, updateGoal, updateGoalProgress, deleteGoal, resetToDefaultGoals, isLoaded } = useGoals();
  const { dreams } = useDreams();
  const { projects, addProject } = useProjects();
  const { activeAreas } = useLifeAreas();
  const { tasks, addTask } = useTasks();
  const { settings } = useSettings();
  const { confirm: confirmDialog } = useConfirm();

  // 1-Click Bridges
  const [quickBridge, setQuickBridge] = useState<{
    type: 'project' | 'task';
    goal: Goal;
  } | null>(null);
  const [bridgeTitle, setBridgeTitle] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Multi-selection for bulk delete/archive
  const [selectedGoalIds, setSelectedGoalIds] = useState<Set<string>>(new Set());
  const [isSelectMode, setIsSelectMode] = useState(false);

  const toggleSelectGoal = (id: string) => {
    setSelectedGoalIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllGoals = () => {
    setSelectedGoalIds(new Set(filteredGoals.map((g) => g.id)));
    setIsSelectMode(true);
  };

  const handleDeselectAllGoals = () => {
    setSelectedGoalIds(new Set());
  };

  const handleBatchDeleteGoals = () => {
    const count = selectedGoalIds.size;
    selectedGoalIds.forEach((id) => deleteGoal(id));
    setSelectedGoalIds(new Set());
    setIsSelectMode(false);
    showToast(`Deleted ${count} goals`);
  };

  const handleBatchArchiveGoals = () => {
    const count = selectedGoalIds.size;
    selectedGoalIds.forEach((id) => updateGoal(id, { status: 'archived' }));
    setSelectedGoalIds(new Set());
    setIsSelectMode(false);
    showToast(`Archived ${count} goals`);
  };

  const openBridge = (type: 'project' | 'task', goal: Goal) => {
    setQuickBridge({ type, goal });
    if (type === 'project') {
      setBridgeTitle(`Project: ${goal.title}`);
    } else {
      setBridgeTitle(`15m step: ${goal.title}`);
    }
  };

  const handleBridgeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickBridge || !bridgeTitle.trim()) return;

    if (quickBridge.type === 'project') {
      addProject({
        title: bridgeTitle.trim(),
        description: `Project executing goal: ${quickBridge.goal.title}`,
        status: 'active',
        priority: 'high',
        progress: 0,
        goalId: quickBridge.goal.id,
      });
      playSuccessChime();
      showToast(`Project created & linked to "${quickBridge.goal.title}"`);
    } else {
      addTask({
        title: bridgeTitle.trim(),
        description: `15-minute action step for goal: ${quickBridge.goal.title}`,
        status: 'todo',
        priority: 'high',
        estimatedDuration: 25,
        goalId: quickBridge.goal.id,
        tags: ['goal-action'],
        subtasks: [],
      });
      playSuccessChime();
      showToast('Task added to your Tasks To Do');
    }
    setQuickBridge(null);
  };

  // AI Coach state: { [goalId]: { loading, result, open } }
  const [coachState, setCoachState] = useState<Record<string, { loading: boolean; result: GoalCoachResult | null; open: boolean }>>({});

  const handleCoachGoal = async (goal: Goal) => {
    const id = goal.id;
    setCoachState((prev) => ({ ...prev, [id]: { loading: true, result: null, open: true } }));
    const relatedTasks = tasks.filter((t) => t.goalId === id);
    const result = await coachGoalWithAI(goal, relatedTasks, settings.aiSettings);
    setCoachState((prev) => ({ ...prev, [id]: { loading: false, result, open: true } }));
  };

  const toggleCoach = (goalId: string) => {
    setCoachState((prev) => {
      const cur = prev[goalId];
      if (!cur) return prev;
      return { ...prev, [goalId]: { ...cur, open: !cur.open } };
    });
  };

  const searchParams = useSearchParams();
  const highlightId = searchParams.get('highlight');

  useEffect(() => {
    if (highlightId) {
      const el = document.getElementById(`goal-card-${highlightId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [highlightId, isLoaded]);

  const [horizonFilter, setHorizonFilter] = useState<'all' | GoalHorizon>('all');
  const [dreamFilter, setDreamFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed'>('active');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [why, setWhy] = useState('');
  const [parentDreamId, setParentDreamId] = useState('');
  const [lifeAreaId, setLifeAreaId] = useState('');
  const [horizon, setHorizon] = useState<GoalHorizon>('90-day');
  const [targetDate, setTargetDate] = useState('');
  const [priority, setPriority] = useState<GoalPriority>('medium');
  const [status, setStatus] = useState<GoalStatus>('in-progress');
  const [progress, setProgress] = useState<number>(0);

  const openCreateModal = () => {
    setEditingGoal(null);
    setTitle('');
    setDescription('');
    setWhy('');
    setParentDreamId(dreams[0]?.id || '');
    setLifeAreaId(activeAreas[0]?.id || '');
    setHorizon('90-day');
    setTargetDate(new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0]);
    setPriority('high');
    setStatus('in-progress');
    setProgress(0);
    setModalOpen(true);
  };

  const openEditModal = (g: Goal) => {
    setEditingGoal(g);
    setTitle(g.title);
    setDescription(g.description || '');
    setWhy(g.why);
    setParentDreamId(g.parentDreamId || '');
    setLifeAreaId(g.lifeAreaId || '');
    setHorizon(g.horizon);
    setTargetDate(g.targetDate || '');
    setPriority(g.priority);
    setStatus(g.status);
    setProgress(g.progress);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !why.trim()) return;

    if (editingGoal) {
      updateGoal(editingGoal.id, {
        title: title.trim(),
        description: description.trim() || undefined,
        why: why.trim(),
        parentDreamId: parentDreamId || undefined,
        lifeAreaId: lifeAreaId || undefined,
        horizon,
        targetDate: targetDate || undefined,
        priority,
        status,
        progress,
      });
    } else {
      addGoal({
        title: title.trim(),
        description: description.trim() || undefined,
        why: why.trim(),
        parentDreamId: parentDreamId || undefined,
        lifeAreaId: lifeAreaId || undefined,
        horizon,
        targetDate: targetDate || undefined,
        priority,
        status,
        progress,
      });
    }
    setModalOpen(false);
  };

  if (!isLoaded) {
    return <PageSkeleton variant="cards" cardsCount={4} showMetrics={false} showControls={true} />;
  }

  const filteredGoals = goals.filter((g) => {
    if (statusFilter === 'active' && (g.status === 'completed' || g.status === 'archived')) return false;
    if (statusFilter === 'completed' && g.status !== 'completed') return false;
    if (horizonFilter !== 'all' && g.horizon !== horizonFilter) return false;
    if (dreamFilter !== 'all' && g.parentDreamId !== dreamFilter) return false;
    return true;
  });

  const activeCount = goals.filter((g) => g.status !== 'completed' && g.status !== 'archived').length;
  const completedCount = goals.filter((g) => g.status === 'completed').length;

  return (
    <div className={styles.page}>
      <PairedPageSwitcher
        ariaLabel="Goals and Vision views"
        tabs={GOALS_VISION_TABS}
      />

      {/* ── Unified Minimalist Toolbar ── */}
      <div className={styles.controlsBar}>
        <div className={styles.filtersGroup}>
          <div className={styles.tabs} role="tablist" aria-label="Goal status filter">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'active'}
              className={`${styles.tab} ${statusFilter === 'active' ? styles.activeTab : ''}`}
              onClick={() => setStatusFilter('active')}
            >
              Active ({activeCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'completed'}
              className={`${styles.tab} ${statusFilter === 'completed' ? styles.activeTab : ''}`}
              onClick={() => setStatusFilter('completed')}
            >
              Completed ({completedCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              className={`${styles.tab} ${statusFilter === 'all' ? styles.activeTab : ''}`}
              onClick={() => setStatusFilter('all')}
            >
              All
            </button>
          </div>

          <select
            className={styles.selectFilter}
            value={horizonFilter}
            onChange={(e) => setHorizonFilter(e.target.value as 'all' | GoalHorizon)}
            aria-label="Filter by time horizon"
          >
            <option value="all">All Horizons</option>
            <option value="90-day">90-Day</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
            <option value="long-term">Long-term</option>
            <option value="custom">Custom</option>
          </select>

          <select
            className={styles.selectFilter}
            value={dreamFilter}
            onChange={(e) => setDreamFilter(e.target.value)}
            aria-label="Filter by parent dream"
          >
            <option value="all">All Dreams</option>
            {dreams.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>

          {!isSelectMode && selectedGoalIds.size === 0 ? (
            <button
              type="button"
              className={styles.filterBtn}
              onClick={() => setIsSelectMode(true)}
              title="Select goals for bulk actions"
            >
              Select
            </button>
          ) : (
            <div className={styles.selectionControls}>
              <button
                type="button"
                className={`${styles.filterBtn} ${selectedGoalIds.size > 0 ? styles.filterBtnActive : ''}`}
                onClick={() => {
                  if (selectedGoalIds.size === filteredGoals.length) handleDeselectAllGoals();
                  else handleSelectAllGoals();
                }}
              >
                {selectedGoalIds.size > 0 ? `${selectedGoalIds.size} Selected` : 'Select All'}
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                onClick={() => {
                  setIsSelectMode(false);
                  handleDeselectAllGoals();
                }}
              >
                Done
              </button>
            </div>
          )}
        </div>

        <button type="button" className={styles.btnCreate} onClick={openCreateModal}>
          <Plus size={15} />
          <span>New Goal</span>
        </button>
      </div>

      {/* ── Goals Grid ── */}
      {filteredGoals.length === 0 ? (
        <div className={styles.emptyState}>
          <Target size={32} className={styles.emptyIcon} />
          <p className={styles.emptyText}>
            No goals match this view. Create a goal to define your next milestone.
          </p>
          {goals.length === 0 && (
            <button
              type="button"
              className={styles.restoreBtn}
              onClick={() => {
                resetToDefaultGoals();
                showToast('Restored starter goals');
                playSuccessChime();
              }}
            >
              <RotateCcw size={13} />
              <span>Restore Starter Goals</span>
            </button>
          )}
        </div>
      ) : (
        <MasonryGrid
          items={filteredGoals}
          getKey={(g) => g.id}
          minColumnWidth={320}
          maxColumns={4}
          gap={16}
          fallbackClassName={styles.goalsGrid}
          estimateWeight={(g) =>
            150 +
            Math.ceil((g.title?.length || 0) / 32) * 18 +
            Math.ceil((g.description?.length || 0) / 38) * 16 +
            (coachState[g.id]?.open ? 170 : 0)
          }
          renderItem={(goal) => {
            const parentDream = dreams.find((d) => d.id === goal.parentDreamId);
            const area = activeAreas.find((a) => a.id === goal.lifeAreaId);
            const isHighlighted = highlightId === goal.id;
            const linkedProjects = projects.filter((p) => p.goalId === goal.id);
            const directTasks = tasks.filter((t) => t.goalId === goal.id && !t.projectId);
            const isAutomated = linkedProjects.length > 0 || directTasks.length > 0;
            const completedProjects = linkedProjects.filter((p) => p.status === 'completed' || p.progress === 100);
            const doneTasks = directTasks.filter((t) => t.status === 'done');

            const progressSummaryParts: string[] = [];
            if (linkedProjects.length > 0) {
              progressSummaryParts.push(
                `${completedProjects.length}/${linkedProjects.length} ${linkedProjects.length === 1 ? 'project' : 'projects'}`
              );
            }
            if (directTasks.length > 0) {
              progressSummaryParts.push(
                `${doneTasks.length}/${directTasks.length} ${directTasks.length === 1 ? 'task' : 'tasks'}`
              );
            }
            const progressLabelText = isAutomated ? progressSummaryParts.join(' · ') : 'Progress';

            const isSelected = selectedGoalIds.has(goal.id);
            const isSelectionActive = isSelectMode || selectedGoalIds.size > 0;
            const showDistinctWhy =
              Boolean(goal.why?.trim()) &&
              goal.why.trim().toLowerCase() !== (goal.description || '').trim().toLowerCase();

            return (
              <article
                key={goal.id}
                id={`goal-card-${goal.id}`}
                className={`${styles.goalCard} ${isSelected ? styles.goalCardSelected : ''} ${
                  isHighlighted ? styles.goalCardHighlighted : ''
                }`}
                onClick={(e) => {
                  if (shouldToggleSelectionOnCardClick(e, isSelectionActive)) {
                    toggleSelectGoal(goal.id);
                  }
                }}
                style={{ cursor: isSelectionActive ? 'pointer' : undefined }}
              >
                <div className={styles.cardTopRow}>
                  <div className={styles.tagsRow}>
                    <SelectCheckbox
                      checked={isSelected}
                      onToggle={() => toggleSelectGoal(goal.id)}
                      selectionMode={isSelectionActive}
                      ariaLabel={`Select goal ${goal.title}`}
                    />
                    <span className={styles.horizonBadge}>
                      {HORIZON_LABELS[goal.horizon] || goal.horizon}
                    </span>
                    <span className={styles.priorityBadge}>
                      <span className={`${styles.priorityDot} ${styles[`dot_${goal.priority}`]}`} />
                      <span>{PRIORITY_LABELS[goal.priority] || goal.priority}</span>
                    </span>
                  </div>

                  <div className={styles.cardActions}>
                    <EntityFiles
                      variant="icon"
                      entityType="goal"
                      entityId={goal.id}
                      title={goal.title}
                      className={styles.fileActionBtn}
                    />
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => openEditModal(goal)}
                      title="Edit Goal"
                      aria-label={`Edit ${goal.title}`}
                    >
                      <Edit2 size={13} />
                    </button>

                    <button
                      type="button"
                      className={`${styles.actionBtn} ${styles.deleteBtn}`}
                      onClick={async () => {
                        if (
                          await confirmDialog({
                            title: 'Delete Goal',
                            message: `Are you sure you want to delete "${goal.title}"? This cannot be undone.`,
                            confirmLabel: 'Delete',
                          })
                        ) {
                          deleteGoal(goal.id);
                        }
                      }}
                      title="Delete Goal"
                      aria-label={`Delete ${goal.title}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div className={styles.goalMain}>
                  {parentDream && (
                    <div className={styles.dreamEyebrow} title={`Parent Dream: ${parentDream.title}`}>
                      <span className={styles.dreamEyebrowText}>{parentDream.title}</span>
                    </div>
                  )}
                  <h3 className={styles.goalTitle}>
                    <AutoLinkText text={goal.title} />
                  </h3>
                  {goal.description && (
                    <p className={styles.goalDesc}>
                      <AutoLinkText text={goal.description} />
                    </p>
                  )}
                  {showDistinctWhy && (
                    <p className={styles.goalWhy} title={`Why: ${goal.why}`}>
                      <AutoLinkText text={goal.why} />
                    </p>
                  )}
                </div>

                {/* ── Minimalist Progress Section ── */}
                <div className={styles.progressSection}>
                  <div className={styles.progressHeader}>
                    <span className={styles.progressLabel}>{progressLabelText}</span>
                    <span className={styles.progressValue}>{goal.progress}%</span>
                  </div>
                  {isAutomated ? (
                    <div
                      className={styles.progressBarTrack}
                      title="Automatically synced from connected projects and tasks"
                    >
                      <div
                        className={styles.progressBarFill}
                        style={{ width: `${goal.progress}%` }}
                      />
                    </div>
                  ) : (
                    <div className={styles.sliderWrap}>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="5"
                        className={styles.progressSlider}
                        style={{
                          background: `linear-gradient(to right, var(--color-accent) 0%, var(--color-accent) ${goal.progress}%, var(--color-surface-2) ${goal.progress}%, var(--color-surface-2) 100%)`,
                        }}
                        value={goal.progress}
                        onChange={(e) => updateGoalProgress(goal.id, parseInt(e.target.value, 10))}
                        title="Slide to update progress"
                        aria-label={`Progress for ${goal.title}`}
                      />
                    </div>
                  )}
                </div>

                {/* ── AI Coach Panel (if active) ── */}
                {coachState[goal.id]?.loading && (
                  <div className={styles.coachLoading}>
                    <Loader2 size={13} className={styles.spinner} />
                    <span>Analyzing goal...</span>
                  </div>
                )}

                {coachState[goal.id]?.result && coachState[goal.id]?.open && (() => {
                  const r = coachState[goal.id].result!;
                  const statusColor =
                    r.status === 'ahead'
                      ? 'var(--color-success)'
                      : r.status === 'behind' || r.status === 'stalled'
                      ? '#ef4444'
                      : 'var(--color-text)';
                  const StatusIcon =
                    r.status === 'ahead'
                      ? TrendingUp
                      : r.status === 'stalled' || r.status === 'behind'
                      ? AlertTriangle
                      : CheckCircle;
                  return (
                    <div className={styles.coachPanel}>
                      <div className={styles.coachPanelHeader}>
                        <div className={styles.coachStatus} style={{ color: statusColor }}>
                          <StatusIcon size={13} />
                          <strong style={{ textTransform: 'capitalize' }}>{r.status.replace('-', ' ')}</strong>
                        </div>
                        <span className={styles.coachAssessment}>{r.assessment}</span>
                      </div>
                      <div className={styles.coachSteps}>
                        <div className={styles.coachStepsTitle}>Next Steps</div>
                        {r.nextSteps.map((step, i) => (
                          <div key={i} className={styles.coachStepItem}>• {step}</div>
                        ))}
                      </div>
                      {r.motivation && (
                        <div className={styles.coachMotivation}>{r.motivation}</div>
                      )}
                    </div>
                  );
                })()}

                {/* ── Minimalist Card Footer ── */}
                <div className={styles.cardFooter}>
                  <div className={styles.footerLeft}>
                    {area ? (
                      <span className={styles.areaMeta}>
                        <span className={styles.areaDot} style={{ backgroundColor: area.color }} />
                        <span className={styles.areaName}>{area.name}</span>
                      </span>
                    ) : (
                      <span className={styles.areaGeneral}>General</span>
                    )}

                    {goal.targetDate && (
                      <>
                        <span className={styles.metaDot} aria-hidden="true">·</span>
                        <span className={styles.targetDate} title={`Target date: ${goal.targetDate}`}>
                          {formatTargetDate(goal.targetDate)}
                        </span>
                      </>
                    )}
                  </div>

                  <div
                    className={`${styles.footerRight} ${
                      coachState[goal.id]?.open ? styles.footerRightActive : ''
                    }`}
                  >
                    <button
                      type="button"
                      className={styles.bridgeBtn}
                      onClick={() => openBridge('project', goal)}
                      title="Create a Project for this Goal"
                    >
                      + Project
                    </button>
                    <button
                      type="button"
                      className={styles.bridgeBtn}
                      onClick={() => openBridge('task', goal)}
                      title="Create a 15-minute action step for this Goal"
                    >
                      + Task
                    </button>

                    {coachState[goal.id]?.result ? (
                      <button
                        type="button"
                        className={styles.bridgeBtn}
                        onClick={() => toggleCoach(goal.id)}
                        title={coachState[goal.id]?.open ? 'Hide Coach' : 'Show Coach'}
                      >
                        {coachState[goal.id]?.open ? 'Hide Coach' : 'Coach'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.bridgeBtn}
                        onClick={() => handleCoachGoal(goal)}
                        disabled={coachState[goal.id]?.loading}
                        id={`coach-goal-btn-${goal.id}`}
                        title="Analyze goal with AI Coach"
                      >
                        Coach
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          }}
        />
      )}

      {/* ── Modal Dialog for Create / Edit ── */}
      {modalOpen && (
        <div className={styles.modalOverlay} onClick={() => setModalOpen(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>
                {editingGoal ? 'Edit Goal' : 'New Goal'}
              </h2>
              <button type="button" className={styles.closeBtn} onClick={() => setModalOpen(false)} aria-label="Close">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className={styles.modalForm}>
              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="goal-title">Goal Title</label>
                <input
                  id="goal-title"
                  type="text"
                  className={styles.input}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Develop 2D Movement Prototype, Save $10,000"
                  required
                  autoFocus
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="goal-why">Why (Contribution to Dream)</label>
                <textarea
                  id="goal-why"
                  className={styles.textarea}
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                  placeholder="Why does this goal matter? How does it move your Dream forward?"
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="goal-desc">Description (Optional)</label>
                <textarea
                  id="goal-desc"
                  className={styles.textarea}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Detailed breakdown or context..."
                />
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="goal-dream">Parent Dream</label>
                  <select
                    id="goal-dream"
                    className={styles.select}
                    value={parentDreamId}
                    onChange={(e) => setParentDreamId(e.target.value)}
                  >
                    <option value="">Standalone Goal (No Dream)</option>
                    {dreams.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="goal-area">Life Area</label>
                  <select
                    id="goal-area"
                    className={styles.select}
                    value={lifeAreaId}
                    onChange={(e) => setLifeAreaId(e.target.value)}
                  >
                    <option value="">Select Life Area</option>
                    {activeAreas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="goal-horizon">Time Horizon</label>
                  <select
                    id="goal-horizon"
                    className={styles.select}
                    value={horizon}
                    onChange={(e) => setHorizon(e.target.value as GoalHorizon)}
                  >
                    <option value="90-day">90-Day (Quarterly Focus)</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                    <option value="long-term">Long-term</option>
                    <option value="custom">Custom Horizon</option>
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="goal-priority">Priority</label>
                  <select
                    id="goal-priority"
                    className={styles.select}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as GoalPriority)}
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
                  <label className={styles.label} htmlFor="goal-target-date">Target Date</label>
                  <input
                    id="goal-target-date"
                    type="date"
                    className={styles.input}
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                  />
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="goal-status">Status</label>
                  <select
                    id="goal-status"
                    className={styles.select}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as GoalStatus)}
                  >
                    <option value="not-started">Not Started</option>
                    <option value="in-progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="paused">Paused</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label}>Initial Progress ({progress}%)</label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  className={styles.progressSlider}
                  style={{
                    background: `linear-gradient(to right, var(--color-accent) 0%, var(--color-accent) ${progress}%, var(--color-surface-2) ${progress}%, var(--color-surface-2) 100%)`,
                  }}
                  value={progress}
                  onChange={(e) => setProgress(parseInt(e.target.value, 10))}
                />
              </div>

              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnSecondary} onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className={styles.btnCreate}>
                  {editingGoal ? 'Save Changes' : 'Create Goal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Quick Bridge Modal ── */}
      {quickBridge && (
        <div className={styles.modalOverlay} onClick={() => setQuickBridge(null)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px' }}>
            <div className={styles.modalHeader}>
              <span className={styles.bridgeModalTag}>
                {quickBridge.type === 'project' ? 'Goal → Project' : 'Goal → Task'}
              </span>
              <button type="button" className={styles.closeBtn} onClick={() => setQuickBridge(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div className={styles.bridgeSubtext}>
              Linked to goal: <strong>{quickBridge.goal.title}</strong>
            </div>

            <form onSubmit={handleBridgeSubmit} className={styles.modalForm}>
              <div className={styles.formGroup}>
                <label className={styles.label}>
                  {quickBridge.type === 'project' ? 'Project Name' : 'Action Step'}
                </label>
                <input
                  type="text"
                  className={styles.input}
                  value={bridgeTitle}
                  onChange={(e) => setBridgeTitle(e.target.value)}
                  placeholder={
                    quickBridge.type === 'project'
                      ? 'e.g. Core prototype sprint'
                      : 'e.g. Draft initial outline (15m)'
                  }
                  required
                  autoFocus
                />
              </div>

              <div className={styles.bridgeHint}>
                {quickBridge.type === 'project'
                  ? 'Creates an active project connected to this goal.'
                  : 'Creates a focused 25-minute task connected to this goal.'}
              </div>

              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnSecondary} onClick={() => setQuickBridge(null)}>
                  Cancel
                </button>
                <button type="submit" className={styles.btnCreate}>
                  {quickBridge.type === 'project' ? 'Create Project' : 'Add Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Toast Notification ── */}
      {toastMessage && (
        <div className="chatgptToast" role="status" aria-live="polite">
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ── Bulk Action Bar ── */}
      <BulkActionBar
        selectedCount={selectedGoalIds.size}
        totalCount={filteredGoals.length}
        itemLabel="goals"
        onSelectAll={handleSelectAllGoals}
        onDeselectAll={() => {
          handleDeselectAllGoals();
          setIsSelectMode(false);
        }}
        onDelete={handleBatchDeleteGoals}
        onArchive={handleBatchArchiveGoals}
        archiveLabel="Archive"
      />
    </div>
  );
}
