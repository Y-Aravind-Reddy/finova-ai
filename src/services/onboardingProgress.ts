import { supabase } from '../lib/supabase';

export type OnboardingStepKey = 'profile' | 'kyc_upload' | 'ocr_verified' | 'first_login_done';

export type OnboardingSteps = Record<OnboardingStepKey, boolean>;

export const ONBOARDING_STEP_ORDER: OnboardingStepKey[] = ['profile', 'kyc_upload', 'ocr_verified', 'first_login_done'];

/**
 * Saves the signed-in user's own onboarding_progress row (RLS: own row only).
 *
 * Not an upsert: users may UPDATE only steps / completed / last_seen_at (column
 * grants), and an upsert would also try to update user_id and tenant_id, which
 * the database rejects. So: update first, insert when there is no row yet.
 * `completed` is true only when every step is true.
 */
export async function saveOnboardingProgress(userId: string, tenantId: string, steps: OnboardingSteps): Promise<void> {
  const completed = ONBOARDING_STEP_ORDER.every((k) => steps[k]);
  const changes = { steps, completed, last_seen_at: new Date().toISOString() };

  const { data: updated, error: updateErr } = await supabase
    .from('onboarding_progress')
    .update(changes)
    .eq('user_id', userId)
    .select('user_id');
  if (updateErr) throw new Error(updateErr.message);
  if (updated && updated.length > 0) return;

  const { error: insertErr } = await supabase
    .from('onboarding_progress')
    .insert({ user_id: userId, tenant_id: tenantId, ...changes });
  // 23505: another tab inserted the row first; that row is already current enough.
  if (insertErr && insertErr.code !== '23505') throw new Error(insertErr.message);
}
