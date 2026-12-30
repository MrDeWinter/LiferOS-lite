import React, { useState } from 'react';
import { AlarmClock, Check, Flag, FlagOff, Settings, Tag } from 'lucide-react';
import type { MailAccount, MailSummary } from '../../lib/mail/types';
import type { Mailbox } from '../../lib/mail/useMailbox';
import { setFlags } from '../../lib/mail/relay';
import { categoryKeyword, categoryOfKeyword, useMailPrefs, type MailCategory, type MailPrefs } from '../../lib/mail/prefs';
import { completeFollowUp, emailKey, extrasOf, setFollowUp, setLabels, SNOOZE_FOLDER, useMailExtras } from '../../lib/mail/extras';
import { dueDay, DUE_WORDS, type FlagDue } from '../../lib/mail/rules';
import { snoozeEmail } from '../../lib/mail/rulesRunner';
import { weekStartDay, dateLocale } from '../../lib/region';
import { openSettings } from '../../lib/settings';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { CrmDialog, FormField, TextInput } from '../crm/forms';

/**
 * The menus an email has in the list and in the reader: Flag (with a date to follow it up by, as Outlook's flags
 * have), Snooze (it leaves the Inbox and comes back at a time, unread, on top), and Categories (coloured labels,
 * kept on the mail server where it allows, on this device otherwise).
 */

const dayIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A flag's date as Mail says it ("Due today", "Overdue", "Due Fri 8 Nov"). */
export function dueWords(due: string | undefined): { text: string; tone: 'overdue' | 'today' | 'later' } | null {
  if (!due) return null;
  const today = dayIso(new Date());
  if (due < today) return { text: 'Overdue', tone: 'overdue' };
  if (due === today) return { text: 'Due today', tone: 'today' };
  const tomorrow = dayIso(new Date(Date.now() + 86_400_000));
  if (due === tomorrow) return { text: 'Due tomorrow', tone: 'later' };
  return { text: `Due ${new Date(`${due}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}`, tone: 'later' };
}

/** The categories on an email: the ones on the mail server with it, and the ones kept on this device. */
export function categoriesOf(prefs: MailPrefs, local: string[] | undefined, email: Pick<MailSummary, 'keywords'>): MailCategory[] {
  const ids = new Set([...(local ?? []), ...(email.keywords ?? []).map(categoryOfKeyword).filter((id): id is string => Boolean(id))]);
  return prefs.categories.filter((c) => ids.has(c.id));
}

export const CategoryDots: React.FC<{ categories: MailCategory[] }> = ({ categories }) =>
  categories.length ? (
    <span className="mail-cats" aria-label={`Categories: ${categories.map((c) => c.name).join(', ')}`}>
      {categories.slice(0, 3).map((c) => (
        <span key={c.id} className="mail-cat" data-color={c.color}>
          {c.name}
        </span>
      ))}
      {categories.length > 3 && <span className="mail-cat" data-color="gray">+{categories.length - 3}</span>}
    </span>
  ) : null;

// ---- Flag -----------------------------------------------------------------------------------------------------

export function useFlagging(box: Mailbox, account: MailAccount, personId: string) {
  return {
    flag: (email: MailSummary, due: string | null) => {
      box.patch([email.uid], { flagged: true });
      setFollowUp(personId, account.id, box.folder, email, due);
      void setFlags(account, box.folder, [email.uid], { add: ['\\Flagged'] }).catch(() => box.patch([email.uid], { flagged: false }));
    },
    unflag: (emails: MailSummary[]) => {
      const uids = emails.map((e) => e.uid);
      box.patch(uids, { flagged: false });
      for (const e of emails) completeFollowUp(personId, emailKey(account.id, e));
      void setFlags(account, box.folder, uids, { remove: ['\\Flagged'] }).catch(() => box.patch(uids, { flagged: true }));
    },
  };
}

export const FlagMenu: React.FC<{ box: Mailbox; account: MailAccount; personId: string; email: MailSummary; conversation: MailSummary[]; compact?: boolean }> = ({ box, account, personId, email, conversation, compact }) => {
  const { flag, unflag } = useFlagging(box, account, personId);
  const extras = useMailExtras(personId);
  const [custom, setCustom] = useState(false);
  const [day, setDay] = useState('');
  const flaggedOnes = conversation.filter((e) => e.flagged);
  const flagged = flaggedOnes.length > 0;
  const follow = flagged ? extras.flags[emailKey(account.id, flaggedOnes[0]!)] : undefined;
  const choose = (due: FlagDue) => flag(email, dueDay(due, new Date(), weekStartDay()));
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button type="button" className="icon-btn" title={flagged ? (dueWords(follow?.due)?.text ?? 'Flagged') : 'Flag it to follow up'} aria-label={flagged ? 'Flagged: change or mark done' : 'Flag'} aria-pressed={flagged} data-size={compact ? 'small' : undefined}>
              <Flag size={compact ? 13 : 15} className={flagged ? 'mail-flag-on' : undefined} />
            </button>
          }
        />
        <DropdownMenuContent align="end" className="mail-menu">
          <DropdownMenuGroup><DropdownMenuLabel>Follow it up</DropdownMenuLabel></DropdownMenuGroup>
          {(['today', 'tomorrow', 'this-week', 'next-week', 'none'] as FlagDue[]).map((due) => (
            <DropdownMenuItem key={due} onClick={() => choose(due)}>
              <Flag size={14} /> <span className="mail-menu__label">{due === 'none' ? 'No date' : DUE_WORDS[due].replace(/^./, (c) => c.toUpperCase())}</span>
              {due !== 'none' && <span className="mail-menu__hint">{new Date(`${dueDay(due, new Date(), weekStartDay())}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric' })}</span>}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onClick={() => setCustom(true)}>
            <AlarmClock size={14} /> Pick a date…
          </DropdownMenuItem>
          {flagged && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => unflag(flaggedOnes)}>
                <Check size={14} /> Mark done
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  unflag(flaggedOnes);
                }}
              >
                <FlagOff size={14} /> Take the flag off
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <CrmDialog
        open={custom}
        onOpenChange={setCustom}
        title="Follow it up by…"
        width={380}
        onSubmit={() => {
          if (!day) return;
          flag(email, day);
          setCustom(false);
        }}
        footer={
          <>
            <button type="button" className="btn-modern-secondary" onClick={() => setCustom(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-modern-primary" disabled={!day}>
              Flag
            </button>
          </>
        }
      >
        <FormField label="Day" wide>
          <TextInput type="date" value={day} min={dayIso(new Date())} onChange={(e) => setDay(e.target.value)} autoFocus />
        </FormField>
      </CrmDialog>
    </>
  );
};

// ---- Snooze ----------------------------------------------------------------------------------------------------

/** The times Snooze offers, from now. */
export function snoozeChoices(now = new Date()): { id: string; label: string; at: Date }[] {
  const at = (days: number, hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, 0, 0);
  const laterToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 3, 0, 0);
  const startDay = weekStartDay();
  const toWeekStart = ((startDay - now.getDay() + 7) % 7) || 7;
  // The weekend: the two days before the week starts again.
  const toWeekend = Math.max(1, toWeekStart - 2);
  const list = [
    ...(laterToday.getDate() === now.getDate() && laterToday.getHours() <= 21 ? [{ id: 'later', label: 'Later today', at: laterToday }] : []),
    { id: 'tomorrow', label: 'Tomorrow', at: at(1, 8) },
    ...(toWeekend > 1 ? [{ id: 'weekend', label: 'This weekend', at: at(toWeekend, 9) }] : []),
    { id: 'week', label: 'Next week', at: at(toWeekStart, 8) },
  ];
  return list;
}

