import React, { useEffect, useState } from 'react';
import { FileText, RotateCw, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

/**
 * Daily operations reports written by the agents service at 09:00 IST
 * (table `daily_reports`). RLS: ADMIN and FINANCE_ANALYST see their own
 * tenant; other roles get no rows. All numbers come from SQL; the AI only
 * wrote the prose.
 */
interface DailyReportRow {
  id: string;
  report_date: string;
  body: string;
  model: string | null;
  created_at: string;
}

const DailyReportsPanel: React.FC = () => {
  const [rows, setRows] = useState<DailyReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const { data, error: loadErr } = await supabase
      .from('daily_reports')
      .select('id, report_date, body, model, created_at')
      .order('report_date', { ascending: false })
      .limit(7);
    if (loadErr) setError(loadErr.message);
    const list = (data || []) as DailyReportRow[];
    setRows(list);
    setOpenId((prev) => prev ?? list[0]?.id ?? null);
    setLoading(false);
  };

  useEffect(() => {
    if (isSupabaseConfigured()) load();
    else setLoading(false);
  }, []);

  if (!isSupabaseConfigured()) return null;

  return (
    <section className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 shadow-lg space-y-4 font-mono text-xs">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[#D4A017] font-bold">
          <FileText size={16} />
          <span>Daily AI Reports</span>
        </div>
        <button type="button" onClick={load} className="flex items-center gap-1.5 text-[#9CA3AF] hover:text-[#FFF8E7]">
          <RotateCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-[#FCA5A5]">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {!loading && !error && rows.length === 0 && (
        <p className="text-[#9CA3AF]">No daily reports yet. A report for the previous day is created every morning at 09:00 IST.</p>
      )}

      <div className="space-y-2">
        {rows.map((r) => {
          const open = openId === r.id;
          return (
            <div key={r.id} className="rounded-xl bg-[#141414] border border-[#D4A017]/25">
              <button
                type="button"
                onClick={() => setOpenId(open ? null : r.id)}
                className="w-full flex items-center justify-between gap-2 p-3 text-left"
                aria-expanded={open}
              >
                <span className="font-bold text-[#FFF8E7]">
                  {new Date(`${r.report_date}T00:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}
                </span>
                <span className="flex items-center gap-2 text-[10px] text-[#9CA3AF]">
                  {r.model ? 'AI summary' : 'Numbers only'}
                  {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </span>
              </button>
              {open && <p className="px-3 pb-3 whitespace-pre-wrap text-[11px] leading-relaxed text-[#FAF7F0]/85">{r.body}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default DailyReportsPanel;
