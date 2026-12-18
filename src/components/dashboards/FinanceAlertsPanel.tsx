import React, { useEffect, useState } from 'react';
import { Bell, RotateCw, AlertTriangle } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

/** Only the columns a finance analyst needs. RLS limits rows to transaction rules. */
interface FinanceAlertRow {
  id: string;
  rule_code: string;
  severity: 'RED' | 'ORANGE' | 'NORMAL';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'CLOSED';
  ai_explanation: string | null;
  created_at: string;
}

const RULE_LABEL: Record<string, string> = {
  COUNT_LIMIT: 'Transaction count limit',
  AMOUNT_LIMIT: 'Daily amount limit',
  BURST: 'Transaction burst',
  LARGE_TXN: 'Large transaction',
};

const SEVERITY_CLASS: Record<FinanceAlertRow['severity'], string> = {
  RED: 'text-[#FCA5A5] border-[#EF4444]/60',
  ORANGE: 'text-[#FDBA74] border-[#FB923C]/50',
  NORMAL: 'text-[#E6C78B] border-[#D4A017]/40',
};

/** Recent transaction alerts with their AI explanation (the explanation is text only, never a rule). */
const FinanceAlertsPanel: React.FC = () => {
  const [rows, setRows] = useState<FinanceAlertRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    if (!isSupabaseConfigured()) {
      setRows([]);
      setLoading(false);
      return;
    }
    const { data, error: loadErr } = await supabase
      .from('alerts')
      .select('id, rule_code, severity, status, ai_explanation, created_at')
      .neq('status', 'CLOSED')
      .order('created_at', { ascending: false })
      .limit(8);
    if (loadErr) setError(loadErr.message);
    setRows((data || []) as FinanceAlertRow[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <section className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 shadow-lg space-y-4 font-mono text-xs">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[#D4A017] font-bold">
          <Bell size={16} />
          <span>Transaction Alerts · AI Explanations</span>
        </div>
        <button
          type="button"
          onClick={load}
          className="flex items-center gap-1.5 text-[#9CA3AF] hover:text-[#FFF8E7]"
        >
          <RotateCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-[#FCA5A5]">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {!loading && !error && rows.length === 0 && (
        <p className="text-[#9CA3AF]">No open transaction alerts. Limits are checked on every new transaction.</p>
      )}

      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className={`rounded-xl bg-[#141414] border p-3 space-y-1.5 ${SEVERITY_CLASS[r.severity]}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#FFF8E7]">{RULE_LABEL[r.rule_code] || r.rule_code}</span>
              <span className="text-[10px]">
                {r.severity} · {r.status} · {new Date(r.created_at).toLocaleString()}
              </span>
            </div>
            <p className="text-[11px] text-[#FAF7F0]/85">
              {r.ai_explanation || <span className="text-[#9CA3AF]">Explanation pending</span>}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
};

export default FinanceAlertsPanel;
