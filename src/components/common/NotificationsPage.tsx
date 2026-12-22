import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, AlertTriangle, RotateCw } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import {
  AppNotification,
  fetchNotifications,
  markNotificationsRead,
  toAppNotification,
  resolveAppLink,
} from '../../services/notificationsClient';

interface NotificationsPageProps {
  onNavigate?: (route: string) => void;
  /** Verified role, used only to pick the right page for a link. */
  role?: string;
}

/**
 * Full notifications page for every role. RLS limits rows to the user's own
 * and their role's rows in their tenant; new rows arrive over Realtime.
 */
const NotificationsPage: React.FC<NotificationsPageProps> = ({ onNavigate, role }) => {
  const [notices, setNotices] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (!isSupabaseConfigured()) {
      setError('Notifications are unavailable until the workspace is connected.');
      setLoading(false);
      return;
    }
    try {
      setNotices(await fetchNotifications(50));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // New rows without a reload (RLS applies to Realtime too).
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (!data.session || cancelled) return;
      channel = supabase
        .channel(`notifications-page-${data.session.user.id}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
          const row = toAppNotification(payload.new as Record<string, unknown>);
          setNotices((prev) => (prev.some((n) => n.id === row.id) ? prev : [row, ...prev].slice(0, 50)));
        })
        .subscribe();
    });

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  const unreadIds = notices.filter((n) => !n.is_read).map((n) => n.id);

  const markAllRead = async () => {
    setNotices((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await markNotificationsRead(unreadIds);
    } catch (err) {
      setError((err as Error).message);
      load();
    }
  };

  const open = async (n: AppNotification) => {
    if (!n.is_read) {
      setNotices((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      markNotificationsRead([n.id]).catch(() => load());
    }
    const link = resolveAppLink(n.link, role);
    if (link && onNavigate) onNavigate(link);
  };

  return (
    <div className="space-y-6 font-mono text-xs">
      <div className="rounded-2xl p-6 bg-gradient-to-r from-[#1E1E1E] via-[#352008] to-[#1E1E1E] border border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#D4A017] text-[#111111] uppercase tracking-wider">
              Notification Stream
            </span>
            <span className="text-xs text-[#D4A017]">{unreadIds.length} unread</span>
          </div>
          <h1 className="font-cinzel text-xl sm:text-2xl md:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FFF8E7] via-[#F5C542] to-[#D4A017] mt-1">
            Notifications & Alerts
          </h1>
          <p className="text-xs text-[#FFF8E7]/80 max-w-2xl mt-1">
            Alerts, ticket updates, reports and verification requests for you and your role.
          </p>
        </div>

        <button
          type="button"
          onClick={markAllRead}
          disabled={unreadIds.length === 0}
          className="px-4 py-2 rounded-xl bg-[#141414] hover:bg-[#301B05] text-[#D4A017] hover:text-[#FFF8E7] border border-[#D4A017]/30 text-xs font-bold transition-all disabled:opacity-40"
        >
          Mark All As Read
        </button>
      </div>

      {error && (
        <div className="rounded-xl p-3.5 bg-[#2D0A0A] border border-[#EF4444]/60 text-[#FCA5A5] flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-[#D4A017] p-6">
          <RotateCw size={16} className="animate-spin" /> Loading notifications…
        </div>
      )}

      {!loading && !error && notices.length === 0 && (
        <div className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-8 text-center text-[#9CA3AF]">
          <Bell size={22} className="mx-auto mb-2 text-[#D4A017]" />
          You have no notifications yet.
        </div>
      )}

      <div className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 shadow-lg space-y-3">
        {notices.map((n) => (
          <button
            type="button"
            key={n.id}
            onClick={() => open(n)}
            className={`w-full text-left p-4 rounded-xl border transition-all ${
              n.is_read
                ? 'bg-[#141414] border-[#D4A017]/20 opacity-80'
                : n.severity === 'RED'
                ? 'bg-gradient-to-br from-[#2D0A0A]/80 to-[#141414] border-[#EF4444]/70 shadow-md'
                : 'bg-gradient-to-br from-[#301B05]/60 to-[#141414] border-[#F5C542]/50 shadow-md'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {!n.is_read && (
                  <span
                    className={`w-2 h-2 rounded-full ${n.severity === 'RED' ? 'bg-[#EF4444] animate-pulse' : 'bg-[#F5C542]'}`}
                  />
                )}
                {n.severity === 'SUCCESS' ? (
                  <CheckCircle2 size={14} className="text-emerald-300" />
                ) : n.severity === 'RED' ? (
                  <AlertTriangle size={14} className={`text-[#F87171] ${n.is_read ? '' : 'animate-pulse'}`} />
                ) : n.severity === 'ORANGE' ? (
                  <AlertTriangle size={14} className="text-[#FB923C]" />
                ) : null}
                <span className={`font-bold text-sm ${n.severity === 'RED' ? 'text-[#FCA5A5]' : 'text-[#FFF8E7]'}`}>{n.title}</span>
              </div>
              <span className="text-[10px] text-[#6B7280]">{new Date(n.created_at).toLocaleString()}</span>
            </div>
            {n.body && <p className="text-[11px] text-[#FAF7F0]/80 mt-1 pl-4">{n.body}</p>}
          </button>
        ))}
      </div>
    </div>
  );
};

export default NotificationsPage;
