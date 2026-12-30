// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Bell,
  X,
  Check,
} from 'lucide-react';
import { ReminderTiming } from '../../types/kanban';
import { daysIntoWeek, weekdayNames } from '../../lib/region';

interface CalendarPickerProps {
  selectedDate?: string; // YYYY-MM-DD
  selectedTime?: string; // HH:mm
  reminder?: ReminderTiming;
  onSelectDeadline: (date: string, time?: string, reminder?: ReminderTiming) => void;
  onClearDeadline: () => void;
  onClose?: () => void;
}

const REMINDER_OPTIONS: { id: ReminderTiming; label: string }[] = [
  { id: 'none', label: 'No reminder' },
  { id: 'on-due-date', label: 'On day of deadline (9:00 AM)' },
  { id: '1-day-before', label: '1 day before' },
  { id: '2-days-before', label: '2 days before' },
  { id: '3-days-before', label: '3 days before' },
  { id: '1-week-before', label: '1 week before' },
];

export const CalendarPicker: React.FC<CalendarPickerProps> = ({
  selectedDate,
  selectedTime = '17:00',
  reminder = 'none',
  onSelectDeadline,
  onClearDeadline,
  onClose,
}) => {
  // Parse initial date or default to current date
  const now = new Date();
  const initialDateObj = selectedDate ? new Date(`${selectedDate}T00:00:00`) : now;

  const [currentYear, setCurrentYear] = useState<number>(initialDateObj.getFullYear());
  const [currentMonth, setCurrentMonth] = useState<number>(initialDateObj.getMonth()); // 0-indexed
  const [tempDate, setTempDate] = useState<string>(selectedDate || '');
  const [tempTime, setTempTime] = useState<string>(selectedTime || '17:00');
  const [tempReminder, setTempReminder] = useState<ReminderTiming>(reminder);

  // Sync state if selectedDate changes
  React.useEffect(() => {
    setTempDate(selectedDate || '');
    if (selectedDate) {
      const d = new Date(`${selectedDate}T00:00:00`);
      if (!isNaN(d.getTime())) {
        setCurrentYear(d.getFullYear());
        setCurrentMonth(d.getMonth());
      }
    }
  }, [selectedDate]);

  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  // Generate days matrix
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const firstDayOfWeek = daysIntoWeek(new Date(currentYear, currentMonth, 1)); // blank days before the 1st

  const daysArray: (number | null)[] = [];
  for (let i = 0; i < firstDayOfWeek; i++) {
    daysArray.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    daysArray.push(d);
  }

  const formatDateStr = (year: number, month: number, day: number) => {
    const mm = String(month + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return `${year}-${mm}-${dd}`;
  };

  const handleSelectDay = (day: number) => {
    const formatted = formatDateStr(currentYear, currentMonth, day);
    setTempDate(formatted);
  };

  const handleApplyPreset = (daysFromNow: number) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    setCurrentYear(d.getFullYear());
    setCurrentMonth(d.getMonth());
    setTempDate(formatDateStr(d.getFullYear(), d.getMonth(), d.getDate()));
  };

  const handleSave = () => {
    if (tempDate) {
      onSelectDeadline(tempDate, tempTime, tempReminder);
      if (onClose) onClose();
    }
  };

  const todayStr = formatDateStr(now.getFullYear(), now.getMonth(), now.getDate());

  return (
    <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-2xl shadow-2xl p-3.5 sm:p-4 w-72 sm:w-80 max-w-[calc(100vw-2rem)] text-stone-900 dark:text-stone-100 select-none animate-fadeIn">
      {/* Calendar Header */}
      <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-800">
        <div className="flex items-center gap-1.5 font-bold text-sm text-stone-900 dark:text-stone-100">
          <CalendarIcon className="w-4 h-4 text-stone-700 dark:text-stone-300" />
          <span>
            {monthNames[currentMonth]} {currentYear}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="p-1 rounded-lg text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            title="Previous month"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleNextMonth}
            className="p-1 rounded-lg text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            title="Next month"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick Presets */}
      <div className="flex items-center gap-1 py-2 overflow-x-auto text-[11px] font-medium border-b border-stone-100 dark:border-stone-800">
        <button
          type="button"
          onClick={() => {
            onClearDeadline();
            if (onClose) onClose();
          }}
          className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-stone-600 dark:text-stone-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors whitespace-nowrap font-medium flex items-center gap-1 border border-transparent hover:border-rose-200 dark:hover:border-rose-800"
          title="Do not set a deadline"
        >
          <X className="w-3 h-3" />
          <span>No Deadline</span>
        </button>
        <button
          type="button"
          onClick={() => handleApplyPreset(0)}
          className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 transition-colors whitespace-nowrap"
        >
          Today
        </button>
        <button
          type="button"
          onClick={() => handleApplyPreset(1)}
          className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 transition-colors whitespace-nowrap"
        >
          Tomorrow
        </button>
        <button
          type="button"
          onClick={() => handleApplyPreset(3)}
          className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 transition-colors whitespace-nowrap"
        >
          +3 Days
        </button>
        <button
          type="button"
          onClick={() => handleApplyPreset(7)}
          className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 transition-colors whitespace-nowrap"
        >
          +1 Week
        </button>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-stone-400 dark:text-stone-500 py-1.5">
        {weekdayNames('short').map((d) => (
          <span key={d}>{d.slice(0, 2)}</span>
        ))}
      </div>

      {/* Days grid */}
      <div className="grid grid-cols-7 gap-1 text-xs">
        {daysArray.map((day, idx) => {
          if (day === null) {
            return <div key={`empty-${idx}`} className="h-8" />;
          }

          const dayStr = formatDateStr(currentYear, currentMonth, day);
          const isSelected = tempDate === dayStr;
          const isToday = todayStr === dayStr;

          return (
            <button
              key={`day-${day}`}
              type="button"
              onClick={() => handleSelectDay(day)}
              className={`relative h-8 rounded-lg flex items-center justify-center font-medium transition ${
                isSelected
                  ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-bold shadow-xs scale-105 ring-2 ring-stone-900 dark:ring-stone-100 ring-offset-1 dark:ring-offset-stone-900'
                  : 'hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300'
              }`}
            >
              <span>{day}</span>
              {isToday && !isSelected && (
                <span className="absolute bottom-1 w-1 h-1 rounded-full bg-amber-500" title="Today" />
              )}
            </button>
          );
        })}
      </div>

      {/* Time & Reminder Configuration */}
      <div className="mt-3 pt-3 border-t border-stone-100 dark:border-stone-800 space-y-2 text-xs">
        {/* Time input */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-stone-600 dark:text-stone-400 font-medium">
            <Clock className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500" />
            <span>Target Time</span>
          </div>
          <input
            aria-label="Target Time"
            type="time"
            value={tempTime}
            onChange={(e) => setTempTime(e.target.value)}
            className="px-2 py-1 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 font-medium focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600"
          />
        </div>

        {/* Due Date Reminder */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-stone-600 dark:text-stone-400 font-medium">
            <Bell className="w-3.5 h-3.5 text-amber-500" />
            <span>Reminder</span>
          </div>
          <select
            aria-label="Reminder"
            value={tempReminder}
            onChange={(e) => setTempReminder(e.target.value as ReminderTiming)}
            className="px-2 py-1 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 font-medium focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 max-w-[150px]"
          >
            {REMINDER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Footer Controls */}
      <div className="mt-3 pt-2.5 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            onClearDeadline();
            if (onClose) onClose();
          }}
          className="text-[11px] text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 font-semibold flex items-center gap-1 hover:underline"
          title="Clear or remove deadline (keep undetermined)"
        >
          <X className="w-3 h-3" />
          <span>Clear / Undetermined</span>
        </button>

        <div className="flex items-center gap-1.5">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 text-xs text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={!tempDate}
            onClick={handleSave}
            className="px-3 py-1 text-xs bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white disabled:opacity-40 text-white dark:text-stone-900 font-medium rounded-lg transition-colors flex items-center gap-1 shadow-2xs"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Set Deadline</span>
          </button>
        </div>
      </div>
    </div>
  );
};