export const whenWords = (d: Date) => d.toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const SnoozeMenu: React.FC<{ box: Mailbox; account: MailAccount; personId: string; conversation: MailSummary[]; onSnoozed?: (until: Date) => void }> = ({ box, account, personId, conversation, onSnoozed }) => {
  const [custom, setCustom] = useState(false);
  const [when, setWhen] = useState('');
  const snoozePath = box.folders?.find((f) => f.name.toLowerCase() === SNOOZE_FOLDER.toLowerCase())?.path ?? SNOOZE_FOLDER;
  const inSnoozed = box.folder === snoozePath;
  const snooze = (until: Date) => {
    const uids = conversation.map((e) => e.uid);
    void box.takeOut(uids, () => snoozeEmail(personId, account, box.folder, conversation, until, snoozePath));
    onSnoozed?.(until);
  };
  if (inSnoozed) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button type="button" className="icon-btn" title="Snooze: out of the way until…" aria-label="Snooze">
              <AlarmClock size={15} />
            </button>
          }
        />
        <DropdownMenuContent align="end" className="mail-menu">
          <DropdownMenuGroup><DropdownMenuLabel>Back in {box.currentFolder?.role === 'inbox' ? 'the Inbox' : 'this folder'}…</DropdownMenuLabel></DropdownMenuGroup>
          {snoozeChoices().map((c) => (
            <DropdownMenuItem key={c.id} onClick={() => snooze(c.at)}>
              <span className="mail-menu__label">{c.label}</span>
              <span className="mail-menu__hint">{whenWords(c.at)}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onClick={() => setCustom(true)}>
            <AlarmClock size={14} /> Pick a time…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CrmDialog
        open={custom}
        onOpenChange={setCustom}
        title="Snooze until…"
        description="It waits in your Snoozed folder and comes back unread, on top, at this time (when LiferOS is open then, or as soon as it opens)."
        width={400}
        onSubmit={() => {
          const at = new Date(when);
          if (!when || Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) return;
          snooze(at);
          setCustom(false);
        }}
        footer={
          <>
            <button type="button" className="btn-modern-secondary" onClick={() => setCustom(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-modern-primary" disabled={!when}>
              Snooze
            </button>
          </>
        }
      >
        <FormField label="Day and time" wide>
          <TextInput type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} autoFocus />
        </FormField>
      </CrmDialog>
    </>
  );
};

// ---- Categories --------------------------------------------------------------------------------------------------

export const CategoryMenu: React.FC<{ box: Mailbox; account: MailAccount; personId: string; conversation: MailSummary[] }> = ({ box, account, personId, conversation }) => {
  const prefs = useMailPrefs(personId);
  const extras = useMailExtras(personId);
  const newest = conversation[0];
  if (!newest) return null;
  const on = new Set(categoriesOf(prefs, extras.labels[emailKey(account.id, newest)], newest).map((c) => c.id));
  const toggle = (c: MailCategory) => {
    const adding = !on.has(c.id);
    for (const e of conversation) {
      const key = emailKey(account.id, e);
      const now = new Set(extrasOf(personId).labels[key] ?? []);
      if (adding) now.add(c.id);
      else now.delete(c.id);
      setLabels(personId, key, [...now]);
    }
    const uids = conversation.map((e) => e.uid);
    const keyword = categoryKeyword(c.id);
    box.patch(uids, { keywords: adding ? [...new Set([...(newest.keywords ?? []), keyword])] : (newest.keywords ?? []).filter((k) => k !== keyword) });
    if (box.keywordsOk) void setFlags(account, box.folder, uids, adding ? { add: [keyword] } : { remove: [keyword] }).catch(() => undefined);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button type="button" className="icon-btn" title="Categories" aria-label="Categories">
            <Tag size={15} />
          </button>
        }
      />
      <DropdownMenuContent align="end" className="mail-menu">
        <DropdownMenuGroup><DropdownMenuLabel>Categories</DropdownMenuLabel></DropdownMenuGroup>
        {prefs.categories.map((c) => (
          <DropdownMenuCheckboxItem key={c.id} checked={on.has(c.id)} onCheckedChange={() => toggle(c)}>
            <span className="mail-cat__swatch" data-color={c.color} aria-hidden="true" /> {c.name}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => openSettings('mail')}>
          <Settings size={14} /> Change categories…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
