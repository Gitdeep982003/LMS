import { FollowUp, FollowUpStatus } from '@/types';

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthKey(date: Date = new Date()): string {
  return getLocalDateString(date).slice(0, 7);
}

export const FOLLOWUP_TIME_SLOTS = [
  '10:00 AM',
  '11:00 AM',
  '11:30 AM',
  '02:00 PM',
  '03:30 PM',
  '05:00 PM',
  '06:30 PM',
] as const;

export function isFollowUpOpen(followUp: Pick<FollowUp, 'status'>): boolean {
  return followUp.status !== 'Completed' && followUp.status !== 'Cancelled';
}

/**
 * Computes effective display status in local timezone (Pending tasks past due date show as Overdue).
 */
export function getEffectiveFollowUpStatus(
  followUp: Pick<FollowUp, 'status' | 'scheduledDate'>,
  todayStr: string = getLocalDateString()
): FollowUpStatus {
  if (followUp.status === 'Completed' || followUp.status === 'Cancelled') {
    return followUp.status;
  }
  if (followUp.scheduledDate && followUp.scheduledDate < todayStr) {
    return 'Overdue';
  }
  return 'Pending';
}

export function isFollowUpDueToday(
  followUp: Pick<FollowUp, 'status' | 'scheduledDate'>,
  todayStr: string = getLocalDateString()
): boolean {
  return isFollowUpOpen(followUp) && followUp.scheduledDate === todayStr;
}

export function isFollowUpOverdue(
  followUp: Pick<FollowUp, 'status' | 'scheduledDate'>,
  todayStr: string = getLocalDateString()
): boolean {
  return (
    isFollowUpOpen(followUp) &&
    (followUp.status === 'Overdue' || followUp.scheduledDate < todayStr)
  );
}

export function isFollowUpUpcoming(
  followUp: Pick<FollowUp, 'status' | 'scheduledDate'>,
  todayStr: string = getLocalDateString()
): boolean {
  return (
    isFollowUpOpen(followUp) &&
    followUp.status !== 'Overdue' &&
    followUp.scheduledDate > todayStr
  );
}
