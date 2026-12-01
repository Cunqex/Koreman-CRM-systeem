import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { AddUserDialog, CreatedCredentials } from '@/features/users/AddUserDialog';
import { DeleteUserDialog, EditRoleDialog, SetPasswordDialog } from '@/features/users/UserActions';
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
  PageHeader,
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
  const [deleteTarget, setDeleteTarget] = useState<ProfileRow | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<ProfileRow | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    email: string;
    password: string;
  } | null>(null);

  const {
    data: users = [],
    isLoading,
    error,
  } = useQuery({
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

  const agents = useMemo(() => users.filter((user) => user.role === 'agent'), [users]);

  const nameById = useMemo(() => new Map(users.map((user) => [user.id, user.full_name])), [users]);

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

  const columns: Column<ProfileRow>[] = [
    {
      key: 'name',
      header: t('users.fullName'),
      sortValue: (row) => row.full_name,
      cell: (row) => (
        <div>
          <p className="font-medium text-navy-900">
            {row.full_name}
            {row.is_house_account ? (
              <Badge tone="navy" className="ml-2">
                {t('users.houseAccount')}
              </Badge>
            ) : null}
          </p>
          <p className="text-xs text-navy-400">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('users.role'),
      sortValue: (row) => row.role,
      cell: (row) => <Badge tone={ROLE_TONE[row.role]}>{t(`roles.${row.role}`)}</Badge>,
    },
    {
      key: 'parent',
      header: t('users.parentAgent'),
      sortValue: (row) => (row.parent_agent_id ? (nameById.get(row.parent_agent_id) ?? '') : ''),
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
      cell: (row) =>
        row.is_house_account ? null : (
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
            {row.role === 'admin' ? null : (
              <Button size="sm" variant="secondary" onClick={() => setPasswordTarget(row)}>
                {t('users.setPassword')}
              </Button>
            )}
            {row.role === 'admin' ? null : (
              <Button size="sm" variant="secondary" onClick={() => setDeleteTarget(row)}>
                {t('users.delete')}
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

      <AddUserDialog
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
          void queryClient.invalidateQueries({ queryKey: ['profiles'] });
        }}
      />

      <EditRoleDialog target={editTarget} onClose={() => setEditTarget(null)} />
      <DeleteUserDialog target={deleteTarget} onClose={() => setDeleteTarget(null)} />
      <SetPasswordDialog target={passwordTarget} onClose={() => setPasswordTarget(null)} />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        title={toggleTarget?.is_active ? t('users.deactivate') : t('users.activate')}
        description={toggleTarget?.is_active ? t('users.deactivateWarning') : undefined}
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
