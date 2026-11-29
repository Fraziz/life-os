'use client';

import React, { useState } from 'react';
import { useDreams } from '@/context/DreamContext';
import { useGoals } from '@/context/GoalContext';
import { useTasks } from '@/context/TaskContext';
import { useLifeAreas } from '@/context/LifeAreaContext';
import { useConfirm } from '@/context/ConfirmContext';
import type { Dream, DreamStatus } from '@/types';
import {
  Plus,
  Edit2,
  Trash2,
  X,
  RotateCcw,
  CloudSun,
} from 'lucide-react';
import styles from './page.module.css';
import BulkActionBar from '@/components/ui/BulkActionBar';
import SelectCheckbox, { shouldToggleSelectionOnCardClick } from '@/components/ui/SelectCheckbox';
import MasonryGrid from '@/components/ui/MasonryGrid';
import EntityFiles from '@/components/files/EntityFiles';
import PageSkeleton from '@/components/ui/PageSkeleton';
import PairedPageSwitcher from '@/components/layout/PairedPageSwitcher';
import { playSuccessChime } from '@/utils/soundAndDopamine';
import AutoLinkText from '@/components/ui/AutoLinkText';

const GOALS_VISION_TABS = [
  { label: 'Goals', href: '/goals' },
  { label: 'Dreams & Vision', href: '/dreams' },
];

