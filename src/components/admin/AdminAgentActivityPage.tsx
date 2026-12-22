import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  RotateCw,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  Sparkles,
  ShieldAlert,
  FileText,
  UserCheck,
  MessageSquare,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { UserAccount } from '../../data/finovaDatasets';
import { ONBOARDING_STEP_ORDER, OnboardingStepKey } from '../../services/onboardingProgress';

/**
 * Agent Activity (ADMIN only).
 *
 * Shows what the background agents (dispatch, explanations, escalation,
 * onboarding reminders, daily report) have done, using only tables the
 * website may read. RLS scopes every query to the admin's own tenant; the
 * page never filters by a client-supplied tenant or role.
 *
 * Not shown on purpose: sms_deliveries (server-only), recipient emails,
 * email error text, and the cron job log (not readable from the website).
 */

interface AdminAgentActivityPageProps {
  currentUser: UserAccount;
  onNavigate?: (route: string) => void;
}

type Severity = 'RED' | 'ORANGE' | 'NORMAL';
type Health = 'ok' | 'warn' | 'idle' | 'unknown';

interface AlertLite {
  id: string;
  rule_code: string;
  severity: Severity;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'CLOSED';
  created_at: string;
  escalated_at: string | null;
}

interface PendingExplain {
  count: number;
  oldest: string | null;
}

interface EmailStats {
  PENDING: number;
  SENT: number;
  FAILED: number;
  SKIPPED: number;
  oldestPending: string | null;
}

interface OnboardingStats {
  total: number;
  completed: number;
  remindersSent: number;
  lastReminder: string | null;
  steps: Record<OnboardingStepKey, number>;
}

interface ReportLite {
  report_date: string;
  created_at: string;
}

interface SmsSettings {
  available: boolean;
  enabled: boolean;
  maxPerHour: number | null;
  /** SUPER_ADMIN sees every bank's rules: how many banks, and how many have SMS on. */
  banks: number;
  enabledBanks: number;
}

interface Section<T> {
  data: T | null;
  error: string | null;
}

const WINDOW_DAYS = 7;
/** Dispatch runs every 2 min; Render may need ~1 min to wake. Older than this = stuck. */
const STUCK_AFTER_MIN = 10;
/** The daily report runs once a day (03:30 UTC). Older than this = missed. */
const REPORT_STALE_HOURS = 30;

const RULE_LABEL: Record<string, string> = {
  COUNT_LIMIT: 'Transaction count limit',
  AMOUNT_LIMIT: 'Daily amount limit',
  BURST: 'Transaction burst',
  LARGE_TXN: 'Large transaction',
  KYC_MISSING: 'KYC missing',
  EMERGENCY_TICKET: 'Emergency ticket',
};

const STEP_LABEL: Record<OnboardingStepKey, string> = {
  profile: 'Profile',
  kyc_upload: 'KYC upload',
  ocr_verified: 'Document verified',
  first_login_done: 'First login',
};

const HEALTH_CLASS: Record<Health, string> = {
  ok: 'bg-emerald-500/10 border-emerald-400/40 text-emerald-300',
  warn: 'bg-[#2D0A0A] border-[#EF4444]/60 text-[#FCA5A5]',
  idle: 'bg-[#141414] border-[#3A3A3A] text-[#9CA3AF]',
  unknown: 'bg-[#141414] border-[#3A3A3A] text-[#6B7280]',
};

const HEALTH_LABEL: Record<Health, string> = {
  ok: 'Working',
  warn: 'Needs attention',
  idle: 'Nothing to do',
  unknown: 'Not available',
};

const minutesSince = (iso: string | null): number | null =>
  iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)) : null;

