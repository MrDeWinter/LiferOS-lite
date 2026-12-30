import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { PersonId } from '../../types';
import { weekdayNames, weekStartDay } from '../../lib/region';
import { sortSlots } from '../../lib/social/rules';
import { newSlotId, setPrefs, useSocialDevice } from '../../lib/social/store';
import { CrmDialog } from '../crm/forms';

/**
 * Posting slots: the times of the week the person likes to post. A post can be put in the next free slot with one click
 * (Next free slot in the composer), and the calendar shows the free ones. Kept on this device with the accounts.
 */

export const SlotsDialog: React.FC<{ personId: PersonId; onClose: () => void }> = ({ personId, onClose }) => {
  const { prefs } = useSocialDevice(personId);
  const names = weekdayNames('long');
  const first = weekStartDay();
  /** The weekdays in the person's week order, as the number Date.getDay() gives. */
  const order = names.map((name, i) => ({ day: (first + i) % 7, name }));
  const [day, setDay] = useState(String(order[0]!.day));
  const [time, setTime] = useState('09:00');
  const slots = sortSlots(prefs.slots);
  const taken = prefs.slots.some((s) => s.day === Number(day) && s.time === time);

  const add = () => {
    if (!/^\d{2}:\d{2}$/.test(time) || taken) return;
    setPrefs(personId, { slots: [...prefs.slots, { id: newSlotId(), day: Number(day), time }] });
  };

  const rank = (d: number) => (d - first + 7) % 7;
  const sorted = [...slots].sort((a, b) => rank(a.day) - rank(b.day) || a.time.localeCompare(b.time));

  return (
    <CrmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Posting slots"
      description="The times of the week you like to post. A post can go in the next free one, and the calendar shows which are still free."
      width={480}
      onSubmit={add}
      footer={
        <button type="button" className="btn-modern-secondary" onClick={onClose}>
          Done
        </button>
      }
    >
      <ul data-wide className="social-rows social-rows--plain">
        {sorted.length === 0 && <li className="social-note">No slots yet.</li>}
        {sorted.map((slot) => (
          <li key={slot.id}>
            <span>
              <strong>{order.find((o) => o.day === slot.day)?.name}</strong> at {slot.time}
            </span>
            <button type="button" className="crm-icon-btn" onClick={() => setPrefs(personId, { slots: prefs.slots.filter((s) => s.id !== slot.id) })} aria-label={`Remove ${order.find((o) => o.day === slot.day)?.name} at ${slot.time}`}>
              <Trash2 size={14} />
            </button>
          </li>
        ))}
      </ul>
      <div data-wide className="social-when__row">
        <select className="crm-input crm-select" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Weekday" style={{ width: 'auto' }}>
          {order.map((o) => (
            <option key={o.day} value={o.day}>
              {o.name}
            </option>
          ))}
        </select>
        <input type="time" className="crm-input" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" />
        <button type="submit" className="btn-modern-secondary" disabled={taken || !time}>
          <Plus size={14} /> Add slot
        </button>
      </div>
      {taken && (
        <p data-wide className="social-note">
          That slot is already there.
        </p>
      )}
    </CrmDialog>
  );
};