const STATUS_LABELS: Record<DreamStatus, string> = {
  dream: 'Dream',
  planning: 'Planning',
  active: 'Active',
  paused: 'Paused',
  achieved: 'Achieved',
  archived: 'Archived',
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

export default function DreamsPage() {
  const { dreams, addDream, updateDream, deleteDream, resetToDefaultDreams, isLoaded } = useDreams();
  const { goals, addGoal } = useGoals();
  const { addTask } = useTasks();
  const { activeAreas } = useLifeAreas();
  const { confirm: confirmDialog } = useConfirm();

  const [activeFilter, setActiveFilter] = useState<'all' | DreamStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDream, setEditingDream] = useState<Dream | null>(null);

  // 1-Click Bridges
  const [quickBridge, setQuickBridge] = useState<{
    type: 'goal' | 'task';
    dream: Dream;
  } | null>(null);
  const [bridgeTitle, setBridgeTitle] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Multi-selection for bulk delete/archive
  const [selectedDreamIds, setSelectedDreamIds] = useState<Set<string>>(new Set());
  const [isSelectMode, setIsSelectMode] = useState(false);

  const toggleSelectDream = (id: string) => {
    setSelectedDreamIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllDreams = () => {
    setSelectedDreamIds(new Set(filteredDreams.map((d) => d.id)));
    setIsSelectMode(true);
  };

  const handleDeselectAllDreams = () => {
    setSelectedDreamIds(new Set());
  };

  const handleBatchDeleteDreams = () => {
    const count = selectedDreamIds.size;
    selectedDreamIds.forEach((id) => deleteDream(id));
    setSelectedDreamIds(new Set());
    setIsSelectMode(false);
    showToast(`Deleted ${count} dreams`);
  };

  const handleBatchArchiveDreams = () => {
    const count = selectedDreamIds.size;
    selectedDreamIds.forEach((id) => updateDream(id, { status: 'archived' }));
    setSelectedDreamIds(new Set());
    setIsSelectMode(false);
    showToast(`Archived ${count} dreams`);
  };

  const openBridge = (type: 'goal' | 'task', dream: Dream) => {
    setQuickBridge({ type, dream });
    if (type === 'goal') {
      setBridgeTitle(`90-Day Milestone: ${dream.title}`);
    } else {
      setBridgeTitle(`15m step: Research ${dream.title}`);
    }
  };

  const handleBridgeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickBridge || !bridgeTitle.trim()) return;

    if (quickBridge.type === 'goal') {
      addGoal({
        title: bridgeTitle.trim(),
        why: quickBridge.dream.whyItMatters || 'Aligned with parent dream',
        parentDreamId: quickBridge.dream.id,
        lifeAreaId: quickBridge.dream.lifeAreaId,
        horizon: '90-day',
        priority: 'high',
        status: 'in-progress',
        progress: 0,
      });
      playSuccessChime();
      showToast(`Goal created & linked to "${quickBridge.dream.title}"`);
    } else {
      addTask({
        title: bridgeTitle.trim(),
        description: `15-minute starter step for dream: ${quickBridge.dream.title}`,
        status: 'todo',
        priority: 'medium',
        estimatedDuration: 25,
        tags: ['dream-action'],
        subtasks: [],
      });
      playSuccessChime();
      showToast('Task added to your Tasks To Do');
    }
    setQuickBridge(null);
  };

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [whyItMatters, setWhyItMatters] = useState('');
  const [lifeAreaId, setLifeAreaId] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [status, setStatus] = useState<DreamStatus>('dream');
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  const openCreateModal = () => {
    setEditingDream(null);
    setTitle('');
    setDescription('');
    setWhyItMatters('');
    setLifeAreaId(activeAreas[0]?.id || '');
    setTargetDate('');
    setStatus('dream');
    setNotes('');
    setImageUrl('');
    setModalOpen(true);
  };

  const openEditModal = (d: Dream) => {
    setEditingDream(d);
    setTitle(d.title);
    setDescription(d.description || '');
    setWhyItMatters(d.whyItMatters);
    setLifeAreaId(d.lifeAreaId || '');
    setTargetDate(d.targetDate || '');
    setStatus(d.status);
    setNotes(d.notes || '');
    setImageUrl(d.imageUrl || '');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !whyItMatters.trim()) return;

    if (editingDream) {
      updateDream(editingDream.id, {
        title: title.trim(),
        description: description.trim() || undefined,
        whyItMatters: whyItMatters.trim(),
        lifeAreaId: lifeAreaId || undefined,
        targetDate: targetDate || undefined,
        status,
        notes: notes.trim() || undefined,
        imageUrl: imageUrl.trim() || undefined,
      });
    } else {
      addDream({
        title: title.trim(),
        description: description.trim() || undefined,
        whyItMatters: whyItMatters.trim(),
        lifeAreaId: lifeAreaId || undefined,
        targetDate: targetDate || undefined,
        status,
        notes: notes.trim() || undefined,
        imageUrl: imageUrl.trim() || undefined,
      });
    }
    setModalOpen(false);
  };

  if (!isLoaded) {
    return <PageSkeleton variant="cards" cardsCount={6} showMetrics={false} showControls={true} />;
  }

  const filteredDreams = dreams.filter((d) => {
    if (activeFilter === 'all') {
      if (d.status === 'archived') return false;
    } else if (d.status !== activeFilter) {
      return false;
    }
    return true;
  });

  const allUnarchivedCount = dreams.filter((d) => d.status !== 'archived').length;
  const achievedCount = dreams.filter((d) => d.status === 'achieved').length;
  const archivedCount = dreams.filter((d) => d.status === 'archived').length;

  return (
    <div className={styles.page}>
      <PairedPageSwitcher
        ariaLabel="Goals and Vision views"
        tabs={GOALS_VISION_TABS}
      />

      {/* ── Unified Minimalist Toolbar ── */}
      <div className={styles.controlsBar}>
        <div className={styles.filtersGroup}>
          <div className={styles.tabs} role="tablist" aria-label="Dream status filter">
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'all'}
              className={`${styles.tab} ${activeFilter === 'all' ? styles.activeTab : ''}`}
              onClick={() => setActiveFilter('all')}
            >
              All ({allUnarchivedCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'dream'}
              className={`${styles.tab} ${activeFilter === 'dream' ? styles.activeTab : ''}`}
              onClick={() => setActiveFilter('dream')}
            >
              Dreams
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'planning'}
              className={`${styles.tab} ${activeFilter === 'planning' ? styles.activeTab : ''}`}
              onClick={() => setActiveFilter('planning')}
            >
              Planning
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'active'}
              className={`${styles.tab} ${activeFilter === 'active' ? styles.activeTab : ''}`}
              onClick={() => setActiveFilter('active')}
            >
              Active
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'achieved'}
              className={`${styles.tab} ${activeFilter === 'achieved' ? styles.activeTab : ''}`}
              onClick={() => setActiveFilter('achieved')}
            >
              Achieved ({achievedCount})
            </button>
            {archivedCount > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'archived'}
                className={`${styles.tab} ${activeFilter === 'archived' ? styles.activeTab : ''}`}
                onClick={() => setActiveFilter('archived')}
              >
                Archived ({archivedCount})
              </button>
            )}
          </div>

          {!isSelectMode && selectedDreamIds.size === 0 ? (
            <button
              type="button"
              className={styles.filterBtn}
              onClick={() => setIsSelectMode(true)}
              title="Select dreams for bulk actions"
            >
              Select
            </button>
          ) : (
            <div className={styles.selectionControls}>
              <button
                type="button"
                className={`${styles.filterBtn} ${selectedDreamIds.size > 0 ? styles.filterBtnActive : ''}`}
                onClick={() => {
                  if (selectedDreamIds.size === filteredDreams.length) handleDeselectAllDreams();
                  else handleSelectAllDreams();
                }}
              >
                {selectedDreamIds.size > 0 ? `${selectedDreamIds.size} Selected` : 'Select All'}
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                onClick={() => {
                  setIsSelectMode(false);
                  handleDeselectAllDreams();
                }}
              >
                Done
              </button>
            </div>
          )}
        </div>

        <button type="button" className={styles.btnCreate} onClick={openCreateModal}>
          <Plus size={15} />
          <span>New Dream</span>
        </button>
      </div>

      {/* ── Dreams Grid ── */}
      {filteredDreams.length === 0 ? (
        <div className={styles.emptyState}>
          <CloudSun size={32} className={styles.emptyIcon} />
          <p className={styles.emptyText}>
            No dreams match this view. Create a dream to capture your long-term vision.
          </p>
          {dreams.length === 0 && (
            <button
              type="button"
              className={styles.restoreBtn}
              onClick={() => {
                resetToDefaultDreams();
                playSuccessChime();
              }}
            >
              <RotateCcw size={13} />
              <span>Restore Starter Dreams</span>
            </button>
          )}
        </div>
      ) : (
        <MasonryGrid
          items={filteredDreams}
          getKey={(d) => d.id}
          minColumnWidth={320}
          maxColumns={4}
          gap={16}
          fallbackClassName={styles.dreamsGrid}
          estimateWeight={(d) =>
            150 +
            (d.imageUrl ? 110 : 0) +
            Math.ceil((d.title?.length || 0) / 32) * 18 +
            Math.ceil((d.description?.length || 0) / 38) * 16 +
            Math.ceil((d.whyItMatters?.length || 0) / 40) * 14
          }
          renderItem={(d) => {
            const area = activeAreas.find((a) => a.id === d.lifeAreaId);
            const statusLabel = STATUS_LABELS[d.status] || STATUS_LABELS.dream;

            const isSelected = selectedDreamIds.has(d.id);
            const isSelectionActive = isSelectMode || selectedDreamIds.size > 0;
            const showDistinctWhy =
              Boolean(d.whyItMatters?.trim()) &&
              d.whyItMatters.trim().toLowerCase() !== (d.description || '').trim().toLowerCase();

            const linkedGoals = goals.filter((g) => g.parentDreamId === d.id);
            const completedGoals = linkedGoals.filter((g) => g.status === 'completed' || g.progress === 100);
            const isAutomated = linkedGoals.length > 0;
            const computedMomentum = isAutomated
              ? Math.round(linkedGoals.reduce((sum, g) => sum + (g.progress || 0), 0) / linkedGoals.length)
              : (d.progress ?? (d.status === 'achieved' ? 100 : 0));

            return (
              <article
                key={d.id}
                className={`${styles.dreamCard} ${isSelected ? styles.dreamCardSelected : ''}`}
                onClick={(e) => {
                  if (shouldToggleSelectionOnCardClick(e, isSelectionActive)) {
                    toggleSelectDream(d.id);
                  }
                }}
                style={{ cursor: isSelectionActive ? 'pointer' : undefined }}
              >
                {d.imageUrl && (
                  <img src={d.imageUrl} alt={d.title} className={styles.cardCover} />
                )}

                <div className={styles.cardBody}>
                  <div className={styles.cardTopRow}>
                    <div className={styles.tagsRow}>
                      <SelectCheckbox
                        checked={isSelected}
                        onToggle={() => toggleSelectDream(d.id)}
                        selectionMode={isSelectionActive}
                        ariaLabel={`Select dream ${d.title}`}
                      />
                      <span className={styles.statusBadge}>
                        <span className={`${styles.statusDot} ${styles[`dot_${d.status}`] || styles.dot_dream}`} />
                        <span>{statusLabel}</span>
                      </span>
                    </div>

                    <div className={styles.cardActions}>
                      <EntityFiles
                        variant="icon"
                        entityType="dream"
                        entityId={d.id}
                        title={d.title}
                        className={styles.fileActionBtn}
                      />
                      <button
                        type="button"
                        className={styles.actionBtn}
                        onClick={() => openEditModal(d)}
                        title="Edit Dream"
                        aria-label={`Edit ${d.title}`}
                      >
                        <Edit2 size={13} />
                      </button>

                      <button
                        type="button"
                        className={`${styles.actionBtn} ${styles.deleteBtn}`}
                        onClick={async () => {
                          if (
                            await confirmDialog({
                              title: 'Delete Dream',
                              message: `Are you sure you want to delete "${d.title}"? This cannot be undone.`,
                              confirmLabel: 'Delete',
                            })
                          ) {
                            deleteDream(d.id);
                          }
                        }}
                        title="Delete Dream"
                        aria-label={`Delete ${d.title}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <div className={styles.dreamTitleGroup}>
                    <h3 className={styles.dreamTitle}>
                      <AutoLinkText text={d.title} />
                    </h3>
                    {d.description && (
                      <p className={styles.dreamDesc}>
                        <AutoLinkText text={d.description} />
                      </p>
                    )}
                    {showDistinctWhy && (
                      <p className={styles.whyQuote} title={`Why: ${d.whyItMatters}`}>
                        <AutoLinkText text={d.whyItMatters} />
                      </p>
                    )}
                    {d.notes && (
                      <p className={styles.notesText}>
                        <AutoLinkText text={d.notes} />
                      </p>
                    )}
                  </div>

                  {/* ── Minimal Progress Line ── */}
                  <div className={styles.progressSection}>
                    <div className={styles.progressHeader}>
                      <span className={styles.progressLabel}>
                        {isAutomated
                          ? `${completedGoals.length}/${linkedGoals.length} ${linkedGoals.length === 1 ? 'goal' : 'goals'}`
                          : 'Progress'}
                      </span>
                      <span className={styles.progressValue}>{computedMomentum}%</span>
                    </div>
                    <div className={styles.progressBarTrack}>
                      <div
                        className={styles.progressBarFill}
                        style={{ width: `${computedMomentum}%` }}
                      />
                    </div>
                  </div>

                  <div className={styles.cardFooter}>
                    <div className={styles.footerLeft}>
                      {area ? (
                        <span className={styles.lifeAreaText}>
                          <span className={styles.areaDot} style={{ backgroundColor: area.color }} />
                          <span className={styles.areaName}>{area.name}</span>
                        </span>
                      ) : (
                        <span className={styles.generalArea}>General</span>
                      )}

                      {d.targetDate && (
                        <>
                          <span className={styles.metaDot} aria-hidden="true">·</span>
                          <span className={styles.targetDate} title={`Target date: ${d.targetDate}`}>
                            {formatTargetDate(d.targetDate)}
                          </span>
                        </>
                      )}
                    </div>

                    <div className={styles.bridgeGroup}>
                      <button
                        type="button"
                        className={styles.bridgeBtn}
                        onClick={() => openBridge('goal', d)}
                        title="Create a Goal from this Dream"
                      >
                        + Goal
                      </button>
                      <button
                        type="button"
                        className={styles.bridgeBtn}
                        onClick={() => openBridge('task', d)}
                        title="Create a starter Task for this Dream"
                      >
                        + Task
                      </button>
                    </div>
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
                {editingDream ? 'Edit Dream' : 'New Dream Vision'}
              </h2>
              <button type="button" className={styles.closeBtn} onClick={() => setModalOpen(false)} aria-label="Close">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className={styles.modalForm}>
              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="dream-title">Dream Title</label>
                <input
                  id="dream-title"
                  type="text"
                  className={styles.input}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Build my own game, Become financially independent"
                  required
                  autoFocus
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="dream-why">Why It Matters (Core Motivation)</label>
                <textarea
                  id="dream-why"
                  className={styles.textarea}
                  value={whyItMatters}
                  onChange={(e) => setWhyItMatters(e.target.value)}
                  placeholder="Why is this dream important to your life? What will achieving it feel like?"
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="dream-desc">Description &amp; Context (Optional)</label>
                <textarea
                  id="dream-desc"
                  className={styles.textarea}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief summary of what this dream entails..."
                />
              </div>

              <div className={styles.gridTwo}>
                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="dream-status">Status</label>
                  <select
                    id="dream-status"
                    className={styles.select}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as DreamStatus)}
                  >
                    <option value="dream">Dream (Vision / Someday)</option>
                    <option value="planning">Planning (Defining Path)</option>
                    <option value="active">Active (Currently Pursuing)</option>
                    <option value="paused">Paused (On Hold)</option>
                    <option value="achieved">Achieved (Realized)</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="dream-area">Life Area</label>
                  <select
                    id="dream-area"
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
                  <label className={styles.label} htmlFor="dream-target-date">Target Date (Optional)</label>
                  <input
                    id="dream-target-date"
                    type="date"
                    className={styles.input}
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                  />
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.label} htmlFor="dream-image">Cover Image URL (Optional)</label>
                  <input
                    id="dream-image"
                    type="url"
                    className={styles.input}
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://images.unsplash.com/..."
                  />
                </div>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="dream-notes">Inspiration Notes &amp; Ideas (Optional)</label>
                <textarea
                  id="dream-notes"
                  className={styles.textarea}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Inspirations, books, references, mental notes..."
                />
              </div>

              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnSecondary} onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className={styles.btnCreate}>
                  {editingDream ? 'Save Dream' : 'Add Dream'}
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
                {quickBridge.type === 'goal' ? 'Dream → Goal' : 'Dream → Task'}
              </span>
              <button type="button" className={styles.closeBtn} onClick={() => setQuickBridge(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div className={styles.bridgeSubtext}>
              Linked to dream: <strong>{quickBridge.dream.title}</strong>
            </div>

            <form onSubmit={handleBridgeSubmit} className={styles.modalForm}>
              <div className={styles.formGroup}>
                <label className={styles.label}>
                  {quickBridge.type === 'goal' ? 'Goal Milestone (1–3 Months)' : 'Action Step'}
                </label>
                <input
                  type="text"
                  className={styles.input}
                  value={bridgeTitle}
                  onChange={(e) => setBridgeTitle(e.target.value)}
                  placeholder={
                    quickBridge.type === 'goal'
                      ? 'e.g. Finish prototype v1'
                      : 'e.g. Draft initial concept notes (15m)'
                  }
                  required
                  autoFocus
                />
              </div>

              <div className={styles.bridgeHint}>
                {quickBridge.type === 'goal'
                  ? 'Creates an in-progress 90-day goal connected to this dream.'
                  : 'Creates a focused 25-minute task in Tasks To Do.'}
              </div>

              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnSecondary} onClick={() => setQuickBridge(null)}>
                  Cancel
                </button>
                <button type="submit" className={styles.btnCreate}>
                  {quickBridge.type === 'goal' ? 'Create Goal' : 'Add Task'}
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
        selectedCount={selectedDreamIds.size}
        totalCount={filteredDreams.length}
        itemLabel="dreams"
        onSelectAll={handleSelectAllDreams}
        onDeselectAll={() => {
          handleDeselectAllDreams();
          setIsSelectMode(false);
        }}
        onDelete={handleBatchDeleteDreams}
        onArchive={handleBatchArchiveDreams}
        archiveLabel="Archive"
      />
    </div>
  );
}
