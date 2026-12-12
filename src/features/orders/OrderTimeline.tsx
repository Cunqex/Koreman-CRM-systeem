import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Banknote,
  Check,
  Factory,
  PackageCheck,
  Plus,
  RotateCcw,
  Send,
  Truck,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/features/auth/SessionProvider';
import { useProfiles } from '@/features/architects/queries';
import { formatDate, formatDateTime, type AppLanguage } from '@/lib/format';
import type { OrderMessageRow, OrderStatus } from '@/types/database';
import { Alert, Button, Card, CardBody, CardHeader, Textarea } from '@/components/ui';

export function useOrderMessages(orderId: string | undefined) {
  return useQuery({
    queryKey: ['order-messages', orderId],
    enabled: Boolean(orderId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<OrderMessageRow[]> => {
      const { data, error } = await supabase
        .from('order_messages')
        .select('*')
        .eq('order_id', orderId!)
        .order('created_at');
      if (error) throw error;
      return data;
    },
  });
}

/** Berichten per order, van beide kanten. Statuswijzigingen staan in OrderStatusTimeline. */
export function OrderMessages({ orderId }: { orderId: string }) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? 'nl') as AppLanguage;
  const queryClient = useQueryClient();
  const { profile } = useSession();
  const { data: all = [] } = useOrderMessages(orderId);
  const messages = all.filter((m) => m.kind === 'message');
  const { data: profiles = [] } = useProfiles();
  const [body, setBody] = useState('');

  const byId = new Map(profiles.map((p) => [p.id, p]));

  const send = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('order_messages').insert({
        order_id: orderId,
        author_id: profile?.id ?? null,
        kind: 'message',
        body: body.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setBody('');
      void queryClient.invalidateQueries({ queryKey: ['order-messages', orderId] });
    },
  });

  return (
    <Card>
      <CardHeader title={t('order.timeline')} description={t('order.timelineHelp')} />
      <CardBody className="space-y-4">
        {messages.length === 0 ? (
          <p className="text-sm text-navy-400">{t('order.noMessages')}</p>
        ) : null}
        <ol className="space-y-3">
          {messages.map((m) => {
            const author = m.author_id ? byId.get(m.author_id) : undefined;
            const fromKoreman = author?.role === 'admin';
            const mine = m.author_id === profile?.id;
            return (
              <li key={m.id} className={'flex ' + (mine ? 'justify-end' : 'justify-start')}>
                <div
                  className={
                    'max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ' +
                    (mine ? 'bg-navy-900 text-white' : 'bg-canvas text-navy-800')
                  }
                >
                  <p className={'mb-0.5 text-xs ' + (mine ? 'text-white/70' : 'text-navy-400')}>
                    {fromKoreman ? 'Koreman' : (author?.full_name ?? '—')} ·{' '}
                    {formatDateTime(m.created_at, lang)}
                  </p>
                  <p className="whitespace-pre-line">{m.body}</p>
                </div>
              </li>
            );
          })}
        </ol>

        {send.error ? <Alert tone="error">{(send.error as Error).message}</Alert> : null}
        <div className="flex items-end gap-2">
          <Textarea
            rows={2}
            value={body}
            placeholder={t('order.messagePlaceholder')}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && body.trim()) send.mutate();
            }}
          />
          <Button
            icon={<Send className="h-4 w-4" />}
            disabled={!body.trim()}
            loading={send.isPending}
            onClick={() => send.mutate()}
            aria-label={t('order.send')}
          >
            {t('order.send')}
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

const STATUS_ICON: Partial<Record<OrderStatus, LucideIcon>> = {
  ingediend: Plus,
  goedgekeurd: Check,
  in_productie: Factory,
  onderweg: Truck,
  geleverd: PackageCheck,
  afgekeurd: Ban,
  geannuleerd: X,
  retour: Undo2,
  betaald: Banknote,
};

function iconFor(m: OrderMessageRow): LucideIcon {
  // "Als betaald gemarkeerd" krijgt de status van dat moment mee; herken het aan de tekst.
  if (m.body.toLowerCase().includes('betaald')) return Banknote;
  return (m.status && STATUS_ICON[m.status]) || RotateCcw;
}

/** Tijdlijn: wat is wanneer met deze bestelling gebeurd (zelfde opmaak als in het voorraadsysteem). */
export function OrderStatusTimeline({ orderId }: { orderId: string }) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? 'nl') as AppLanguage;
  const { data: all = [] } = useOrderMessages(orderId);
  const { data: profiles = [] } = useProfiles();
  const byId = new Map(profiles.map((p) => [p.id, p]));
  const events = all.filter((m) => m.kind === 'status');

  return (
    <Card>
      <CardHeader title={t('order.statusTimeline')} />
      <CardBody>
        {events.length === 0 ? (
          <p className="text-sm text-navy-400">{t('order.statusTimelineEmpty')}</p>
        ) : (
          <ol className="flex flex-col">
            {events.map((m, i) => {
              const Icon = iconFor(m);
              const who = m.author_id ? byId.get(m.author_id)?.full_name : undefined;
              return (
                <li
                  key={m.id}
                  className="relative grid grid-cols-[28px_minmax(0,1fr)] items-center gap-3 py-[7px] text-sm"
                >
                  <span
                    aria-hidden
                    className={
                      'absolute left-[13px] w-0.5 bg-line ' +
                      (events.length === 1
                        ? 'hidden'
                        : i === 0
                          ? 'bottom-0 top-1/2'
                          : i === events.length - 1
                            ? 'bottom-1/2 top-0'
                            : 'bottom-0 top-0')
                    }
                  />
                  <span className="relative z-[1] flex h-7 w-7 items-center justify-center rounded-full border border-line bg-navy-50 text-navy-500">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-navy-800">{m.body}</p>
                    <p
                      className="text-[13px] tabular-nums text-navy-400"
                      title={formatDateTime(m.created_at, lang)}
                    >
                      {formatDate(m.created_at, lang, 'd MMM yyyy · HH:mm')}
                      {who ? ` · ${who}` : ''}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}
