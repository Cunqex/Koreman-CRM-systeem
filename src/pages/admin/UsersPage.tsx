import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Mail, RefreshCw, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/features/auth/SessionProvider';
import { formatDate } from '@/lib/format';
import type { AppLanguage } from '@/lib/format';
import type { ProfileRow, UserRole } from '@/types/database';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  type Column,
} from '@/components/ui';

const ROLE_TONE: Record<UserRole, 'navy' | 'blue' | 'purple'> = {
  admin: 'navy',
  agent: 'blue',
  subagent: 'purple',
};

export function UsersPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? 'nl') as AppLanguage;
  const { profile } = useSession();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<ProfileRow | null>(null);
  const [editTarget, setEditTarget] = useState<ProfileRow | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);

  const { data: users = [], isLoading, error } = useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from('profiles')
        .select('*')
        .order('role')
        .order('full_name');
      if (queryError) throw queryError;
      return data;
    },
  });

  const agents = useMemo(
    () => users.filter((user) => user.role === 'agent'),
    [users],
  );

  const nameById = useMemo(
    () => new Map(users.map((user) => [user.id, user.full_name])),
    [users],
  );

  const setActive = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ is_active: active })
        .eq('id', id);
      if (updateError) throw updateError;
    },
    onSuccess: () => {
      setToggleTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const saveRole = useMutation({
    mutationFn: async (values: {
      id: string;
      role: UserRole;
      parent_agent_id: string | null;
    }) => {
      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          role: values.role,
          parent_agent_id:
            values.role === 'subagent' ? values.parent_agent_id : null,
        })
        .eq('id', values.id);
      if (updateError) throw updateError;
    },
    onSuccess: () => {
      setEditTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const columns: Column<ProfileRow>[] = [
    {
      key: 'name',
      header: t('users.fullName'),
      sortValue: (row) => row.full_name,
      cell: (row) => (
        <div>
          <p className="font-medium text-navy-900">{row.full_name}</p>
          <p className="text-xs text-navy-400">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('users.role'),
      sortValue: (row) => row.role,
      cell: (row) => (
        <Badge tone={ROLE_TONE[row.role]}>{t(`roles.${row.role}`)}</Badge>
      ),
    },
    {
      key: 'parent',
      header: t('users.parentAgent'),
      sortValue: (row) =>
        row.parent_agent_id ? (nameById.get(row.parent_agent_id) ?? '') : '',
      cell: (row) =>
        row.parent_agent_id ? (
          (nameById.get(row.parent_agent_id) ?? '—')
        ) : (
          <span className="text-navy-300">—</span>
        ),
    },
    {
      key: 'company',
      header: t('architect.companyName'),
      sortValue: (row) => row.company_name ?? '',
      cell: (row) => row.company_name ?? <span className="text-navy-300">—</span>,
    },
    {
      key: 'created',
      header: t('common.created'),
      sortValue: (row) => row.created_at,
      cell: (row) => formatDate(row.created_at, lang),
    },
    {
      key: 'active',
      header: t('users.isActive'),
      sortValue: (row) => (row.is_active ? 1 : 0),
      cell: (row) =>
        row.is_active ? (
          <Badge tone="green">{t('common.yes')}</Badge>
        ) : (
          <Badge tone="red">{t('common.no')}</Badge>
        ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      sortable: false,
      cell: (row) => (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => setEditTarget(row)}>
            {t('common.edit')}
          </Button>
          {row.id === profile?.id ? null : (
            <Button
              size="sm"
              variant={row.is_active ? 'danger' : 'secondary'}
              onClick={() => setToggleTarget(row)}
            >
              {row.is_active ? t('users.deactivate') : t('users.activate')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('users.title')}
        search={{ value: search, onChange: setSearch }}
        action={
          <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setInviteOpen(true)}>
            {t('users.add')}
          </Button>
        }
      />

      {feedback ? (
        <Alert tone="success" className="mb-4">
          {feedback}
        </Alert>
      ) : null}

      {created ? <CreatedCredentials {...created} onDismiss={() => setCreated(null)} /> : null}

      <Card>
        <DataTable
          columns={columns}
          rows={users}
          rowKey={(row) => row.id}
          loading={isLoading}
          error={error}
          search={search}
          initialSort={{ key: 'name', dir: 'asc' }}
        />
      </Card>

      <InviteDialog
        open={inviteOpen}
        agents={agents}
        onClose={() => setInviteOpen(false)}
        onInvited={(result) => {
          setInviteOpen(false);
          if (result.mode === 'password' && result.password) {
            setFeedback(null);
            setCreated({ email: result.email, password: result.password });
          } else {
            setCreated(null);
            setFeedback(t('users.inviteSent'));
          }
          void queryClient.invalidateQueries({ queryKey: ['users'] });
        }}
      />

      <EditRoleDialog
        target={editTarget}
        agents={agents}
        onClose={() => setEditTarget(null)}
        onSave={(values) => saveRole.mutate(values)}
        saving={saveRole.isPending}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        title={
          toggleTarget?.is_active ? t('users.deactivate') : t('users.activate')
        }
        description={
          toggleTarget?.is_active ? t('users.deactivateWarning') : undefined
        }
        danger={toggleTarget?.is_active}
        loading={setActive.isPending}
        onConfirm={() => {
          if (!toggleTarget) return;
          setActive.mutate({
            id: toggleTarget.id,
            active: !toggleTarget.is_active,
          });
        }}
      />
    </>
  );
}

function InviteDialog({
  open,
  agents,
  onClose,
  onInvited,
}: {
  open: boolean;
  agents: ProfileRow[];
  onClose: () => void;
  onInvited: (result: { mode: CreateMode; email: string; password?: string }) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<CreateMode>('password');
  const [password, setPassword] = useState(() => generatePassword());
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('agent');
  const [parent, setParent] = useState('');
  const [company, setCompany] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function invite() {
    setBusy(true);
    setError(null);

    const { data, error: invokeError } = await supabase.functions.invoke(
      'invite-user',
      {
        body: {
          email,
          full_name: fullName,
          role,
          company_name: company || null,
          phone: phone || null,
          parent_agent_id: role === 'subagent' ? parent : null,
          mode,
          password: mode === 'password' ? password : undefined,
          redirect_to: `${window.location.origin}${window.location.pathname}#/wachtwoord-herstellen`,
        },
      },
    );

    setBusy(false);

    const failure =
      (data as { error?: string } | null)?.error ??
      (await readFunctionError(invokeError));
    if (failure) {
      setError(failure);
      return;
    }

    const result = {
      mode,
      email: email.trim().toLowerCase(),
      password: mode === 'password' ? password : undefined,
    };
    setEmail('');
    setFullName('');
    setCompany('');
    setPhone('');
    setParent('');
    setRole('agent');
    setPassword(generatePassword());
    onInvited(result);
  }

  const invalid =
    !email.includes('@') ||
    (mode === 'password' && password.length < 10) ||
    fullName.trim().length < 2 ||
    (role === 'subagent' && !parent);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('users.add')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void invite()} loading={busy} disabled={invalid}>
            {mode === 'password' ? t('users.create') : t('users.invite')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert tone="error">{error}</Alert> : null}

        <div className="grid grid-cols-2 gap-2 rounded-xl bg-canvas p-1" role="radiogroup">
          {(
            [
              { value: 'password', icon: <KeyRound className="h-4 w-4" />, label: t('users.modePassword') },
              { value: 'invite', icon: <Mail className="h-4 w-4" />, label: t('users.modeInvite') },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={mode === option.value}
              onClick={() => setMode(option.value)}
              className={
                'flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ' +
                (mode === option.value
                  ? 'bg-navy-900 text-white'
                  : 'text-navy-500 hover:text-navy-900')
              }
            >
              {option.icon}
              {option.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-navy-400">
          {mode === 'password' ? t('users.modePasswordHelp') : t('users.modeInviteHelp')}
        </p>

        <Field label={t('auth.email')} htmlFor="invite-email" required>
          <Input
            id="invite-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>

        <Field label={t('users.fullName')} htmlFor="invite-name" required>
          <Input
            id="invite-name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </Field>

        <Field label={t('architect.companyName')} htmlFor="invite-company">
          <Input
            id="invite-company"
            value={company}
            onChange={(event) => setCompany(event.target.value)}
          />
        </Field>

        <Field label={t('architect.phone')} htmlFor="invite-phone">
          <Input
            id="invite-phone"
            type="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </Field>

        <Field label={t('users.role')} htmlFor="invite-role" required>
          <Select
            id="invite-role"
            value={role}
            onChange={(event) => setRole(event.target.value as UserRole)}
          >
            <option value="agent">{t('roles.agent')}</option>
            <option value="subagent">{t('roles.subagent')}</option>
            <option value="admin">{t('roles.admin')}</option>
          </Select>
        </Field>

        {role === 'subagent' ? (
          <Field label={t('users.parentAgent')} htmlFor="invite-parent" required>
            <Select
              id="invite-parent"
              value={parent}
              onChange={(event) => setParent(event.target.value)}
            >
              <option value="">—</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.full_name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {mode === 'password' ? (
          <Field label={t('auth.password')} htmlFor="invite-password" required>
            <div className="flex gap-2">
              <Input
                id="invite-password"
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
            {password.length > 0 && password.length < 10 ? (
              <p className="mt-1 text-xs text-status-redfg">{t('auth.passwordTooShort')}</p>
            ) : null}
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

function EditRoleDialog({
  target,
  agents,
  onClose,
  onSave,
  saving,
}: {
  target: ProfileRow | null;
  agents: ProfileRow[];
  onClose: () => void;
  onSave: (values: {
    id: string;
    role: UserRole;
    parent_agent_id: string | null;
  }) => void;
  saving: boolean;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState<UserRole>(target?.role ?? 'agent');
  const [parent, setParent] = useState(target?.parent_agent_id ?? '');
  const [touchedId, setTouchedId] = useState<string | null>(null);

  // De dialoog wordt hergebruikt; bij een andere gebruiker de velden resetten.
  if (target && touchedId !== target.id) {
    setTouchedId(target.id);
    setRole(target.role);
    setParent(target.parent_agent_id ?? '');
  }

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target?.full_name ?? ''}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={saving}
            disabled={role === 'subagent' && !parent}
            onClick={() =>
              target &&
              onSave({
                id: target.id,
                role,
                parent_agent_id: parent || null,
              })
            }
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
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
          <Field label={t('users.parentAgent')} htmlFor="edit-parent" required>
            <Select
              id="edit-parent"
              value={parent}
              onChange={(event) => setParent(event.target.value)}
            >
              <option value="">—</option>
              {agents
                .filter((agent) => agent.id !== target?.id)
                .map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.full_name}
                  </option>
                ))}
            </Select>
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

type CreateMode = 'invite' | 'password';

// Leesbaar maar sterk: geen verwarrende tekens als 0/O en 1/l/I. Bevat altijd
// minstens één kleine letter, hoofdletter, cijfer en symbool, zodat het door
// de wachtwoordeisen van Supabase komt.
function generatePassword(length = 14) {
  const groups = [
    'abcdefghijkmnpqrstuvwxyz',
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    '23456789',
    '!@#$%',
  ];
  const all = groups.join('');
  const random = (max: number) => {
    const value = new Uint32Array(1);
    crypto.getRandomValues(value);
    return value[0] % max;
  };
  const chars = groups.map((group) => group[random(group.length)]);
  while (chars.length < length) chars.push(all[random(all.length)]);
  // Door elkaar husselen zodat de vaste tekens niet altijd vooraan staan.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = random(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

// supabase.functions.invoke geeft bij een 4xx alleen "non-2xx status code";
// de echte melding zit in de response-body.
async function readFunctionError(error: unknown): Promise<string | null> {
  if (!error) return null;
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === 'function') {
    try {
      const body = (await context.json()) as { error?: string };
      if (body?.error) return body.error;
    } catch {
      // geen JSON-body; val terug op de algemene melding
    }
  }
  return (error as { message?: string }).message ?? 'Onbekende fout';
}

function CreatedCredentials({
  email,
  password,
  onDismiss,
}: {
  email: string;
  password: string;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(
        `${t('auth.email')}: ${email}\n${t('auth.password')}: ${password}\n${window.location.origin}${window.location.pathname}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Alert tone="success" title={t('users.createdTitle')} className="mb-4">
      <p className="mb-2">{t('users.createdHelp')}</p>
      <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="font-medium">{t('auth.email')}</dt>
        <dd className="break-all">{email}</dd>
        <dt className="font-medium">{t('auth.password')}</dt>
        <dd className="break-all font-mono">{password}</dd>
      </dl>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>
          {copied ? t('users.copied') : t('users.copyCredentials')}
        </Button>
        <Button size="sm" variant="secondary" onClick={onDismiss}>
          {t('common.close')}
        </Button>
      </div>
    </Alert>
  );
}
