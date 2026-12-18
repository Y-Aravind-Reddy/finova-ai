import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, AlertTriangle, RotateCw } from 'lucide-react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  AppNotification,
  fetchNotifications,
  markNotificationsRead,
  safeAppLink,
} from '../../services/notificationsClient';

interface CustomerNotificationsPageProps {
  onNavigate?: (route: string) => void;
}

/** Customers see only their own notifications; RLS enforces this in the database. */
const CustomerNotificationsPage: React.FC<CustomerNotificationsPageProps> = ({ onNavigate }) => {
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
    const link = safeAppLink(n.link);
    if (link && onNavigate) onNavigate(link);
  };

  return (
    <div className="space-y-6 font-mono text-xs">
      <div className="rounded-2xl p-6 bg-gradient-to-r from-[#1E1E1E] via-[#352008] to-[#1E1E1E] border border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#D4A017] text-[#111111] uppercase tracking-wider">
              Security Stream
            </span>
            <span className="text-xs text-[#D4A017]">{unreadIds.length} unread</span>
          </div>
          <h1 className="font-cinzel text-xl sm:text-2xl md:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FFF8E7] via-[#F5C542] to-[#D4A017] mt-1">
            Notifications & Alerts
          </h1>
          <p className="text-xs text-[#FFF8E7]/80 max-w-2xl mt-1">
            Account updates, support ticket progress and verification requests.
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
                : 'bg-gradient-to-br from-[#301B05]/60 to-[#141414] border-[#F5C542]/50 shadow-md'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {!n.is_read && <span className="w-2 h-2 rounded-full bg-[#F5C542] animate-pulse" />}
                {n.severity === 'SUCCESS' ? (
                  <CheckCircle2 size={14} className="text-emerald-300" />
                ) : n.severity === 'RED' || n.severity === 'ORANGE' ? (
                  <AlertTriangle size={14} className="text-[#FB923C]" />
                ) : null}
                <span className="font-bold text-[#FFF8E7] text-sm">{n.title}</span>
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

export default CustomerNotificationsPage;
