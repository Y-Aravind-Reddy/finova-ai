import React, { useEffect, useState } from 'react';
import { Sliders, Save, RotateCw, AlertTriangle, CheckCircle2, MessageSquare } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { UserAccount } from '../../data/finovaDatasets';

interface AdminAlertRulesPageProps {
  currentUser: UserAccount;
}

/** Columns an ADMIN may edit (matches the column-level GRANT in the migration). */
type EditableKey =
  | 'max_txn_count_per_day'
  | 'max_amount_per_day_inr'
  | 'burst_count'
  | 'burst_window_seconds'
  | 'large_txn_inr'
  | 'onboarding_reminder_hours'
  | 'max_onboarding_reminders'
  | 'red_ticket_escalation_minutes'
  | 'max_sms_per_hour';

interface AlertRulesRow {
  tenant_id: string;
  updated_at: string | null;
  updated_by: string | null;
  max_txn_count_per_day: number;
  max_amount_per_day_inr: number;
  burst_count: number;
  burst_window_seconds: number;
  large_txn_inr: number;
  onboarding_reminder_hours: number;
  max_onboarding_reminders: number;
  red_ticket_escalation_minutes: number;
  /** SMS for RED alerts. Undefined when the database has no SMS columns yet. */
  sms_enabled?: boolean;
  max_sms_per_hour?: number;
}

type FieldDef = {
  key: EditableKey;
  label: string;
  hint: string;
  unit?: string;
  min: number;
  max?: number;
  step: number;
  group: 'Transactions' | 'Onboarding' | 'Support' | 'SMS';
};

const FIELDS: FieldDef[] = [
  { key: 'max_txn_count_per_day', label: 'Max transactions per day', hint: 'Customer transaction count above this raises COUNT_LIMIT (ORANGE).', unit: 'txns', min: 1, step: 1, group: 'Transactions' },
  { key: 'max_amount_per_day_inr', label: 'Max amount per day', hint: 'Daily total in INR above this raises AMOUNT_LIMIT (ORANGE).', unit: 'INR', min: 1, step: 1000, group: 'Transactions' },
  { key: 'burst_count', label: 'Burst count', hint: 'This many transactions inside the burst window raises BURST (RED). Must be at least 2.', unit: 'txns', min: 2, step: 1, group: 'Transactions' },
  { key: 'burst_window_seconds', label: 'Burst window', hint: 'Length of the burst window.', unit: 'seconds', min: 1, step: 1, group: 'Transactions' },
  { key: 'large_txn_inr', label: 'Large transaction threshold', hint: 'A single transaction at or above this amount raises LARGE_TXN (RED).', unit: 'INR', min: 1, step: 1000, group: 'Transactions' },
  { key: 'onboarding_reminder_hours', label: 'Onboarding reminder after', hint: 'Unfinished sign-ups get a reminder once they are this old.', unit: 'hours', min: 1, step: 1, group: 'Onboarding' },
  { key: 'max_onboarding_reminders', label: 'Max onboarding reminders', hint: 'After this many reminders, Support is notified. 0 disables reminders.', unit: 'reminders', min: 0, step: 1, group: 'Onboarding' },
  { key: 'red_ticket_escalation_minutes', label: 'Emergency ticket escalation', hint: 'An emergency ticket not picked up within this time is escalated to ADMIN.', unit: 'minutes', min: 1, step: 1, group: 'Support' },
  { key: 'max_sms_per_hour', label: 'Max SMS per hour', hint: 'Upper limit on SMS sent for this workspace in one hour (1-500).', unit: 'SMS', min: 1, max: 500, step: 1, group: 'SMS' },
];

const SMS_NOTE = 'SMS goes only to staff (Admin, Finance, Support) with a phone number, never to customers.';

/** The SMS columns are optional: older databases may not have them yet. */
const hasSmsColumns = (row: AlertRulesRow | null): boolean =>
  !!row && typeof row.sms_enabled === 'boolean' && typeof row.max_sms_per_hour === 'number';

/** Fields shown and saved for this row (SMS fields only when the columns exist). */
const fieldsFor = (row: AlertRulesRow | null): FieldDef[] =>
  hasSmsColumns(row) ? FIELDS : FIELDS.filter((f) => f.group !== 'SMS');

type Draft = Record<EditableKey, string>;

