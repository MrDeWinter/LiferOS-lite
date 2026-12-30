import React from 'react';
import { Calendar, Flag } from 'lucide-react';
import type { CrmNote, CrmRecord, CrmTask } from '../../types/crm';
import { recordTitle } from '../../lib/crm/schema';
import { saveTask } from '../../lib/crm/store';
import { localToday } from '../../lib/crm/closeDates';
import { formatDay, formatRelative } from '../../lib/crm/format';
import { PersonChip, RecordAvatar } from './cells';
import { TASK_PRIORITIES, TASK_STATUSES } from './dialogs';
import { useCrm } from './CrmContext';
import { clickOnEnter } from '../../lib/press';
import { markdownPreview } from '../../lib/markdownPreview';

/** Open and past its due date (a task due today is not overdue yet). */
export function isOverdue(task: CrmTask, today = localToday()): boolean {
  return task.status !== 'done' && task.status !== 'canceled' && task.dueDate !== undefined && task.dueDate < today;
}

/** Tasks as rows (record page's Tasks tab and the Tasks page). Ticking the box marks a task done. */
export const TaskList: React.FC<{ tasks: CrmTask[]; onOpen: (task: CrmTask) => void; showRecord?: boolean; emptyText: string }> = ({ tasks, onOpen, showRecord, emptyText }) => {
  const { personId, people, ctx, navigate, canEdit } = useCrm();
  if (tasks.length === 0) return <p className="crm-empty-inline">{emptyText}</p>;
  const today = localToday();
  return (
    <ul className="crm-tasks">
      {tasks.map((task) => {
        const done = task.status === 'done' || task.status === 'canceled';
        const overdue = isOverdue(task, today);
        const record = task.recordId ? ctx.lookup.get(task.recordId) : undefined;
        return (
          <li key={task.id} tabIndex={0} onKeyDown={clickOnEnter} className="crm-task" data-done={done ? '' : undefined} onClick={() => onOpen(task)}>
            <input
              type="checkbox"
              checked={task.status === 'done'}
              disabled={!canEdit}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => saveTask(personId, { ...task, status: e.target.checked ? 'done' : 'todo' })}
              aria-label={`Mark "${task.title}" ${task.status === 'done' ? 'not done' : 'done'}`}
            />
            <span className="crm-task__main">
              <span className="crm-task__title">{task.title}</span>
              <span className="crm-task__meta">
                <span className="crm-task__status">{TASK_STATUSES.find((s) => s.id === task.status)?.label}</span>
                {task.priority === 'high' && (
                  <span className="crm-task__priority" data-priority={task.priority}>
                    <Flag size={11} /> {TASK_PRIORITIES.find((p) => p.id === task.priority)?.label}
                  </span>
                )}
                {task.dueDate && (
                  <span className="crm-task__due" data-overdue={overdue ? '' : undefined} title={formatRelative(`${task.dueDate}T12:00:00`)}>
                    <Calendar size={11} /> {overdue ? 'Overdue · ' : ''}
                    {formatDay(task.dueDate)}
                  </span>
                )}
                {showRecord && record && (
                  <button
                    type="button"
                    className="crm-chip"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate({ page: 'record', type: record.type, id: record.id, tab: 'tasks' });
                    }}
                  >
                    <RecordAvatar record={record} size={16} /> {recordTitle(record)}
                  </button>
                )}
              </span>
            </span>
            {task.assigneeId && <PersonChip id={task.assigneeId} people={people} compact />}
          </li>
        );
      })}
    </ul>
  );
};

/** Notes as cards (record page's Notes tab and the Notes page). */
export const NoteCards: React.FC<{ notes: CrmNote[]; onOpen: (note: CrmNote) => void; showRecord?: boolean; emptyText: string }> = ({ notes, onOpen, showRecord, emptyText }) => {
  const { people, ctx, navigate } = useCrm();
  if (notes.length === 0) return <p className="crm-empty-inline">{emptyText}</p>;
  return (
    <div className="crm-notes">
      {notes.map((note) => {
        const record: CrmRecord | undefined = note.recordId ? ctx.lookup.get(note.recordId) : undefined;
        return (
          <article key={note.id} className="crm-note" onClick={() => onOpen(note)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(note)} role="button">
            <h4 className="crm-note__title">{note.title}</h4>
            <p className="crm-note__content">{markdownPreview(note.content)}</p>
            <footer className="crm-note__foot">
              <PersonChip id={note.ownerId} people={people} compact />
              <span title={new Date(note.updatedAt).toLocaleString()}>{formatRelative(note.updatedAt)}</span>
              {showRecord && record && (
                <button
                  type="button"
                  className="crm-chip"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate({ page: 'record', type: record.type, id: record.id, tab: 'notes' });
                  }}
                >
                  <RecordAvatar record={record} size={16} /> {recordTitle(record)}
                </button>
              )}
            </footer>
          </article>
        );
      })}
    </div>
  );
};
