/**
 * Customers never see alerts, risk scores or thresholds (spec section 6).
 * Money held for review is shown with one neutral sentence instead.
 * 'Escrow Secured' is the transactions status for held funds.
 */
export const HELD_TRANSACTION_MESSAGE = 'Your transaction is under routine review.';

export function isHeldTransaction(status: string | null | undefined): boolean {
  return status === 'Escrow Secured';
}
