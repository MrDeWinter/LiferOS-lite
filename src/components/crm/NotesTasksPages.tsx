import React, { useMemo, useState } from 'react';
import { Calendar, Flag, LayoutGrid, List, Plus, Search, X } from 'lucide-react';
import type { CrmNote, CrmTask, TaskStatus } from '../../types/crm';
import { recordTitle } from '../../lib/crm/schema';
import { saveTask, useCrmState } from '../../lib/crm/store';
import { formatDay } from '../../lib/crm/format';
import { SegmentedControl } from '../ui/SegmentedControl';
import { NoteCards, TaskList, isOverdue } from './TaskList';
import { NoteDialog, TASK_STATUSES, TaskDialog } from './dialogs';
import { NOTES_ICON, TASKS_ICON } from './icons';
import { useCrm } from './CrmContext';

/** Frappe's Notes and Tasks pages: everything in the space in one place, linked back to its lead or deal. */

export function PageHeader({ icon, title, count, onCreate, createLabel }: { icon: React.ReactNode; title: string; count: string; onCreate: () => void; createLabel: string }) {
  const { canEdit } = useCrm();
  return (
    <header className="crm-page-header">
      <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
        <span className="crm-breadcrumbs__root" data-static="">
          <span aria-hidden="true">{icon}</span>
          {title}
        </span>
        <span className="crm-breadcrumbs__count">{count}</span>
      </nav>
      <div className="crm-page-header__actions">
        {canEdit && (
          <button type="button" className="btn-modern-primary crm-create" onClick={onCreate}>
            <Plus size={14} /> {createLabel}
          </button>
        )}
      </div>
    </header>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="crm-search">
      <Search size={13} aria-hidden="true" />
      <input value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onChange('')} placeholder={placeholder} aria-label={placeholder} />
      {value && (
        <button type="button" className="crm-search__clear" onClick={() => onChange('')} aria-label="Clear search">
          <X size={12} />
        </button>
      )}
    </label>
  );
}

