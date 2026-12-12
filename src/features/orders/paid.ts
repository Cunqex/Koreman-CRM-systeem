import type { OrderRow } from '@/types/database';

/** Telt mee voor omzet: als betaald gemarkeerd (of de oude status betaald) en niet teruggedraaid. */
export function isPaidOrder(order: Pick<OrderRow, 'status' | 'paid_at'>) {
  if (order.status === 'geannuleerd' || order.status === 'retour' || order.status === 'afgekeurd') {
    return false;
  }
  return Boolean(order.paid_at) || order.status === 'betaald';
}
