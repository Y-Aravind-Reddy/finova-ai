import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, AlertTriangle, Info, CheckCircle2 } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import {
  AppNotification,
  fetchNotifications,
  markNotificationsRead,
  toAppNotification,
  resolveAppLink,
} from '../../services/notificationsClient';

interface NotificationBellProps {
  onNavigate: (route: string) => void;
  /** Verified role, used only to pick the right page for a link. */
  role?: string;
  /** The full notifications page for this role. */
  allRoute?: string;
}

const SEVERITY_STYLE: Record<AppNotification['severity'], string> = {
  RED: 'text-[#F87171]',
  ORANGE: 'text-[#FB923C]',
  NORMAL: 'text-[#E6C78B]',
  SUCCESS: 'text-emerald-300',
};

const SeverityIcon: React.FC<{ severity: AppNotification['severity'] }> = ({ severity }) => {
  if (severity === 'RED' || severity === 'ORANGE') return <AlertTriangle size={14} className={SEVERITY_STYLE[severity]} />;
  if (severity === 'SUCCESS') return <CheckCircle2 size={14} className={SEVERITY_STYLE[severity]} />;
  return <Info size={14} className={SEVERITY_STYLE[severity]} />;
};

/**
 * Top-bar notification bell. Loads the latest rows from `notifications` (RLS
 * limits them to the user and their role in their tenant) and listens for new
 * rows over Supabase Realtime, so new alerts appear without a reload.
 */
const NotificationBell: React.FC<NotificationBellProps> = ({ onNavigate, role, allRoute }) => {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const unread = items.filter((n) => !n.is_read);
  const hasUnreadRed = unread.some((n) => n.severity === 'RED');

  const refresh = useCallback(async () => {
    try {
      setItems(await fetchNotifications());
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;

    const start = async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session || cancelled) return;
      await refresh();
      if (cancelled) return;

      channel = supabase
        .channel(`notifications-bell-${data.session.user.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications' },
          (payload) => {
            const row = toAppNotification(payload.new as Record<string, unknown>);
            setItems((prev) => {
              if (prev.some((n) => n.id === row.id)) return prev;
              return [row, ...prev].slice(0, 30);
            });
          }
        )
        .subscribe();
    };

    start();
    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [refresh]);

  // Close the panel on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const markAllRead = async () => {
    const ids = unread.map((n) => n.id);
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await markNotificationsRead(ids);
    } catch (err) {
      setLoadError((err as Error).message);
      refresh();
    }
  };

  const openItem = async (n: AppNotification) => {
    if (!n.is_read) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      markNotificationsRead([n.id]).catch(() => refresh());
    }
    const link = resolveAppLink(n.link, role);
    setOpen(false);
    if (link) onNavigate(link);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications${unread.length ? `, ${unread.length} unread` : ''}`}
        className={`relative flex items-center justify-center w-10 h-10 rounded-xl bg-[#121212] border text-[#D4A017] hover:text-[#F5C542] transition-colors ${
          hasUnreadRed ? 'border-[#EF4444]' : 'border-[#3A3A3A]'
        }`}
      >
        <Bell size={17} className={hasUnreadRed ? 'animate-pulse text-[#F87171]' : ''} />
        {unread.length > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center text-white ${
              hasUnreadRed ? 'bg-[#EF4444] animate-pulse' : 'bg-[#D4A017] text-[#111111]'
            }`}
          >
            {unread.length > 99 ? '99+' : unread.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[340px] max-w-[90vw] z-50 rounded-2xl bg-[#1E1E1E] border border-[#D4A017]/40 shadow-[0_16px_40px_rgba(0,0,0,0.7)] font-mono text-xs overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#3A3A3A]">
            <span className="font-bold text-[#F5C542]">Notifications</span>
            <button
              type="button"
              onClick={markAllRead}
              disabled={unread.length === 0}
              className="flex items-center gap-1 text-[#9CA3AF] hover:text-[#FFF8E7] disabled:opacity-40"
            >
              <CheckCheck size={13} /> Mark all read
            </button>
          </div>

          <div className="max-h-[360px] overflow-y-auto divide-y divide-[#2E2E2E]">
            {loadError && <p className="px-4 py-3 text-[#FCA5A5]">{loadError}</p>}
            {!loadError && items.length === 0 && (
              <p className="px-4 py-6 text-center text-[#9CA3AF]">No notifications yet.</p>
            )}
            {items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => openItem(n)}
                className={`w-full text-left px-4 py-3 flex gap-3 hover:bg-[#301B05]/40 transition-colors ${
                  n.is_read ? 'opacity-70' : ''
                }`}
              >
                <span className="mt-0.5 shrink-0">
                  <SeverityIcon severity={n.severity} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2">
                    {!n.is_read && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          n.severity === 'RED' ? 'bg-[#EF4444] animate-pulse' : 'bg-[#F5C542]'
                        }`}
                      />
                    )}
                    <span className={`font-bold truncate ${n.severity === 'RED' ? 'text-[#FCA5A5]' : 'text-[#FFF8E7]'}`}>
                      {n.title}
                    </span>
                  </span>
                  {n.body && <span className="block text-[11px] text-[#FAF7F0]/75 mt-0.5 line-clamp-2">{n.body}</span>}
                  <span className="block text-[10px] text-[#6B7280] mt-1">
                    {new Date(n.created_at).toLocaleString()}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {allRoute && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNavigate(allRoute);
              }}
              className="w-full px-4 py-2.5 border-t border-[#3A3A3A] text-center font-bold text-[#D4A017] hover:text-[#F5C542] hover:bg-[#301B05]/40"
            >
              View all notifications
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
