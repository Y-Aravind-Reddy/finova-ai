import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface KycGateResult {
  allowed: boolean;
  message?: string;
}

const HOLD_MESSAGE = 'Please upload your KYC documents to continue.';
const UNAVAILABLE_MESSAGE = 'We could not confirm your KYC status right now. Please try again shortly.';

/**
 * Asks the database whether the signed-in customer may perform a money-moving or
 * card action (spec section 7). The database writes the KYC alert and the
 * notifications when the check fails; this function only reports the answer.
 *
 * Fails closed: if the check cannot run for a signed-in customer, the action is held.
 */
export async function checkKycGate(action: string): Promise<KycGateResult> {
  if (!isSupabaseConfigured()) return { allowed: true };

  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData?.session?.user.id;
  // Demo sessions have no database account, so there is nothing to verify.
  if (!userId) return { allowed: true };

  const { data, error } = await supabase.rpc('kyc_gate_check', {
    p_user_id: userId,
    p_action: action,
  });

  if (error || !data || typeof data !== 'object') {
    return { allowed: false, message: UNAVAILABLE_MESSAGE };
  }

  const result = data as { allowed?: boolean; message?: string };
  if (result.allowed === true) return { allowed: true };
  return { allowed: false, message: result.message || HOLD_MESSAGE };
}