const toDraft = (row: AlertRulesRow): Draft =>
  fieldsFor(row).reduce((acc, f) => {
    acc[f.key] = String(row[f.key] ?? '');
    return acc;
  }, {} as Draft);

/** Returns an error message per field, or an empty object when the draft is valid. */
function validate(draft: Draft, fields: FieldDef[]): Partial<Record<EditableKey, string>> {
  const errors: Partial<Record<EditableKey, string>> = {};
  for (const f of fields) {
    const raw = (draft[f.key] ?? '').trim();
    if (raw === '' || !Number.isFinite(Number(raw))) {
      errors[f.key] = 'Enter a number.';
      continue;
    }
    const value = Number(raw);
    if (!Number.isInteger(value) && f.key !== 'max_amount_per_day_inr' && f.key !== 'large_txn_inr') {
      errors[f.key] = 'Use a whole number.';
    } else if (value < f.min) {
      errors[f.key] = `Must be ${f.min} or more.`;
    } else if (f.max !== undefined && value > f.max) {
      errors[f.key] = `Must be ${f.max} or less.`;
    }
  }
  return errors;
}

const AdminAlertRulesPage: React.FC<AdminAlertRulesPageProps> = ({ currentUser }) => {
  const [row, setRow] = useState<AlertRulesRow | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    if (!isSupabaseConfigured()) {
      setError('Supabase is not configured, so alert rules cannot be loaded.');
      setLoading(false);
      return;
    }
    const { data, error: loadErr } = await supabase
      .from('alert_rules')
      .select('*')
      .maybeSingle();
    if (loadErr) {
      setError(loadErr.message);
    } else if (!data) {
      setRow(null);
      setDraft(null);
      setError('No alert rules exist for this workspace yet. Ask the platform team to set them up.');
    } else {
      const typed = data as AlertRulesRow;
      setRow(typed);
      setDraft(toDraft(typed));
      setSmsEnabled(typed.sms_enabled === true);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fields = fieldsFor(row);
  const smsAvailable = hasSmsColumns(row);
  const errors = draft ? validate(draft, fields) : {};
  const hasErrors = Object.keys(errors).length > 0;
  const dirty = !!(
    row &&
    draft &&
    (fields.some((f) => String(row[f.key]) !== (draft[f.key] ?? '').trim()) ||
      (smsAvailable && smsEnabled !== row.sms_enabled))
  );

  const handleSave = async () => {
    if (!row || !draft || hasErrors) return;
    setSaving(true);
    setError(null);
    setSaved(null);

    const payload: Partial<Record<EditableKey, number>> & { sms_enabled?: boolean } = fields.reduce((acc, f) => {
      acc[f.key] = Number(draft[f.key].trim());
      return acc;
    }, {} as Partial<Record<EditableKey, number>> & { sms_enabled?: boolean });
    if (smsAvailable) payload.sms_enabled = smsEnabled;

    const { data, error: saveErr } = await supabase
      .from('alert_rules')
      .update(payload)
      .eq('tenant_id', row.tenant_id)
      .select('*')
      .single();

    if (saveErr) {
      setError(saveErr.message);
    } else if (data) {
      const typed = data as AlertRulesRow;
      setRow(typed);
      setDraft(toDraft(typed));
      setSmsEnabled(typed.sms_enabled === true);
      setSaved('Alert rules saved. The change is recorded in the audit log.');
    }
    setSaving(false);
  };

  const groups = ['Transactions', 'Onboarding', 'Support'] as const;
  const smsField = FIELDS.find((f) => f.key === 'max_sms_per_hour')!;

  const renderField = (f: FieldDef) =>
    draft && (
      <label key={f.key} className="block space-y-1.5">
        <span className="flex items-center justify-between text-[#FFF8E7] font-bold">
          <span>{f.label}</span>
          {f.unit && <span className="text-[10px] text-[#9CA3AF] font-normal">{f.unit}</span>}
        </span>
        <input
          type="number"
          inputMode="decimal"
          min={f.min}
          max={f.max}
          step={f.step}
          value={draft[f.key] ?? ''}
          onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
          className={`w-full bg-[#111111] border rounded-xl px-4 py-2.5 text-[#FAF7F0] focus:outline-none focus:border-[#F5C542] tabular-nums ${
            errors[f.key] ? 'border-[#EF4444]' : 'border-[#D4A017]/40'
          }`}
        />
        <span className={`block text-[10px] ${errors[f.key] ? 'text-[#FCA5A5]' : 'text-[#9CA3AF]'}`}>
          {errors[f.key] || f.hint}
        </span>
      </label>
    );

  return (
    <div className="space-y-6 font-mono text-xs">
      <div className="rounded-2xl p-6 bg-gradient-to-r from-[#1E1E1E] via-[#352008] to-[#1E1E1E] border border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)]">
        <div className="flex items-center gap-2 text-[#D4A017]">
          <Sliders size={16} />
          <span className="font-bold text-[#F5C542]">Rules engine · {currentUser.tenantName || currentUser.tenantId || 'Workspace'}</span>
        </div>
        <h1 className="font-cinzel text-xl sm:text-2xl md:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FFF8E7] via-[#F5C542] to-[#D4A017] mt-1">
          Alert Rules
        </h1>
        <p className="text-[#FFF8E7]/80 max-w-2xl mt-1">
          These limits are enforced by database rules, not by the AI model. Changes apply to new transactions and tickets.
        </p>
        {row?.updated_at && (
          <p className="text-[10px] text-[#9CA3AF] mt-2">Last updated {new Date(row.updated_at).toLocaleString()}</p>
        )}
      </div>

      {error && (
        <div className="rounded-xl p-3.5 bg-[#2D0A0A] border border-[#EF4444]/60 text-[#FCA5A5] flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {saved && (
        <div className="rounded-xl p-3.5 bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 flex items-center gap-2">
          <CheckCircle2 size={15} className="shrink-0" />
          <span>{saved}</span>
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-[#D4A017] p-6">
          <RotateCw size={16} className="animate-spin" /> Loading rules…
        </div>
      )}

      {!loading && row && draft && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
          className="space-y-6"
        >
          {groups.map((group) => (
            <section key={group} className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 shadow-lg space-y-4">
              <h2 className="text-[#D4A017] font-bold uppercase tracking-wider text-[11px]">{group}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {fields.filter((f) => f.group === group).map(renderField)}
              </div>
            </section>
          ))}

          <section className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 shadow-lg space-y-4">
            <h2 className="flex items-center gap-2 text-[#D4A017] font-bold uppercase tracking-wider text-[11px]">
              <MessageSquare size={13} /> SMS
            </h2>
            {smsAvailable ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="block text-[#FFF8E7] font-bold">SMS for RED alerts</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={smsEnabled}
                    onClick={() => setSmsEnabled((v) => !v)}
                    className={`flex items-center gap-3 w-full px-4 py-2.5 rounded-xl border transition-colors ${
                      smsEnabled ? 'bg-[#301B05] border-[#F5C542]/60' : 'bg-[#111111] border-[#D4A017]/40'
                    }`}
                  >
                    <span className={`relative inline-flex h-4 w-7 rounded-full transition-colors ${smsEnabled ? 'bg-[#D4A017]' : 'bg-[#3A3A3A]'}`}>
                      <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-[#111111] transition-all ${smsEnabled ? 'left-3.5' : 'left-0.5'}`} />
                    </span>
                    <span className={smsEnabled ? 'text-[#F5C542] font-bold' : 'text-[#9CA3AF]'}>{smsEnabled ? 'On' : 'Off'}</span>
                  </button>
                  <span className="block text-[10px] text-[#9CA3AF]">Sends an SMS when a RED alert is raised. Off by default.</span>
                </div>
                {renderField(smsField)}
              </div>
            ) : (
              <p className="text-[#9CA3AF]">SMS settings are not available for this workspace yet.</p>
            )}
            <p className="text-[11px] text-[#E6C78B]">{SMS_NOTE}</p>
          </section>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => {
                setDraft(toDraft(row));
                setSmsEnabled(row.sms_enabled === true);
                setSaved(null);
              }}
              className="px-4 py-2.5 rounded-xl bg-[#141414] border border-[#D4A017]/30 text-[#D4A017] font-bold disabled:opacity-40"
            >
              Discard changes
            </button>
            <button
              type="submit"
              disabled={!dirty || hasErrors || saving}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F5C542] to-[#D4A017] text-[#111111] font-bold hover:brightness-110 disabled:opacity-40"
            >
              {saving ? <RotateCw size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? 'Saving…' : 'Save rules'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default AdminAlertRulesPage;