const ago = (iso: string | null): string => {
  const m = minutesSince(iso);
  if (m === null) return 'never';
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

const settle = async <T,>(fn: () => Promise<T>): Promise<Section<T>> => {
  try {
    return { data: await fn(), error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : 'Could not load' };
  }
};

const AdminAgentActivityPage: React.FC<AdminAgentActivityPageProps> = ({ currentUser, onNavigate }) => {
  // RLS decides what each role can read: a SUPER_ADMIN sees alerts, alert rules and daily
  // reports for every bank, but onboarding rows and notifications only for themselves.
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<Section<AlertLite[]>>({ data: null, error: null });
  const [pending, setPending] = useState<Section<PendingExplain>>({ data: null, error: null });
  const [email, setEmail] = useState<Section<EmailStats>>({ data: null, error: null });
  const [onboarding, setOnboarding] = useState<Section<OnboardingStats | null>>({ data: null, error: null });
  const [report, setReport] = useState<Section<ReportLite | null>>({ data: null, error: null });
  const [sms, setSms] = useState<Section<SmsSettings>>({ data: null, error: null });

  const load = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const since = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const [a, p, e, o, r, s] = await Promise.all([
      settle(async () => {
        const { data, error } = await supabase
          .from('alerts')
          .select('id, rule_code, severity, status, created_at, escalated_at')
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(1000);
        if (error) throw new Error(error.message);
        return (data || []) as AlertLite[];
      }),
      settle(async () => {
        const { data, count, error } = await supabase
          .from('alerts')
          .select('created_at', { count: 'exact' })
          .is('ai_explanation', null)
          .order('created_at', { ascending: true })
          .limit(1);
        if (error) throw new Error(error.message);
        return { count: count ?? 0, oldest: (data?.[0] as { created_at: string } | undefined)?.created_at ?? null };
      }),
      settle(async () => {
        // Only the status and time: never recipient_email or email_error.
        const { data, error } = await supabase
          .from('notifications')
          .select('email_status, created_at')
          .gte('created_at', since)
          .limit(1000);
        if (error) throw new Error(error.message);
        const stats: EmailStats = { PENDING: 0, SENT: 0, FAILED: 0, SKIPPED: 0, oldestPending: null };
        for (const row of (data || []) as { email_status: keyof Omit<EmailStats, 'oldestPending'>; created_at: string }[]) {
          if (row.email_status in stats) stats[row.email_status] += 1;
          if (row.email_status === 'PENDING' && (!stats.oldestPending || row.created_at < stats.oldestPending)) {
            stats.oldestPending = row.created_at;
          }
        }
        return stats;
      }),
      settle(async () => {
        // Onboarding is per bank (ADMIN only in RLS); a SUPER_ADMIN would only see their own row.
        if (isSuperAdmin) return null;
        const { data, error } = await supabase
          .from('onboarding_progress')
          .select('steps, completed, reminders_sent, last_reminder_at')
          .limit(5000);
        if (error) throw new Error(error.message);
        const stats: OnboardingStats = {
          total: 0,
          completed: 0,
          remindersSent: 0,
          lastReminder: null,
          steps: { profile: 0, kyc_upload: 0, ocr_verified: 0, first_login_done: 0 },
        };
        for (const row of (data || []) as {
          steps: Partial<Record<OnboardingStepKey, boolean>> | null;
          completed: boolean;
          reminders_sent: number | null;
          last_reminder_at: string | null;
        }[]) {
          stats.total += 1;
          if (row.completed) stats.completed += 1;
          stats.remindersSent += row.reminders_sent || 0;
          if (row.last_reminder_at && (!stats.lastReminder || row.last_reminder_at > stats.lastReminder)) {
            stats.lastReminder = row.last_reminder_at;
          }
          for (const k of ONBOARDING_STEP_ORDER) if (row.steps?.[k]) stats.steps[k] += 1;
        }
        return stats;
      }),
      settle(async () => {
        const { data, error } = await supabase
          .from('daily_reports')
          .select('report_date, created_at')
          .order('report_date', { ascending: false })
          .limit(1);
        if (error) throw new Error(error.message);
        return ((data || [])[0] as ReportLite | undefined) ?? null;
      }),
      settle(async () => {
        // One row per bank: an ADMIN gets their bank's row, a SUPER_ADMIN gets every bank's.
        const { data, error } = await supabase.from('alert_rules').select('*').limit(1000);
        if (error) throw new Error(error.message);
        const rows = (data || []) as { sms_enabled?: unknown; max_sms_per_hour?: unknown }[];
        const available =
          rows.length > 0 && rows.every((r) => typeof r.sms_enabled === 'boolean' && typeof r.max_sms_per_hour === 'number');
        const enabledBanks = available ? rows.filter((r) => r.sms_enabled === true).length : 0;
        return {
          available,
          enabled: enabledBanks > 0,
          maxPerHour: available && rows.length === 1 ? (rows[0].max_sms_per_hour as number) : null,
          banks: rows.length,
          enabledBanks,
        };
      }),
    ]);

    setAlerts(a);
    setPending(p);
    setEmail(e);
    setOnboarding(o);
    setReport(r);
    setSms(s);
    setLoadedAt(new Date().toISOString());
    setLoading(false);
  }, [isSuperAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  const alertStats = useMemo(() => {
    const rows = alerts.data || [];
    const byRule: Record<string, number> = {};
    for (const a of rows) byRule[a.rule_code] = (byRule[a.rule_code] || 0) + 1;
    const escalated = rows.filter((a) => a.escalated_at);
    const lastEscalated = escalated.reduce<string | null>(
      (max, a) => (a.escalated_at && (!max || a.escalated_at > max) ? a.escalated_at : max),
      null
    );
    return {
      total: rows.length,
      open: rows.filter((a) => a.status === 'OPEN').length,
      redActive: rows.filter((a) => a.severity === 'RED' && a.status !== 'CLOSED').length,
      escalated: escalated.length,
      lastEscalated,
      byRule: Object.entries(byRule).sort((x, y) => y[1] - x[1]),
      recentRed: rows.filter((a) => a.severity === 'RED').slice(0, 5),
    };
  }, [alerts.data]);

  // ---------- per-agent health ----------
  const explainHealth: Health = pending.error
    ? 'unknown'
    : !pending.data || pending.data.count === 0
      ? 'ok'
      : (minutesSince(pending.data.oldest) ?? 0) > STUCK_AFTER_MIN
        ? 'warn'
        : 'ok';

  const emailHealth: Health = email.error
    ? 'unknown'
    : !email.data
      ? 'unknown'
      : (minutesSince(email.data.oldestPending) ?? 0) > STUCK_AFTER_MIN || email.data.FAILED > 0
        ? 'warn'
        : email.data.SENT + email.data.SKIPPED === 0 && email.data.PENDING === 0
          ? 'idle'
          : 'ok';

  const escalationHealth: Health = alerts.error ? 'unknown' : alertStats.escalated > 0 ? 'ok' : 'idle';

  const reportHealth: Health = report.error
    ? 'unknown'
    : !report.data
      ? 'warn'
      : (minutesSince(report.data.created_at) ?? 0) > REPORT_STALE_HOURS * 60
        ? 'warn'
        : 'ok';

  const onboardingHealth: Health = onboarding.error
    ? 'unknown'
    : !onboarding.data || onboarding.data.total === onboarding.data.completed
      ? 'idle'
      : 'ok';

  const warnings = [explainHealth, emailHealth, reportHealth].filter((h) => h === 'warn').length;

  if (!isSupabaseConfigured()) {
    return (
      <div className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-8 text-center text-[#9CA3AF] font-mono text-xs">
        Supabase is not configured, so agent activity cannot be loaded.
      </div>
    );
  }

  const go = (route: string) => onNavigate?.(route);

  return (
    <div className="space-y-6 font-mono text-xs">
      {/* Header */}
      <div className="rounded-2xl p-6 bg-gradient-to-r from-[#1E1E1E] via-[#352008] to-[#1E1E1E] border border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#D4A017]">
            <Bot size={16} />
            <span className="font-bold text-[#F5C542]">
              {isSuperAdmin ? 'All banks' : currentUser.tenantName || currentUser.tenantId || 'Workspace'}
            </span>
          </div>
          <h1 className="font-cinzel text-xl sm:text-2xl md:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FFF8E7] via-[#F5C542] to-[#D4A017] mt-1">
            Agent Activity
          </h1>
          <p className="text-[#FFF8E7]/80 max-w-2xl mt-1">
            What the background agents have done in the last {WINDOW_DAYS} days: alerts, AI explanations, emails, escalations,
            onboarding reminders and daily reports.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`px-3 py-1.5 rounded-xl border ${warnings ? HEALTH_CLASS.warn : HEALTH_CLASS.ok}`}
          >
            {warnings ? `${warnings} need attention` : 'All agents look fine'}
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

      {loading && !loadedAt && (
        <div className="flex items-center gap-2 text-[#D4A017] p-6">
          <RotateCw size={16} className="animate-spin" /> Loading agent activity…
        </div>
      )}

      {loadedAt && (
        <>
          {/* Stat tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label={`Alerts (${WINDOW_DAYS} days)`} value={alerts.error ? '—' : alertStats.total} />
            <StatTile label="Open alerts" value={alerts.error ? '—' : alertStats.open} />
            <StatTile label="RED still active" value={alerts.error ? '—' : alertStats.redActive} danger={alertStats.redActive > 0} />
            <StatTile
              label="Explanation pending"
              value={pending.error ? '—' : pending.data?.count ?? 0}
              danger={explainHealth === 'warn'}
            />
          </div>

          {/* Agent cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <AgentCard
              icon={<Sparkles size={15} />}
              title="AI explanations"
              schedule="Every 2 minutes, after emails"
              health={explainHealth}
              error={pending.error}
            >
              {pending.data && pending.data.count > 0 ? (
                <p>
                  <strong>{pending.data.count}</strong> alert{pending.data.count === 1 ? '' : 's'} waiting. Oldest raised{' '}
                  {ago(pending.data.oldest)}.
                </p>
              ) : (
                <p>Every alert has an explanation.</p>
              )}
              {explainHealth === 'warn' && (
                <Hint>Alerts older than {STUCK_AFTER_MIN} minutes are still unexplained. The agents service may be asleep or failing.</Hint>
              )}
            </AgentCard>

            <AgentCard
              icon={<Mail size={15} />}
              title="Email dispatch"
              schedule="Every 2 minutes"
              health={emailHealth}
              error={email.error}
            >
              {email.data && (
                <>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <MiniCount label="Sent" value={email.data.SENT} />
                    <MiniCount label="Pending" value={email.data.PENDING} warn={emailHealth === 'warn' && email.data.PENDING > 0} />
                    <MiniCount label="Failed" value={email.data.FAILED} warn={email.data.FAILED > 0} />
                    <MiniCount label="Skipped" value={email.data.SKIPPED} />
                  </div>
                  {email.data.oldestPending && <p>Oldest pending email: {ago(email.data.oldestPending)}.</p>}
                  <p className="text-[#6B7280]">
                    {isSuperAdmin ? 'Counts only notifications sent to you.' : "Counts only your notifications and the Admin team's."}
                  </p>
                </>
              )}
              {emailHealth === 'warn' && (
                <Hint>
                  Emails stuck in Pending for over {STUCK_AFTER_MIN} minutes, or failed sends. Check that the agents service is running and
                  connected to this database.
                </Hint>
              )}
            </AgentCard>

            <AgentCard
              icon={<ShieldAlert size={15} />}
              title="RED ticket escalation"
              schedule="Every 5 minutes"
              health={escalationHealth}
              error={alerts.error}
            >
              <p>
                <strong>{alertStats.escalated}</strong> alert{alertStats.escalated === 1 ? '' : 's'} escalated in {WINDOW_DAYS} days.
              </p>
              <p>Last escalation: {ago(alertStats.lastEscalated)}.</p>
            </AgentCard>

            <AgentCard
              icon={<UserCheck size={15} />}
              title="Onboarding reminders"
              schedule="Every hour"
              health={onboardingHealth}
              healthLabel={isSuperAdmin ? 'Per bank' : undefined}
              error={onboarding.error}
            >
              {isSuperAdmin && <p className="text-[#9CA3AF]">Onboarding progress is kept per bank. Each bank's Admin sees it here.</p>}
              {onboarding.data && (
                <>
                  <p>
                    <strong>{onboarding.data.completed}</strong> of <strong>{onboarding.data.total}</strong> users finished onboarding.
                  </p>
                  <div className="space-y-1.5">
                    {ONBOARDING_STEP_ORDER.map((k) => (
                      <ProgressRow
                        key={k}
                        label={STEP_LABEL[k]}
                        value={onboarding.data!.steps[k]}
                        total={onboarding.data!.total}
                      />
                    ))}
                  </div>
                  <p>
                    {onboarding.data.remindersSent} reminder{onboarding.data.remindersSent === 1 ? '' : 's'} sent · last{' '}
                    {ago(onboarding.data.lastReminder)}.
                  </p>
                </>
              )}
            </AgentCard>

            <AgentCard
              icon={<FileText size={15} />}
              title="Daily report"
              schedule="Every day, 09:00 IST"
              health={reportHealth}
              error={report.error}
              action={onNavigate ? { label: 'Open reports', onClick: () => go(isSuperAdmin ? '/super-admin/reports' : '/admin/reports') } : undefined}
            >
              {report.data ? (
                <p>
                  Latest report: <strong>{report.data.report_date}</strong> (written {ago(report.data.created_at)}).
                </p>
              ) : (
                <p>No daily report yet.</p>
              )}
              {reportHealth === 'warn' && <Hint>No report in the last {REPORT_STALE_HOURS} hours.</Hint>}
            </AgentCard>

            <AgentCard
              icon={<MessageSquare size={15} />}
              title="SMS for RED alerts"
              schedule="With email dispatch"
              health={sms.error ? 'unknown' : sms.data?.enabled ? 'ok' : 'idle'}
              healthLabel={sms.error ? undefined : sms.data?.available ? (sms.data.enabled ? 'On' : 'Off') : 'Not set up'}
              error={sms.error}
              action={onNavigate && !isSuperAdmin ? { label: 'Alert rules', onClick: () => go('/admin/alert-rules') } : undefined}
            >
              {sms.data?.available && isSuperAdmin ? (
                <p>
                  On for <strong>{sms.data.enabledBanks}</strong> of <strong>{sms.data.banks}</strong> bank{sms.data.banks === 1 ? '' : 's'}.
                </p>
              ) : sms.data?.available ? (
                <p>
                  {sms.data.enabled ? 'On' : 'Off'} · up to <strong>{sms.data.maxPerHour}</strong> SMS per hour.
                </p>
              ) : (
                <p>SMS settings are not available for this workspace yet.</p>
              )}
              <p className="text-[#6B7280]">SMS goes only to staff (Admin, Finance, Support) with a phone number. Delivery logs stay on the server.</p>
            </AgentCard>
          </div>

          {/* Alerts by rule + recent RED */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 space-y-3">
              <h2 className="text-[#D4A017] font-bold">Alerts by rule ({WINDOW_DAYS} days)</h2>
              {alerts.error && <ErrorLine message={alerts.error} />}
              {!alerts.error && alertStats.byRule.length === 0 && <p className="text-[#9CA3AF]">No alerts in this period.</p>}
              <div className="space-y-1.5">
                {alertStats.byRule.map(([rule, n]) => (
                  <ProgressRow key={rule} label={RULE_LABEL[rule] || rule} value={n} total={alertStats.total} showCount />
                ))}
              </div>
            </section>

            <section className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[#D4A017] font-bold">Recent RED alerts</h2>
                {onNavigate && !isSuperAdmin && (
                  <button type="button" onClick={() => go('/admin/alerts')} className="text-[#9CA3AF] hover:text-[#F5C542]">
                    View all alerts →
                  </button>
                )}
              </div>
              {alerts.error && <ErrorLine message={alerts.error} />}
              {!alerts.error && alertStats.recentRed.length === 0 && (
                <p className="flex items-center gap-2 text-[#9CA3AF]">
                  <CheckCircle2 size={14} className="text-emerald-400" /> No RED alerts in this period.
                </p>
              )}
              <ul className="space-y-2">
                {alertStats.recentRed.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#2D0A0A]/60 border border-[#EF4444]/40 px-3 py-2">
                    <span className="text-[#FFF8E7]">{RULE_LABEL[a.rule_code] || a.rule_code}</span>
                    <span className="text-[10px] text-[#FCA5A5]">
                      {a.status} · {ago(a.created_at)}
                      {a.escalated_at ? ' · escalated' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <p className="flex items-center gap-1.5 text-[10px] text-[#6B7280]">
            <Clock size={11} /> Updated {ago(loadedAt)}. Health is worked out from the data the agents leave behind.
          </p>
        </>
      )}
    </div>
  );
};

// ---------- small building blocks ----------

const StatTile: React.FC<{ label: string; value: number | string; danger?: boolean }> = ({ label, value, danger }) => (
  <div
    className={`rounded-2xl border p-4 ${danger ? 'bg-[#2D0A0A] border-[#EF4444]/60' : 'bg-[#1E1E1E]/95 border-[#D4A017]/30'}`}
  >
    <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">{label}</div>
    <div className={`mt-1 text-2xl font-bold ${danger ? 'text-[#FCA5A5]' : 'text-[#FFF8E7]'}`}>{value}</div>
  </div>
);

const AgentCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  schedule: string;
  health: Health;
  healthLabel?: string;
  error: string | null;
  action?: { label: string; onClick: () => void };
  children?: React.ReactNode;
}> = ({ icon, title, schedule, health, healthLabel, error, action, children }) => (
  <section className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 space-y-3 text-[#FAF7F0]/85">
    <div className="flex items-start justify-between gap-2">
      <div>
        <div className="flex items-center gap-2 text-[#D4A017] font-bold">
          {icon}
          <span>{title}</span>
        </div>
        <div className="text-[10px] text-[#6B7280] mt-0.5">{schedule}</div>
      </div>
      <span className={`px-2 py-0.5 rounded-md border text-[10px] whitespace-nowrap ${HEALTH_CLASS[health]}`}>
        {healthLabel || HEALTH_LABEL[health]}
      </span>
    </div>
    {error ? <ErrorLine message={error} /> : children}
    {action && (
      <button type="button" onClick={action.onClick} className="text-[#9CA3AF] hover:text-[#F5C542]">
        {action.label} →
      </button>
    )}
  </section>
);

const MiniCount: React.FC<{ label: string; value: number; warn?: boolean }> = ({ label, value, warn }) => (
  <div className={`rounded-lg border px-2 py-1.5 ${warn ? 'border-[#EF4444]/60 text-[#FCA5A5]' : 'border-[#3A3A3A] text-[#FFF8E7]'}`}>
    <div className="text-base font-bold">{value}</div>
    <div className="text-[9px] uppercase tracking-wider text-[#9CA3AF]">{label}</div>
  </div>
);

const ProgressRow: React.FC<{ label: string; value: number; total: number; showCount?: boolean }> = ({
  label,
  value,
  total,
  showCount,
}) => {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between text-[10px]">
        <span>{label}</span>
        <span className="text-[#9CA3AF]">{showCount ? value : `${value} · ${pct}%`}</span>
      </div>
      <div className="h-1.5 rounded-full bg-[#111111] overflow-hidden">
        <div className="h-full bg-gradient-to-r from-[#D4A017] to-[#F5C542]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

const Hint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="flex items-start gap-1.5 text-[#FCA5A5]">
    <AlertTriangle size={12} className="mt-0.5 shrink-0" />
    <span>{children}</span>
  </p>
);

const ErrorLine: React.FC<{ message: string }> = ({ message }) => (
  <p className="flex items-center gap-1.5 text-[#FCA5A5]">
    <AlertTriangle size={12} className="shrink-0" /> {message}
  </p>
);

export default AdminAgentActivityPage;
