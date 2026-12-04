import { AlertTriangle, CalendarClock, CalendarX2, MessageSquareReply } from 'lucide-react';

/**
 * Event appearance. Colour is never the only cue: each kind has its own icon
 * and a text label (legend, preview titles and screen-reader text).
 * Previews are thin coloured rules with ink text, not filled badges.
 *   Application deadline  orange, calendar-clock icon
 *   Follow-up             blue, reply icon
 *   Overdue follow-up     red, warning icon
 *   Expired deadline      gray, crossed-calendar icon, struck-through name
 */
export const EVENT_KINDS = {
  deadline: { label: 'Application deadline', icon: CalendarClock, chip: 'border-orange-500 text-ink', icon_: 'text-orange-600', dot: 'bg-orange-500' },
  followUp: { label: 'Follow-up', icon: MessageSquareReply, chip: 'border-blue-600 text-ink', icon_: 'text-blue-600', dot: 'bg-blue-600' },
  overdueFollowUp: { label: 'Overdue follow-up', icon: AlertTriangle, chip: 'border-red-600 text-red-800', icon_: 'text-red-600', dot: 'bg-red-600' },
  expiredDeadline: { label: 'Expired deadline', icon: CalendarX2, chip: 'border-gray-300 text-ink-muted line-through decoration-gray-400', icon_: 'text-gray-400', dot: 'bg-gray-400' },
};

export function eventKind(event) {
  if (event.type === 'deadline') return event.bucket === 'expired' ? 'expiredDeadline' : 'deadline';
  return event.bucket === 'overdue' ? 'overdueFollowUp' : 'followUp';
}
