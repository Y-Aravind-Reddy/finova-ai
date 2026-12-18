import { supabase } from '../lib/supabase';

export type NotificationSeverity = 'RED' | 'ORANGE' | 'NORMAL' | 'SUCCESS';

export interface AppNotification {
  id: string;
  severity: NotificationSeverity;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

/** Columns the browser may read. Email columns are server-only. */
export const NOTIFICATION_COLUMNS = 'id, severity, title, body, link, is_read, created_at';

/**
 * Notification links are app paths written by the database. Only same-origin
 * paths are followed, so a stored link can never send the user off-site.
 */
export function safeAppLink(link: string | null | undefined): string | null {
  if (!link || typeof link !== 'string') return null;
  if (!link.startsWith('/') || link.startsWith('//')) return null;
  return link;
}

/**
 * The database links daily reports to /admin/reports for both ADMIN and
 * FINANCE_ANALYST, but finance analysts cannot open admin pages; send them to
 * the finance reports page, which shows the same daily reports.
 */
export function resolveAppLink(link: string | null | undefined, role?: string): string | null {
  const safe = safeAppLink(link);
  if (safe === '/admin/reports' && role === 'FINANCE_ANALYST') return '/finance/reports';
  return safe;
}

export async function fetchNotifications(limit = 30): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data || []) as AppNotification[];
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .in('id', ids);
  if (error) throw new Error(error.message);
}
