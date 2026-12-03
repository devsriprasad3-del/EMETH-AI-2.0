import { useEffect, useMemo, useState } from 'react';
import { Bell, Calendar as CalendarIcon, CheckCircle2, Circle, MapPin, Plus } from 'lucide-react';
import { api } from '../../api';
import type { CalendarEventRecord, ReminderRecord } from '../../types';

interface CalendarTabProps {
  onStateChange: () => void;
}

export function CalendarTab({ onStateChange }: CalendarTabProps) {
  const [events, setEvents] = useState<CalendarEventRecord[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState('2026-11-28');
  const [eventTime, setEventTime] = useState('10:00');
  const [durationMins, setDurationMins] = useState(30);
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadCalendar();
  }, []);

  async function loadCalendar() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCalendar();
      setEvents(res.events);
      setReminders(res.reminders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load calendar');
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleReminder(rem: ReminderRecord) {
    const nextStatus = rem.status === 'active' ? 'completed' : 'active';
    try {
      const res = await api.toggleReminder(rem.id, nextStatus);
      setReminders((prev) => prev.map((r) => (r.id === rem.id ? res.reminder : r)));
      onStateChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update reminder');
    }
  }

  async function handleAddEvent(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await api.addCalendarEvent({
        title,
        event_date: eventDate,
        event_time: eventTime,
        duration_mins: Number(durationMins),
        location,
        notes,
      });
      setEvents((prev) =>
        [...prev, res.event].sort((a, b) =>
          a.event_date.localeCompare(b.event_date) || a.event_time.localeCompare(b.event_time),
        ),
      );
      setShowAdd(false);
      setTitle('');
      setLocation('');
      setNotes('');
      onStateChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event');
    } finally {
      setSaving(false);
    }
  }

  const uniqueDates = useMemo(
    () => Array.from(new Set(events.map((e) => e.event_date))).sort(),
    [events],
  );

  const groupedEvents = useMemo(() => {
    const filtered =
      selectedDate === 'all' ? events : events.filter((e) => e.event_date === selectedDate);
    const map = new Map<string, CalendarEventRecord[]>();
    for (const ev of filtered) {
      const list = map.get(ev.event_date) ?? [];
      list.push(ev);
      map.set(ev.event_date, list);
    }
    return Array.from(map.entries());
  }, [events, selectedDate]);

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Calendar & Active Reminders</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Appointments grouped by date alongside automated 7-day refund follow-ups and action reminders.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New Appointment
        </button>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-300 bg-red-950/40 border border-red-500/30 rounded-lg">
          {error}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAddEvent}
          className="p-5 bg-[#121A2B] border border-white/[0.1] rounded-xl space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-100">Add Calendar Appointment</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Appointment title"
              className="md:col-span-2 px-3 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100"
            />
            <input
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="px-3 py-2 text-sm font-mono bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100"
            />
            <input
              type="time"
              required
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              className="px-3 py-2 text-sm font-mono bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="number"
              min={5}
              max={480}
              value={durationMins}
              onChange={(e) => setDurationMins(Number(e.target.value))}
              placeholder="Duration (mins)"
              className="px-3 py-2 text-sm font-mono bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100"
            />
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location or video link"
              className="px-3 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes"
              className="px-3 py-2 text-sm bg-[#0B111E] border border-white/[0.1] rounded-lg text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3.5 py-2 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Appointment'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <CalendarIcon className="w-4 h-4 text-blue-400" />
              Appointments by Date
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#121A2B] border border-white/[0.08] rounded-lg">
              <button
                type="button"
                onClick={() => setSelectedDate('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  selectedDate === 'all' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All Dates
              </button>
              {uniqueDates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDate(d)}
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors cursor-pointer ${
                    selectedDate === d ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {d.slice(5)}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="h-48 rounded-xl bg-[#121A2B] border border-white/[0.06] animate-pulse" />
          ) : groupedEvents.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400 bg-[#121A2B] border border-white/[0.08] rounded-xl">
              No appointments scheduled.
            </div>
          ) : (
            <div className="space-y-4">
              {groupedEvents.map(([date, dayEvents]) => (
                <div
                  key={date}
                  className="rounded-xl bg-[#121A2B] border border-white/[0.08] overflow-hidden"
                >
                  <div className="px-4 py-2.5 bg-white/[0.02] border-b border-white/[0.06] flex items-center justify-between">
                    <span className="font-mono tabular-nums text-xs font-semibold text-slate-200">
                      {date}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {dayEvents.length} event{dayEvents.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {dayEvents.map((ev) => (
                      <div key={ev.id} className="p-4 flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="text-sm font-medium text-slate-100">{ev.title}</div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            {ev.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {ev.location}
                              </span>
                            )}
                            {ev.notes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{ev.notes}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-xs font-medium text-blue-300">
                            {ev.event_time}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {ev.duration_mins} min
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <Bell className="w-4 h-4 text-amber-400" />
              Active Reminders
            </div>
            <span className="text-xs text-slate-400 tabular-nums">
              {reminders.filter((r) => r.status === 'active').length} active
            </span>
          </div>

          <div className="rounded-xl bg-[#121A2B] border border-white/[0.08] divide-y divide-white/[0.06]">
            {loading ? (
              <div className="p-4 h-36 animate-pulse" />
            ) : reminders.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No reminders recorded yet. Triage refund emails in Inbox to auto-generate 7-day follow-ups.
              </div>
            ) : (
              reminders.map((rem) => {
                const isDone = rem.status === 'completed';
                return (
                  <div key={rem.id} className="p-4 flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleReminder(rem)}
                      className="mt-0.5 text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
                      aria-label={isDone ? 'Mark reminder active' : 'Mark reminder completed'}
                    >
                      {isDone ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Circle className="w-4 h-4" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div
                        className={`text-sm font-medium ${
                          isDone ? 'line-through text-slate-500' : 'text-slate-100'
                        }`}
                      >
                        {rem.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono tabular-nums text-amber-300">
                          Due {rem.due_date}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{rem.category}</span>
                        {rem.source_email_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-500">
                              Email #{rem.source_email_id}
                            </span>
                          </>
                        )}
                      </div>
                      {rem.notes && <p className="text-xs text-slate-400">{rem.notes}</p>}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
