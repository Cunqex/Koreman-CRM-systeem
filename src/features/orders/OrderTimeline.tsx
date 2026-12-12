import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/features/auth/SessionProvider';
import { useProfiles } from '@/features/architects/queries';
import { formatDateTime, type AppLanguage } from '@/lib/format';
import type { OrderMessageRow } from '@/types/database';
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

/** Berichten en statuswijzigingen per order, van beide kanten. */
export function OrderTimeline({ orderId }: { orderId: string }) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? 'nl') as AppLanguage;
  const queryClient = useQueryClient();
  const { profile } = useSession();
  const { data: messages = [] } = useOrderMessages(orderId);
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
        <ol className="space-y-3">
          {messages.map((m) => {
            const author = m.author_id ? byId.get(m.author_id) : undefined;
            const fromKoreman = author?.role === 'admin';
            const mine = m.author_id === profile?.id;
            if (m.kind === 'status') {
              return (
                <li key={m.id} className="flex items-center gap-2 text-xs text-navy-400">
                  <span className="h-px flex-1 bg-line" />
                  <span>
                    {m.body} · {formatDateTime(m.created_at, lang)}
                  </span>
                  <span className="h-px flex-1 bg-line" />
                </li>
              );
            }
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