export const NotesPage: React.FC = () => {
  const { space, ctx } = useCrm();
  const crm = useCrmState();
  const [query, setQuery] = useState('');
  const [linked, setLinked] = useState<'all' | 'linked' | 'loose'>('all');
  const [dialog, setDialog] = useState<{ note: CrmNote | null } | null>(null);

  const notes = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return crm.notes
      .filter((n) => n.spaceId === space.id)
      .filter((n) => (linked === 'all' ? true : linked === 'linked' ? Boolean(n.recordId) : !n.recordId))
      .filter((n) => {
        if (!needle) return true;
        const record = n.recordId ? ctx.lookup.get(n.recordId) : undefined;
        return `${n.title} ${n.content} ${record ? recordTitle(record) : ''}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [crm.notes, space.id, query, linked, ctx.lookup]);

  return (
    <div className="crm-view">
      <PageHeader icon={NOTES_ICON} title="Notes" count={`${notes.length}`} onCreate={() => setDialog({ note: null })} createLabel="New note" />
      <div className="crm-toolbar">
        <div className="crm-toolbar__quick">
          <SearchBox value={query} onChange={setQuery} placeholder="Search notes" />
          <label className="crm-control crm-control--select">
            <select value={linked} onChange={(e) => setLinked(e.target.value as typeof linked)} aria-label="Linked to">
              <option value="all">All notes</option>
              <option value="linked">On a lead, deal or contact</option>
              <option value="loose">Not linked to anything</option>
            </select>
          </label>
        </div>
      </div>
      <div className="crm-view__body crm-view__body--padded">
        <NoteCards notes={notes} onOpen={(note) => setDialog({ note })} showRecord emptyText={query ? 'No notes match.' : 'No notes yet. Notes you add on a lead or deal show up here too.'} />
      </div>
      <NoteDialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)} note={dialog?.note ?? null} />
    </div>
  );
};

export const TasksPage: React.FC = () => {
  const { space, personId, ctx, canEdit } = useCrm();
  const crm = useCrmState();
  const [query, setQuery] = useState('');
  const [who, setWho] = useState<'me' | 'all'>('me');
  const [state, setState] = useState<'open' | 'done' | 'all'>('open');
  const [layout, setLayout] = useState<'list' | 'kanban'>('list');
  const [dialog, setDialog] = useState<{ task: CrmTask | null } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const tasks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return crm.tasks
      .filter((t) => t.spaceId === space.id)
      .filter((t) => (who === 'me' ? t.assigneeId === personId : true))
      .filter((t) => layout === 'kanban' || state === 'all' || (state === 'open' ? t.status !== 'done' && t.status !== 'canceled' : t.status === 'done' || t.status === 'canceled'))
      .filter((t) => {
        if (!needle) return true;
        const record = t.recordId ? ctx.lookup.get(t.recordId) : undefined;
        return `${t.title} ${t.description} ${record ? recordTitle(record) : ''}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.updatedAt.localeCompare(a.updatedAt));
  }, [crm.tasks, space.id, who, personId, state, layout, query, ctx.lookup]);

  const openCount = tasks.filter((t) => t.status !== 'done' && t.status !== 'canceled').length;
  const overdueCount = tasks.filter((t) => isOverdue(t)).length;

  return (
    <div className="crm-view">
      <PageHeader icon={TASKS_ICON} title="Tasks" count={`${openCount} open${overdueCount ? ` · ${overdueCount} overdue` : ''}`} onCreate={() => setDialog({ task: null })} createLabel="New task" />
      <div className="crm-toolbar">
        <div className="crm-toolbar__quick">
          <SearchBox value={query} onChange={setQuery} placeholder="Search tasks" />
          <label className="crm-control crm-control--select">
            <select value={who} onChange={(e) => setWho(e.target.value as typeof who)} aria-label="Assigned to">
              <option value="me">Assigned to me</option>
              <option value="all">Everyone</option>
            </select>
          </label>
          {layout === 'list' && (
            <label className="crm-control crm-control--select">
              <select value={state} onChange={(e) => setState(e.target.value as typeof state)} aria-label="Show">
                <option value="open">Open</option>
                <option value="done">Done</option>
                <option value="all">All</option>
              </select>
            </label>
          )}
        </div>
        <div className="crm-toolbar__right">
          <SegmentedControl
            ariaLabel="Layout"
            value={layout}
            onChange={setLayout}
            options={[
              { value: 'list', label: 'List', icon: <List size={13} /> },
              { value: 'kanban', label: 'Kanban', icon: <LayoutGrid size={13} /> },
            ]}
          />
        </div>
      </div>
      <div className="crm-view__body" data-kind={layout === 'kanban' ? 'kanban' : 'list'}>
        {layout === 'list' ? (
          <div className="crm-view__body--padded">
            <TaskList tasks={tasks} onOpen={(task) => setDialog({ task })} showRecord emptyText={query ? 'No tasks match.' : state === 'open' ? 'Nothing to do — no open tasks.' : 'No tasks here.'} />
          </div>
        ) : (
          <div className="crm-kanban">
            {TASK_STATUSES.map((status) => {
              const column = tasks.filter((t) => t.status === status.id);
              return (
                <section
                  key={status.id}
                  className="crm-kanban__col"
                  onDragOver={(e) => {
                    if (dragging) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const task = tasks.find((t) => t.id === e.dataTransfer.getData('text/plain'));
                    setDragging(null);
                    if (task && task.status !== status.id) saveTask(personId, { ...task, status: status.id as TaskStatus });
                  }}
                >
                  <header className="crm-kanban__head">
                    <span className="crm-kanban__title">
                      {status.label}
                      <span className="crm-kanban__count">{column.length}</span>
                    </span>
                  </header>
                  <div className="crm-kanban__cards">
                    {column.map((task) => {
                      const record = task.recordId ? ctx.lookup.get(task.recordId) : undefined;
                      const overdue = isOverdue(task);
                      return (
                        <article
                          key={task.id}
                          data-overdue={overdue ? '' : undefined}
                          className="crm-card"
                          draggable={canEdit}
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', task.id);
                            setDragging(task.id);
                          }}
                          onDragEnd={() => setDragging(null)}
                          onClick={() => setDialog({ task })}
                          tabIndex={0}
                          role="button"
                          onKeyDown={(e) => e.key === 'Enter' && setDialog({ task })}
                        >
                          <div className="crm-card__title">
                            <span>{task.title}</span>
                          </div>
                          {record && <p className="crm-card__sub">{recordTitle(record)}</p>}
                          {(task.dueDate || task.priority === 'high') && (
                            <p className="crm-card__meta">
                              {task.dueDate && (
                                <span className="crm-task__due" data-overdue={overdue ? '' : undefined}>
                                  <Calendar size={11} /> {overdue ? 'Overdue · ' : 'Due '}
                                  {formatDay(task.dueDate)}
                                </span>
                              )}
                              {task.priority === 'high' && (
                                <span className="crm-task__priority" data-priority="high">
                                  <Flag size={11} /> High
                                </span>
                              )}
                            </p>
                          )}
                        </article>
                      );
                    })}
                    {column.length === 0 && <p className="crm-kanban__empty">Drop here</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      <TaskDialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)} task={dialog?.task ?? null} />
    </div>
  );
};
