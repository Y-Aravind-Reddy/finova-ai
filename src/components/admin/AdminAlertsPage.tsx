import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, RotateCw, AlertTriangle, CheckCircle2, ShieldAlert, Filter } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { UserAccount } from '../../data/finovaDatasets';

interface AdminAlertsPageProps {
  currentUser: UserAccount;
  onNavigate?: (route: string) => void;
}

type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'CLOSED';
type AlertSeverity = 'RED' | 'ORANGE' | 'NORMAL';

interface AlertRow {
  id: string;
  rule_code: string;
  severity: AlertSeverity;
  status: AlertStatus;
  customer_user_id: string | null;
  transaction_id: string | null;
  ticket_id: string | null;
  details: Record<string, unknown> | null;
  ai_explanation: string | null;
  created_at: string;
  alert_date: string;
  escalated_at: string | null;
  acknowledged_at: string | null;
}

const ALERT_COLUMNS =
  'id, rule_code, severity, status, customer_user_id, transaction_id, ticket_id, details, ai_explanation, created_at, alert_date, escalated_at, acknowledged_at';

const SEVERITY_CLASS: Record<AlertSeverity, string> = {
  RED: 'bg-[#2D0A0A] border-[#EF4444]/70 text-[#FCA5A5]',
  ORANGE: 'bg-[#301B05] border-[#FB923C]/60 text-[#FDBA74]',
  NORMAL: 'bg-[#141414] border-[#D4A017]/40 text-[#E6C78B]',
};

const RULE_LABEL: Record<string, string> = {
  COUNT_LIMIT: 'Transaction count limit',
  AMOUNT_LIMIT: 'Daily amount limit',
  BURST: 'Transaction burst',
  LARGE_TXN: 'Large transaction',
  KYC_MISSING: 'KYC missing',
  EMERGENCY_TICKET: 'Emergency ticket',
};

