import React from 'react';
import { X, Shield, UserPlus, Globe, Lock, Trash2, Info } from 'lucide-react';
import { useEscapeToClose } from '../../lib/escape';
import { KanbanBoardData, Partner, PartnerRole } from '../../types/kanban';

/**
 * Who can see a board. Boards are private to their owner until shared, and
 * then only the people added here see them (LiferOS users only).
 */
interface ShareBoardModalProps {
  board: KanbanBoardData;
  /** Everyone who uses LiferOS. */
  people: Partner[];
  /** The person signed in; only the owner and admins can change sharing. */
  me: Partner;
  onClose: () => void;
  onUpdateSharing: (updates: { isShared?: boolean; collaborators?: Partner[] }) => void;
}

const card: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0.6rem 0.75rem',
  backgroundColor: 'var(--bg-app)',
  borderRadius: 'var(--radius-sm)',
  border: '1px solid var(--border-subtle)',
};

const selectStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-card)',
  border: '1px solid var(--border-medium)',
  borderRadius: 'var(--radius-xs)',
  padding: '0.25rem 0.5rem',
  fontSize: '0.75rem',
  color: 'var(--text-main)',
  fontWeight: 500,
};

const Badge: React.FC<{ partner: Partner }> = ({ partner }) => (
  <div
    style={{
      width: 32,
      height: 32,
      borderRadius: '50%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '0.9375rem',
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-medium)',
    }}
  >
    {partner.avatar && partner.avatar.length <= 3 ? partner.avatar : partner.name.charAt(0)}
  </div>
);

export const ShareBoardModal: React.FC<ShareBoardModalProps> = ({ board, people, me, onClose, onUpdateSharing }) => {
  useEscapeToClose(onClose);
  const members = board.collaborators || [];
  const canManage = board.ownerId === me.id || members.some((m) => m.id === me.id && m.role === 'admin');
  const others = people.filter((p) => !members.some((m) => m.id === p.id));

  const setRole = (id: string, role: PartnerRole) => onUpdateSharing({ collaborators: members.map((m) => (m.id === id ? { ...m, role } : m)) });
  const remove = (id: string) => onUpdateSharing({ collaborators: members.filter((m) => m.id !== id) });
  const add = (p: Partner) => onUpdateSharing({ isShared: true, collaborators: [...members, { ...p, role: 'editor' }] });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(6px)',
        zIndex: 70,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share board"
        style={{
          width: '100%',
          maxWidth: '560px',
          maxHeight: '90dvh',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-medium)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>Share “{board.title}”</h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0.2rem 0 0' }}>
              Only the people you add can see this board.
            </p>
          </div>
          <button onClick={onClose} className="btn-modern-ghost" style={{ padding: '0.35rem' }} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Private / shared */}
          <div style={{ ...card, padding: '0.9rem', borderRadius: 'var(--radius-md)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              {board.isShared ? <Globe size={18} color="var(--accent-emerald)" /> : <Lock size={18} color="var(--text-muted)" />}
              <div>
                <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-main)' }}>{board.isShared ? 'Shared board' : 'Private board'}</div>
                <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                  {board.isShared ? 'The people below can see and edit it.' : 'Only you can see it.'}
                </div>
              </div>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => onUpdateSharing({ isShared: !board.isShared })}
                className={board.isShared ? 'btn-modern-ghost' : 'btn-modern-primary'}
                style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
              >
                {board.isShared ? 'Make private' : 'Share'}
              </button>
            )}
          </div>

          {/* Members */}
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.6rem' }}>
              On this board ({board.isShared ? members.length : 1})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {(board.isShared ? members : members.filter((m) => m.id === board.ownerId)).map((m) => {
                const isOwner = m.id === board.ownerId;
                return (
                  <div key={m.id} style={card}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <Badge partner={m} />
                      <div>
                        <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-main)' }}>
                          {m.name}
                          {m.id === me.id ? ' (you)' : ''}
                        </div>
                        <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>{isOwner ? 'Owner' : m.role === 'admin' ? 'Admin' : 'Editor'}</div>
                      </div>
                    </div>
                    {!isOwner && canManage && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <select value={m.role === 'admin' ? 'admin' : 'editor'} onChange={(e) => setRole(m.id, e.target.value as PartnerRole)} style={selectStyle} aria-label={`${m.name}'s role`}>
                          <option value="admin">Admin</option>
                          <option value="editor">Editor</option>
                        </select>
                        <button type="button" onClick={() => remove(m.id)} className="btn-modern-ghost" style={{ color: 'var(--accent-rose)', padding: '0.3rem' }} title={`Remove ${m.name}`}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Add people (LiferOS users) */}
          {canManage && others.length > 0 && (
            <div style={{ padding: '1rem', backgroundColor: 'var(--bg-surface)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border-medium)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-main)' }}>
                <UserPlus size={14} /> Add people
              </div>
              {others.map((p) => (
                <div key={p.id} style={card}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <Badge partner={p} />
                    <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-main)' }}>{p.name}</span>
                  </div>
                  <button type="button" onClick={() => add(p)} className="btn-modern-primary" style={{ fontSize: '0.75rem', padding: '0.3rem 0.75rem' }}>
                    Add as editor
                  </button>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Shield size={12} /> Admins can change sharing and columns; editors can add and edit cards.
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Info size={12} /> For now boards live on this computer. When LiferOS's shared Workspace goes online, shared boards will sync to everyone on them.
            </span>
          </div>
        </div>

        <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-app)', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose} className="btn-modern-primary" style={{ fontSize: '0.75rem', padding: '0.4rem 1rem' }}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
