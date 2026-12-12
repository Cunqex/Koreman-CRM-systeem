import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useArchitects, useProfiles } from '@/features/architects/queries';
import type { OrderRow } from '@/types/database';
import { Alert, Button, Field, Input, Modal, Select } from '@/components/ui';

type Props = {
  open: boolean;
  onClose: () => void;
  order: Pick<
    OrderRow,
    'id' | 'agent_id' | 'architect_id' | 'project_id' | 'reference' | 'paid_at'
  >;
};

/** Koreman: achteraf agent, architect en referentie van een order wijzigen. */
export function EditOrderLinksDialog({ open, onClose, order }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: profiles = [] } = useProfiles();
  const { data: architects = [] } = useArchitects();

  const [agentId, setAgentId] = useState(order.agent_id);
  const [architectId, setArchitectId] = useState(order.architect_id ?? '');
  const [reference, setReference] = useState(order.reference ?? '');

  useEffect(() => {
    if (open) {
      setAgentId(order.agent_id);
      setArchitectId(order.architect_id ?? '');
      setReference(order.reference ?? '');
    }
  }, [open, order.agent_id, order.architect_id, order.reference]);

  const agents = useMemo(
    () =>
      profiles
        .filter((p) => p.role !== 'admin' && (p.is_active || p.id === order.agent_id))
        .sort((a, b) => label(a).localeCompare(label(b))),
    [profiles, order.agent_id],
  );
  const sortedArchitects = useMemo(
    () =>
      [...architects].sort((a, b) =>
        (a.company_name || a.last_name).localeCompare(b.company_name || b.last_name),
      ),
    [architects],
  );

  const architect = architects.find((a) => a.id === architectId);
  const paid = Boolean(order.paid_at);
  const agentChanged = agentId !== order.agent_id;
  const architectChanged = architectId !== (order.architect_id ?? '');
  const referenceChanged = reference.trim() !== (order.reference ?? '');
  const dirty = agentChanged || architectChanged || referenceChanged;

  const save = useMutation({
    mutationFn: async () => {
      const patch: Record<string, unknown> = { reference: reference.trim() || null };
      if (!paid) {
        patch.agent_id = agentId;
        patch.architect_id = architectId;
        // Een project hoort bij de architect; bij een andere architect vervalt het.
        if (architectChanged) patch.project_id = null;
      }
      const { error } = await supabase.from('orders').update(patch).eq('id', order.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['order', order.id] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['commission-calc', order.id] });
      void queryClient.invalidateQueries({ queryKey: ['commission-entries', order.id] });
      onClose();
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('order.editLinks')}
      description={t('order.editLinksHelp')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!dirty || !architectId}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="error">{(save.error as Error).message}</Alert> : null}
        {paid ? <Alert tone="info">{t('order.editLinksPaid')}</Alert> : null}

        <Field label={t('roles.agent')} htmlFor="edit-agent">
          <Select
            id="edit-agent"
            value={agentId}
            disabled={paid}
            onChange={(e) => setAgentId(e.target.value)}
          >
            {agents.map((p) => {
              const parent = p.parent_agent_id
                ? profiles.find((x) => x.id === p.parent_agent_id)
                : undefined;
              return (
                <option key={p.id} value={p.id}>
                  {label(p)}
                  {parent ? ` (${t('order.subagentOf', { name: label(parent) })})` : ''}
                </option>
              );
            })}
          </Select>
        </Field>

        <Field label={t('architect.one')} htmlFor="edit-architect">
          <Select
            id="edit-architect"
            value={architectId}
            disabled={paid}
            onChange={(e) => setArchitectId(e.target.value)}
          >
            {sortedArchitects.map((a) => (
              <option key={a.id} value={a.id}>
                {a.company_name || `${a.first_name} ${a.last_name}`}
                {a.company_name ? ` (${a.first_name} ${a.last_name})` : ''}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('order.reference')} htmlFor="edit-reference">
          <Input
            id="edit-reference"
            value={reference}
            placeholder={t('catalog.referencePlaceholder')}
            onChange={(e) => setReference(e.target.value)}
          />
        </Field>

        {!paid && architect && architect.claim_status !== 'agent' ? (
          <Alert tone="warning">
            {t('order.editLinksNoClaim', {
              name: architect.company_name || `${architect.first_name} ${architect.last_name}`,
            })}{' '}
            <Link to={`/architecten/${architect.id}`} className="font-medium underline">
              {t('order.openArchitect')}
            </Link>
          </Alert>
        ) : null}
      </div>
    </Modal>
  );
}

function label(p: { full_name: string; company_name: string | null }) {
  return p.company_name && p.company_name !== p.full_name
    ? `${p.full_name} · ${p.company_name}`
    : p.full_name;
}