const AdminAlertsPage: React.FC<AdminAlertsPageProps> = ({ currentUser, onNavigate }) => {
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | AlertStatus>('OPEN');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | AlertSeverity>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (!isSupabaseConfigured()) {
      setError('Supabase is not configured, so alerts cannot be loaded.');
      setLoading(false);
      return;
    }
    const { data, error: loadErr } = await supabase
      .from('alerts')
      .select(ALERT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(200);

    if (loadErr) {
      setError(loadErr.message);
      setLoading(false);
      return;
    }

    const rows = (data || []) as AlertRow[];
    setAlerts(rows);

    const customerIds = [...new Set(rows.map((r) => r.customer_user_id).filter((id): id is string => !!id))];
    if (customerIds.length > 0) {
      const { data: people } = await supabase.from('profiles').select('id, name').in('id', customerIds);
      setNames(Object.fromEntries((people || []).map((p: { id: string; name: string }) => [p.id, p.name])));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(
    () =>
      alerts.filter(
        (a) =>
          (statusFilter === 'ALL' || a.status === statusFilter) &&
          (severityFilter === 'ALL' || a.severity === severityFilter)
      ),
    [alerts, statusFilter, severityFilter]
  );

  const counts = useMemo(
    () => ({
      open: alerts.filter((a) => a.status === 'OPEN').length,
      red: alerts.filter((a) => a.severity === 'RED' && a.status !== 'CLOSED').length,
    }),
    [alerts]
  );

  /** Only `status` is writable; the database stamps acknowledged_at / acknowledged_by. */
  const setStatus = async (alert: AlertRow, status: AlertStatus) => {
    setBusyId(alert.id);
    setError(null);
    const { data, error: updErr } = await supabase
      .from('alerts')
      .update({ status })
      .eq('id', alert.id)
      .select(ALERT_COLUMNS)
      .single();
    if (updErr) {
      setError(updErr.message);
    } else if (data) {
      setAlerts((prev) => prev.map((a) => (a.id === alert.id ? (data as AlertRow) : a)));
    }
    setBusyId(null);
  };

  const describe = (a: AlertRow): string => {
    const d = a.details || {};
    const parts: string[] = [];
    if (typeof d.count === 'number') parts.push(`${d.count} transactions`);
    if (typeof d.amount_inr === 'number') parts.push(`INR ${Number(d.amount_inr).toLocaleString('en-IN')}`);
    if (typeof d.reason === 'string') parts.push(d.reason);
    if (a.transaction_id) parts.push(`txn ${a.transaction_id}`);
    if (a.ticket_id) parts.push(`ticket ${a.ticket_id}`);
    return parts.join(' · ') || 'No additional details';
  };

  return (
    <div className="space-y-6 font-mono text-xs">
      <div className="rounded-2xl p-6 bg-gradient-to-r from-[#1E1E1E] via-[#352008] to-[#1E1E1E] border border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#D4A017]">
            <Bell size={16} />
            <span className="font-bold text-[#F5C542]">{currentUser.tenantName || currentUser.tenantId || 'Workspace'}</span>
          </div>
          <h1 className="font-cinzel text-xl sm:text-2xl md:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FFF8E7] via-[#F5C542] to-[#D4A017] mt-1">
            Alerts
          </h1>
          <p className="text-[#FFF8E7]/80 max-w-2xl mt-1">
            Rule hits raised by the platform. Acknowledge an alert once it has been reviewed, then close it when the case is done.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="px-3 py-1.5 rounded-xl bg-[#121212] border border-[#3A3A3A] text-[#FAF7F0]">Open: <strong>{counts.open}</strong></span>
          <span className={`px-3 py-1.5 rounded-xl border ${counts.red ? 'bg-[#2D0A0A] border-[#EF4444]/60 text-[#FCA5A5]' : 'bg-[#121212] border-[#3A3A3A] text-[#FAF7F0]'}`}>
            Red active: <strong>{counts.red}</strong>
          </span>
          <button
            type="button"
            onClick={load}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#141414] border border-[#D4A017]/30 text-[#D4A017] hover:text-[#F5C542]"
          >
            <RotateCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-4">
        <Filter size={14} className="text-[#D4A017]" />
        <label className="flex items-center gap-2 text-[#9CA3AF]">
          Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AlertStatus)} className="bg-[#111111] border border-[#D4A017]/40 rounded-lg px-2 py-1.5 text-[#FAF7F0]">
            <option value="ALL">All</option>
            <option value="OPEN">Open</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="CLOSED">Closed</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-[#9CA3AF]">
          Severity
          <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value as 'ALL' | AlertSeverity)} className="bg-[#111111] border border-[#D4A017]/40 rounded-lg px-2 py-1.5 text-[#FAF7F0]">
            <option value="ALL">All</option>
            <option value="RED">Red</option>
            <option value="ORANGE">Orange</option>
            <option value="NORMAL">Normal</option>
          </select>
        </label>
        <span className="ml-auto text-[#6B7280]">{visible.length} shown</span>
      </div>

      {error && (
        <div className="rounded-xl p-3.5 bg-[#2D0A0A] border border-[#EF4444]/60 text-[#FCA5A5] flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-[#D4A017] p-6">
          <RotateCw size={16} className="animate-spin" /> Loading alerts…
        </div>
      )}

      {!loading && visible.length === 0 && (
        <div className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-8 text-center text-[#9CA3AF]">
          <CheckCircle2 size={22} className="mx-auto mb-2 text-emerald-400" />
          No alerts match these filters.
        </div>
      )}

      <div className="space-y-3">
        {visible.map((a) => (
          <article key={a.id} className={`rounded-2xl border p-4 space-y-3 ${SEVERITY_CLASS[a.severity]}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#111111]/60 font-bold uppercase tracking-wider text-[10px]">{a.severity}</span>
                <span className="font-bold text-[#FFF8E7]">{RULE_LABEL[a.rule_code] || a.rule_code}</span>
                {a.escalated_at && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EF4444]/20 text-[#FCA5A5] text-[10px]">
                    <ShieldAlert size={11} /> Escalated
                  </span>
                )}
              </div>
              <span className="text-[10px] text-[#9CA3AF]">
                {new Date(a.created_at).toLocaleString()} · status {a.status}
              </span>
            </div>

            <p className="text-[11px] text-[#FAF7F0]/85">
              Customer: <span className="text-[#FFF8E7]">{a.customer_user_id ? names[a.customer_user_id] || a.customer_user_id.slice(0, 8) : '—'}</span>
              {' · '}
              {describe(a)}
            </p>

            <div className="rounded-xl bg-[#111111]/50 border border-[#3A3A3A] p-3 text-[11px]">
              <span className="font-bold text-[#E6C78B]">AI explanation: </span>
              <span className="text-[#FAF7F0]/85">{a.ai_explanation || 'Explanation pending'}</span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {onNavigate && a.severity !== 'NORMAL' && (
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/case-management')}
                  className="px-3 py-1.5 rounded-lg bg-[#141414] border border-[#D4A017]/30 text-[#D4A017] hover:text-[#F5C542]"
                >
                  Open case management
                </button>
              )}
              {a.status === 'OPEN' && (
                <button
                  type="button"
                  disabled={busyId === a.id}
                  onClick={() => setStatus(a, 'ACKNOWLEDGED')}
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#D4A017] to-[#F5C542] text-[#111111] font-bold disabled:opacity-40"
                >
                  Acknowledge
                </button>
              )}
              {a.status !== 'CLOSED' && (
                <button
                  type="button"
                  disabled={busyId === a.id}
                  onClick={() => setStatus(a, 'CLOSED')}
                  className="px-3 py-1.5 rounded-lg bg-[#141414] border border-[#3A3A3A] text-[#FAF7F0] hover:border-[#D4A017] disabled:opacity-40"
                >
                  Close
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};

export default AdminAlertsPage;
