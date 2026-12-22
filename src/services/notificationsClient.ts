import { supabase } from '../lib/supabase';
import type { UserRole } from '../data/finovaDatasets';
import { ROLE_DEFAULT_ROUTES, ROUTES, isRouteAllowed } from '../routes/routesConfig';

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

const ROLE_PREFIX: Record<UserRole, string> = {
  SUPER_ADMIN: '/super-admin',
  ADMIN: '/admin',
  FINANCE_ANALYST: '/finance',
  SUPPORT_EXECUTIVE: '/support',
  CUSTOMER: '/customer',
};

/** Pages that exist under another name for some roles. */
const LINK_ALIASES: Record<string, string> = {
  '/finance/fraud-aml': '/finance/fraud-detection',
};

/**
 * Turns a stored notification link into a page the user's role can open
 * (STEP8 section 4: every link must exist or go to the nearest page).
 *   1. A link the role may open is used as is.
 *   2. Otherwise the same page under the role's own prefix, if it exists
 *      (e.g. /admin/reports -> /finance/reports for a finance analyst).
 *   3. Otherwise the role's dashboard.
 * The role is only used to pick a page; access is still enforced by RLS.
 */
export function resolveAppLink(link: string | null | undefined, role?: string): string | null {
  const safe = safeAppLink(link);
  if (!safe) return null;
  const path = safe.split(/[?#]/)[0];
  const userRole = role as UserRole | undefined;
  if (!userRole || !(userRole in ROLE_PREFIX)) return safe;

  if (ROUTES[path] && isRouteAllowed(path, userRole)) return safe;

  const page = path.replace(/^\/[^/]+/, '');
  let candidate = `${ROLE_PREFIX[userRole]}${page}`;
  candidate = LINK_ALIASES[candidate] || candidate;
  if (ROUTES[candidate] && isRouteAllowed(candidate, userRole)) return candidate;

  return ROLE_DEFAULT_ROUTES[userRole];
}

/**
 * Copies only the display fields from a Realtime row, so nothing else the
 * row carries is ever kept in page state.
 */
export function toAppNotification(row: Record<string, unknown>): AppNotification {
  return {
    id: String(row.id),
    severity: (row.severity as NotificationSeverity) || 'NORMAL',
    title: typeof row.title === 'string' ? row.title : '',
    body: typeof row.body === 'string' ? row.body : '',
    link: typeof row.link === 'string' ? row.link : null,
    is_read: row.is_read === true,
    created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  };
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
