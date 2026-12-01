import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useProfiles } from '@/features/architects/queries';
import type { ProfileRow, UserRole } from '@/types/database';
import { RefreshCw } from 'lucide-react';
import { Alert, Button, ConfirmDialog, Field, Input, Modal, Select } from '@/components/ui';
import { CreatedCredentials, generatePassword } from './AddUserDialog';

function useRefreshUsers() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['profiles'] });
  };
}

/** Rol en hoofdagent wijzigen (agent ↔ subagent, of Koreman). */
export function EditRoleDialog({
  target,
  onClose,
}: {
  target: ProfileRow | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefreshUsers();
  const { data: profiles = [] } = useProfiles();
  const [role, setRole] = useState<UserRole>(target?.role ?? 'agent');
  const [parent, setParent] = useState(target?.parent_agent_id ?? '');
  const [touchedId, setTouchedId] = useState<string | null>(null);

  // De dialoog wordt hergebruikt; bij een andere gebruiker de velden resetten.
  if (target && touchedId !== target.id) {
    setTouchedId(target.id);
    setRole(target.role);
    setParent(target.parent_agent_id ?? '');
  }

  const hasSubagents = target ? profiles.some((p) => p.parent_agent_id === target.id) : false;
  const parents = profiles.filter(
    (p) => p.role === 'agent' && !p.is_house_account && p.id !== target?.id,
  );

  const save = useMutation({
    mutationFn: async () => {
      if (!target) return;
      const { error } = await supabase
        .from('profiles')
        .update({ role, parent_agent_id: role === 'subagent' ? parent || null : null })
        .eq('id', target.id);
      if (error) throw error;
    },
    onSuccess: () => {
      refresh();
      onClose();
    },
  });

  const blocked = role === 'subagent' && (hasSubagents || !parent);

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={t('users.editTitle', { name: target?.full_name ?? '' })}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button loading={save.isPending} disabled={blocked} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="error">{(save.error as Error).message}</Alert> : null}
        <Field label={t('users.role')} htmlFor="edit-role" required>
          <Select
            id="edit-role"
            value={role}
            onChange={(event) => setRole(event.target.value as UserRole)}
          >
            <option value="agent">{t('roles.agent')}</option>
            <option value="subagent">{t('roles.subagent')}</option>
            <option value="admin">{t('roles.admin')}</option>
          </Select>
        </Field>

        {role === 'subagent' ? (
          hasSubagents ? (
            <Alert tone="warning">{t('users.hasSubagents')}</Alert>
          ) : (
            <Field label={t('users.parentAgent')} htmlFor="edit-parent" required>
              <Select
                id="edit-parent"
                value={parent}
                onChange={(event) => setParent(event.target.value)}
              >
                <option value="">—</option>
                {parents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.full_name}
                  </option>
                ))}
              </Select>
            </Field>
          )
        ) : null}

        {role === 'admin' && target?.role !== 'admin' ? (
          <Alert tone="warning">{t('users.adminWarning')}</Alert>
        ) : null}
      </div>
    </Modal>
  );
}

/** Definitief verwijderen. Kan alleen als er nog niets aan het account hangt. */
export function DeleteUserDialog({
  target,
  onClose,
  onDeleted,
}: {
  target: ProfileRow | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefreshUsers();
  const [error, setError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: async () => {
      if (!target) return;
      const { data, error: invokeError } = await supabase.functions.invoke('delete-user', {
        body: { user_id: target.id },
      });
      const message =
        (data as { error?: string } | null)?.error ?? (await readFunctionError(invokeError));
      if (message) throw new Error(message);
    },
    onSuccess: () => {
      refresh();
      setError(null);
      onClose();
      onDeleted?.();
    },
    onError: (err) => setError((err as Error).message),
  });

  return (
    <ConfirmDialog
      open={Boolean(target)}
      onClose={() => {
        setError(null);
        onClose();
      }}
      onConfirm={() => remove.mutateAsync().catch(() => undefined)}
      title={t('users.deleteTitle', { name: target?.full_name ?? '' })}
      description={error ?? t('users.deleteHelp')}
      confirmLabel={t('users.delete')}
      danger
      loading={remove.isPending}
    />
  );
}

/** Koreman stelt een nieuw wachtwoord in en ziet het één keer. */
export function SetPasswordDialog({
  target,
  onClose,
}: {
  target: ProfileRow | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState(() => generatePassword());
  const [done, setDone] = useState<{ email: string; password: string } | null>(null);
  const [touchedId, setTouchedId] = useState<string | null>(null);

  if (target && touchedId !== target.id) {
    setTouchedId(target.id);
    setPassword(generatePassword());
    setDone(null);
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!target) return;
      const { data, error } = await supabase.functions.invoke('set-user-password', {
        body: { user_id: target.id, password },
      });
      const message =
        (data as { error?: string } | null)?.error ?? (await readFunctionError(error));
      if (message) throw new Error(message);
      setDone({ email: target.email, password });
    },
  });

  const close = () => {
    setDone(null);
    save.reset();
    onClose();
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={close}
      title={t('users.setPasswordTitle', { name: target?.full_name ?? '' })}
      closeLabel={t('common.close')}
      footer={
        done ? (
          <Button onClick={close}>{t('common.close')}</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={close} disabled={save.isPending}>
              {t('common.cancel')}
            </Button>
            <Button
              loading={save.isPending}
              disabled={password.length < 10}
              onClick={() => save.mutate()}
            >
              {t('users.setPassword')}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <CreatedCredentials {...done} onDismiss={close} />
      ) : (
        <div className="space-y-4">
          {save.error ? <Alert tone="error">{(save.error as Error).message}</Alert> : null}
          <p className="text-sm text-navy-500">{t('users.setPasswordHelp')}</p>
          <Field label={t('auth.password')} htmlFor="set-password" required>
            <div className="flex gap-2">
              <Input
                id="set-password"
                value={password}
                autoComplete="new-password"
                onChange={(event) => setPassword(event.target.value)}
                className="font-mono"
              />
              <Button
                type="button"
                variant="secondary"
                icon={<RefreshCw className="h-4 w-4" />}
                onClick={() => setPassword(generatePassword())}
                aria-label={t('users.generatePassword')}
                title={t('users.generatePassword')}
              />
            </div>
          </Field>
        </div>
      )}
    </Modal>
  );
}

async function readFunctionError(error: unknown): Promise<string | null> {
  if (!error) return null;
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === 'function') {
    try {
      const body = (await context.json()) as { error?: string };
      if (body?.error) return body.error;
    } catch {
      // geen JSON-body
    }
  }
  return (error as { message?: string }).message ?? 'Onbekende fout';
}
