import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2, Unlink, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useProfiles } from '@/features/architects/queries';
import type { ProfileRow } from '@/types/database';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  Modal,
  Select,
} from '@/components/ui';
import { AddUserDialog, CreatedCredentials } from './AddUserDialog';

/** Subagenten van een hoofdagent: overzicht, nieuwe toevoegen, bestaande koppelen. */
export function SubagentsCard({ agent }: { agent: ProfileRow }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: profiles = [] } = useProfiles();
  const [addOpen, setAddOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkId, setLinkId] = useState('');
  const [unlinkTarget, setUnlinkTarget] = useState<ProfileRow | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [invited, setInvited] = useState(false);

  const subagents = profiles.filter((p) => p.parent_agent_id === agent.id);

  // Te koppelen: andere agenten/subagenten die zelf geen subagenten hebben
  // (één niveau diep) en nog niet onder deze agent hangen.
  const candidates = useMemo(
    () =>
      profiles.filter(
        (p) =>
          (p.role === 'agent' || p.role === 'subagent') &&
          !p.is_house_account &&
          p.id !== agent.id &&
          p.parent_agent_id !== agent.id &&
          !profiles.some((child) => child.parent_agent_id === p.id),
      ),
    [profiles, agent.id],
  );

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['profiles'] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const link = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('profiles')
        .update({ role: 'subagent', parent_agent_id: agent.id })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      setLinkOpen(false);
      setLinkId('');
      refresh();
    },
  });

  const unlink = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('profiles')
        .update({ role: 'agent', parent_agent_id: null })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      setUnlinkTarget(null);
      refresh();
    },
  });

  const selected = candidates.find((c) => c.id === linkId);

  return (
    <Card className="mb-4">
      <CardHeader
        title={t('nav.subagents')}
        description={t('subagents.help', { name: agent.full_name })}
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              icon={<Link2 className="h-4 w-4" />}
              onClick={() => setLinkOpen(true)}
            >
              {t('subagents.linkExisting')}
            </Button>
            <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setAddOpen(true)}>
              {t('subagents.add')}
            </Button>
          </div>
        }
      />
      <CardBody className="space-y-3">
        {invited ? <Alert tone="success">{t('users.inviteSent')}</Alert> : null}
        {created ? <CreatedCredentials {...created} onDismiss={() => setCreated(null)} /> : null}
        {unlink.error ? <Alert tone="error">{(unlink.error as Error).message}</Alert> : null}

        {subagents.length === 0 ? (
          <p className="text-sm text-navy-400">{t('subagents.none')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {subagents.map((sub) => (
              <li key={sub.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div>
                  <Link
                    to={`/agenten/${sub.id}`}
                    className="font-medium text-navy-900 hover:underline"
                  >
                    {sub.full_name}
                  </Link>
                  <p className="text-xs text-navy-400">
                    {[sub.company_name, sub.email].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {sub.is_active ? null : <Badge tone="red">{t('users.deactivate')}</Badge>}
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Unlink className="h-4 w-4" />}
                    onClick={() => setUnlinkTarget(sub)}
                  >
                    {t('subagents.unlink')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>

      <AddUserDialog
        open={addOpen}
        defaultRole="subagent"
        defaultParent={agent.id}
        agents={profiles.filter((p) => p.role === 'agent' && !p.is_house_account)}
        onClose={() => setAddOpen(false)}
        onInvited={(result) => {
          setAddOpen(false);
          if (result.mode === 'password' && result.password) {
            setInvited(false);
            setCreated({ email: result.email, password: result.password });
          } else {
            setCreated(null);
            setInvited(true);
          }
          refresh();
        }}
      />

      <Modal
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        title={t('subagents.linkTitle', { name: agent.full_name })}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setLinkOpen(false)}
              disabled={link.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button loading={link.isPending} disabled={!linkId} onClick={() => link.mutate(linkId)}>
              {t('subagents.link')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {link.error ? <Alert tone="error">{(link.error as Error).message}</Alert> : null}
          {candidates.length === 0 ? (
            <p className="text-sm text-navy-400">{t('subagents.noCandidates')}</p>
          ) : (
            <Field label={t('subagents.choose')} htmlFor="link-subagent" required>
              <Select
                id="link-subagent"
                value={linkId}
                onChange={(event) => setLinkId(event.target.value)}
              >
                <option value="">—</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name}
                    {c.company_name && c.company_name !== c.full_name ? ` (${c.company_name})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {selected?.parent_agent_id ? (
            <Alert tone="warning">
              {t('subagents.moveWarning', {
                name: selected.full_name,
                from: profiles.find((p) => p.id === selected.parent_agent_id)?.full_name ?? '',
              })}
            </Alert>
          ) : null}
          <p className="text-xs text-navy-400">{t('subagents.linkHelp')}</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(unlinkTarget)}
        onClose={() => setUnlinkTarget(null)}
        onConfirm={() => {
          if (unlinkTarget) return unlink.mutateAsync(unlinkTarget.id);
        }}
        title={t('subagents.unlinkTitle', { name: unlinkTarget?.full_name ?? '' })}
        description={t('subagents.unlinkHelp', { name: agent.full_name })}
        confirmLabel={t('subagents.unlink')}
        loading={unlink.isPending}
      />
    </Card>
  );
}
