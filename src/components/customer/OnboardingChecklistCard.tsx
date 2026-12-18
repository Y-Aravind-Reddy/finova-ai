import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, ClipboardCheck, RotateCw } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

export type OnboardingStepKey = 'profile' | 'kyc_upload' | 'ocr_verified' | 'first_login_done';

export type OnboardingSteps = Record<OnboardingStepKey, boolean>;

const STEP_LABELS: Record<OnboardingStepKey, { label: string; hint: string }> = {
  profile: { label: 'Complete your profile', hint: 'Name and phone number on file' },
  kyc_upload: { label: 'Upload identity documents', hint: 'Passport or national ID' },
  ocr_verified: { label: 'Documents verified', hint: 'Our compliance team has approved your KYC' },
  first_login_done: { label: 'Sign in to Finova', hint: 'Welcome aboard' },
};

const STEP_ORDER: OnboardingStepKey[] = ['profile', 'kyc_upload', 'ocr_verified', 'first_login_done'];

/** Where the "Continue" button sends the customer for each open step. */
const STEP_ROUTE: Partial<Record<OnboardingStepKey, string>> = {
  profile: '/customer/profile',
  kyc_upload: '/customer/kyc',
};

interface OnboardingChecklistCardProps {
  currentUser: { id?: string; name: string; phone?: string; tenantId?: string } | undefined;
  onNavigate?: (route: string) => void;
}

/**
 * Sign-up checklist for the customer. Steps are derived from the customer's own
 * profile and KYC records, then saved to onboarding_progress (own row only, by RLS).
 */
const OnboardingChecklistCard: React.FC<OnboardingChecklistCardProps> = ({ currentUser, onNavigate }) => {
  const [steps, setSteps] = useState<OnboardingSteps | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (!isSupabaseConfigured() || !currentUser?.id) {
        setLoading(false);
        return;
      }
      try {
        const userId = currentUser.id;

        const { data: kycRows, error: kycErr } = await supabase
          .from('kyc_records')
          .select('status')
          .eq('user_id', userId);
        if (kycErr) throw new Error(kycErr.message);

        const derived: OnboardingSteps = {
          profile: Boolean(currentUser.name && currentUser.phone),
          kyc_upload: (kycRows || []).length > 0,
          ocr_verified: (kycRows || []).some((r: { status: string }) => r.status === 'Verified'),
          first_login_done: true,
        };
        const completed = STEP_ORDER.every((k) => derived[k]);

        // Save progress only when we know the tenant (required by the table).
        // Not an upsert: users may UPDATE only steps / completed / last_seen_at
        // (column grants), and an upsert would also try to update user_id and
        // tenant_id, which the database rejects.
        if (currentUser.tenantId) {
          const changes = { steps: derived, completed, last_seen_at: new Date().toISOString() };
          const { data: updated, error: updateErr } = await supabase
            .from('onboarding_progress')
            .update(changes)
            .eq('user_id', userId)
            .select('user_id');
          if (updateErr) throw new Error(updateErr.message);

          if (!updated || updated.length === 0) {
            const { error: insertErr } = await supabase
              .from('onboarding_progress')
              .insert({ user_id: userId, tenant_id: currentUser.tenantId, ...changes });
            // 23505: another tab inserted the row first; that row is already current enough.
            if (insertErr && insertErr.code !== '23505') throw new Error(insertErr.message);
          }
        }

        if (!cancelled) setSteps(derived);
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.name, currentUser?.phone, currentUser?.tenantId]);

  if (!isSupabaseConfigured() || !currentUser?.id) return null;

  const done = steps ? STEP_ORDER.filter((k) => steps[k]).length : 0;
  const allDone = steps !== null && done === STEP_ORDER.length;
  if (allDone) return null;

  return (
    <section className="rounded-2xl bg-[#1E1E1E]/95 border border-[#D4A017]/30 p-5 shadow-lg space-y-4 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[#D4A017] font-bold">
          <ClipboardCheck size={16} />
          <span>Finish setting up your account</span>
        </div>
        <span className="text-[#E6C78B] tabular-nums">{done}/{STEP_ORDER.length} complete</span>
      </div>

      <div className="h-1.5 rounded-full bg-[#141414] overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-[#D4A017] to-[#F5C542] transition-all"
          style={{ width: `${(done / STEP_ORDER.length) * 100}%` }}
        />
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-[#D4A017]">
          <RotateCw size={14} className="animate-spin" /> Checking your progress…
        </div>
      )}
      {error && <p className="text-[#FCA5A5]">{error}</p>}

      {steps && (
        <ul className="space-y-2">
          {STEP_ORDER.map((k) => (
            <li key={k} className="flex items-start gap-3 p-3 rounded-xl bg-[#141414] border border-[#D4A017]/20">
              {steps[k] ? (
                <CheckCircle2 size={16} className="text-emerald-400 mt-0.5 shrink-0" />
              ) : (
                <Circle size={16} className="text-[#6B7280] mt-0.5 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className={`font-bold ${steps[k] ? 'text-[#9CA3AF] line-through' : 'text-[#FFF8E7]'}`}>{STEP_LABELS[k].label}</p>
                <p className="text-[10px] text-[#9CA3AF]">{STEP_LABELS[k].hint}</p>
              </div>
              {!steps[k] && STEP_ROUTE[k] && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate(STEP_ROUTE[k]!)}
                  className="px-2.5 py-1 rounded-lg bg-[#D4A017] text-[#111111] font-bold text-[11px] hover:brightness-110 shrink-0"
                >
                  Continue
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default OnboardingChecklistCard;
