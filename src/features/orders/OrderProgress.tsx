import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OrderStatus } from '@/types/database';

const STEPS: OrderStatus[] = ['ingediend', 'goedgekeurd', 'in_productie', 'onderweg', 'geleverd'];

/** Voortgang van een bestelling: Aangevraagd → … → Geleverd. */
export function OrderProgress({ status, paid }: { status: OrderStatus; paid: boolean }) {
  const { t } = useTranslation();
  const stopped = status === 'geannuleerd' || status === 'afgekeurd' || status === 'retour';
  const legacyPaid = status === 'betaald';
  const index = legacyPaid ? 1 : STEPS.indexOf(status);

  return (
    <div>
      <ol className="flex items-center">
        {STEPS.map((step, i) => {
          const done = !stopped && index >= i;
          const current = !stopped && index === i;
          return (
            <li key={step} className="flex flex-1 items-center last:flex-none">
              <div className="flex flex-col items-center gap-1">
                <span
                  className={
                    'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ' +
                    (done
                      ? 'bg-navy-900 text-white'
                      : 'border border-line bg-white text-navy-400') +
                    (current ? ' ring-4 ring-navy-100' : '')
                  }
                >
                  {done && !current ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <span
                  className={
                    'hidden whitespace-nowrap text-xs sm:block ' +
                    (done ? 'font-medium text-navy-800' : 'text-navy-400')
                  }
                >
                  {t(`orderStatus.${step}`)}
                </span>
              </div>
              {i < STEPS.length - 1 ? (
                <span
                  className={
                    'mx-1 mb-5 h-0.5 flex-1 rounded sm:mb-5 ' +
                    (!stopped && index > i ? 'bg-navy-900' : 'bg-line')
                  }
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-sm text-navy-500 sm:hidden">{t(`orderStatus.${status}`)}</p>
      {stopped ? (
        <p className="mt-2 text-sm font-medium text-status-redfg">{t(`orderStatus.${status}`)}</p>
      ) : null}
      {paid || legacyPaid ? (
        <p className="mt-2 text-sm font-medium text-status-greenfg">{t('order.isPaid')}</p>
      ) : null}
    </div>
  );
}
