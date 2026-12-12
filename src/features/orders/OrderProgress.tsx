import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OrderStatus } from '@/types/database';

const STEPS: OrderStatus[] = ['ingediend', 'goedgekeurd', 'in_productie', 'onderweg', 'geleverd'];

type Props = {
  status: OrderStatus;
  paid: boolean;
  /** Stappen waar Koreman nu naartoe mag; die worden klikbaar. */
  clickable?: OrderStatus[];
  onStepClick?: (status: OrderStatus) => void;
};

/** Voortgang van een bestelling: Aangevraagd → … → Geleverd. Klikbaar voor Koreman. */
export function OrderProgress({ status, paid, clickable = [], onStepClick }: Props) {
  const { t } = useTranslation();
  const stopped = status === 'geannuleerd' || status === 'afgekeurd' || status === 'retour';
  const legacyPaid = status === 'betaald';
  const index = legacyPaid ? 1 : STEPS.indexOf(status);
  const canClick = (step: OrderStatus) => Boolean(onStepClick) && clickable.includes(step);
  const hasClickable = STEPS.some(canClick);

  return (
    <div>
      <ol className="flex items-center">
        {STEPS.map((step, i) => {
          const done = !stopped && index >= i;
          const current = !stopped && index === i;
          const active = canClick(step);
          const label = t(`orderStatus.${step}`);

          const circle = (
            <span
              className={
                'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold transition ' +
                (done
                  ? 'bg-navy-900 text-white'
                  : active
                    ? 'border-2 border-dashed border-navy-500 bg-white text-navy-700 group-hover:border-solid group-hover:bg-navy-900 group-hover:text-white'
                    : 'border border-line bg-white text-navy-400') +
                (current ? ' ring-4 ring-navy-100' : '')
              }
            >
              {done && !current ? <Check className="h-4 w-4" /> : i + 1}
            </span>
          );
          const text = (
            <span
              className={
                'hidden whitespace-nowrap text-xs sm:block ' +
                (done
                  ? 'font-medium text-navy-800'
                  : active
                    ? 'font-medium text-navy-700 group-hover:underline'
                    : 'text-navy-400')
              }
            >
              {label}
            </span>
          );

          return (
            <li key={step} className="flex flex-1 items-center last:flex-none">
              {active ? (
                <button
                  type="button"
                  onClick={() => onStepClick?.(step)}
                  title={t('order.setStatusTo', { status: label })}
                  aria-label={t('order.setStatusTo', { status: label })}
                  className="group flex cursor-pointer flex-col items-center gap-1 rounded-lg px-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-300"
                >
                  {circle}
                  {text}
                </button>
              ) : (
                <div className="flex flex-col items-center gap-1 px-1">
                  {circle}
                  {text}
                </div>
              )}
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
      {hasClickable ? (
        <p className="mt-3 text-xs text-navy-400">{t('order.stepHint')}</p>
      ) : null}
    </div>
  );
}
