import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ImageOff, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/features/auth/SessionProvider';
import { useArchitects, useProfiles, useProjects } from '@/features/architects/queries';
import { useCart } from '@/features/catalog/cart';
import { SketchList } from '@/features/catalog/Sketches';
import {
  useCatalogSettings,
  useConstructionMethods,
  useDesignPrices,
  useDesigns,
} from '@/features/catalog/queries';
import { colorModeOf, estimateLine } from '@/features/catalog/pricing';
import { money } from '@/lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui';

export function CartPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAdmin, profile } = useSession();
  const cart = useCart();
  const { data: designs = [] } = useDesigns();
  const { data: methods = [] } = useConstructionMethods();
  const { data: prices = [] } = useDesignPrices();
  const { data: settings } = useCatalogSettings();
  const { data: architects = [] } = useArchitects();
  const { data: profiles = [] } = useProfiles();

  // Hoofdagent: kies eerst voor wie (jijzelf of een subagent), dan de architect.
  // Admin: kies optioneel een agent om de architectenlijst te filteren.
  const agentOptions = useMemo(() => {
    if (!profile) return [];
    if (isAdmin) {
      return profiles.filter((p) => p.is_active && (p.role === 'agent' || p.role === 'subagent'));
    }
    if (profile.role !== 'agent') return [];
    const subs = profiles.filter((p) => p.is_active && p.parent_agent_id === profile.id);
    return subs.length > 0 ? [profile, ...subs] : [];
  }, [profiles, profile, isAdmin]);

  const [agentId, setAgentId] = useState<string | null>(null);
  const selectedAgent = agentId ?? (isAdmin ? '' : (profile?.id ?? ''));
  const [architectId, setArchitectId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const { data: projects = [] } = useProjects(architectId || undefined);

  const surcharge = Number(settings?.custom_surcharge_pct ?? 10);

  const rows = useMemo(
    () =>
      cart.lines.map((line) => {
        const design = designs.find((d) => d.id === line.designId);
        const method = methods.find((m) => m.id === line.constructionId);
        const price = prices.find(
          (p) => p.design_id === line.designId && p.construction_id === line.constructionId,
        );
        const estimate = design
          ? estimateLine(design, line, price ? Number(price.price_per_m2) : undefined, surcharge)
          : null;
        return { line, design, method, estimate };
      }),
    [cart.lines, designs, methods, prices, surcharge],
  );

  const total = rows.reduce((sum, r) => sum + (r.estimate?.total ?? 0), 0);
  const sortedArchitects = [...architects]
    .filter((a) => a.status !== 'inactief')
    .filter((a) => agentOptions.length === 0 || !selectedAgent || a.agent_id === selectedAgent)
    .sort((a, b) =>
      (a.company_name || `${a.first_name} ${a.last_name}`).localeCompare(
        b.company_name || `${b.first_name} ${b.last_name}`,
      ),
    );

  const place = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('place_order', {
        p_architect_id: architectId,
        p_project_id: projectId || null,
        p_reference: reference,
        p_notes: notes,
        p_lines: cart.lines.map((l) => ({
          design_id: l.designId,
          construction_id: l.constructionId,
          width_cm: l.widthCm,
          length_cm: l.lengthCm,
          shape: l.shape,
          color_mode: colorModeOf(l),
          color_ars: l.colorArs ?? '',
          color_koreman: l.colorKoreman ?? '',
          pile_height: l.pileHeight ?? '',
          material: l.material ?? '',
          quantity: l.quantity,
          notes: l.notes ?? '',
          attachments: l.sketches ?? [],
        })),
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (orderId) => {
      cart.clear();
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      navigate(`/orders/${orderId}`);
    },
  });

  return (
    <>
      <PageHeader
        title={t('catalog.cart')}
        description={t('catalog.cartSubtitle')}
        action={
          <Button
            variant="secondary"
            icon={<Plus className="h-4 w-4" />}
            onClick={() => navigate('/bestellen')}
          >
            {t('catalog.addMore')}
          </Button>
        }
      />

      {cart.lines.length === 0 ? (
        <Card>
          <EmptyState
            title={t('catalog.cartEmpty')}
            description={t('catalog.cartEmptyBody')}
            action={<Button onClick={() => navigate('/bestellen')}>{t('catalog.title')}</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {rows.map(({ line, design, method, estimate }) => (
              <Card key={line.key}>
                <CardBody className="flex gap-4">
                  <div className="h-24 w-20 shrink-0 overflow-hidden rounded-lg bg-canvas">
                    {design?.images[0] ? (
                      <img src={design.images[0]} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-navy-300">
                        <ImageOff className="h-5 w-5" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-navy-900">
                          {design?.name ?? t('catalog.unknownDesign')}
                          {line.quantity > 1 ? ` × ${line.quantity}` : ''}
                        </p>
                        <p className="text-sm text-navy-500">
                          {[
                            method?.name,
                            `${line.widthCm} × ${line.lengthCm} cm`,
                            t(`shape.${line.shape}`),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        <p className="text-xs text-navy-400">
                          {[
                            line.colorArs && `ARS ${line.colorArs}`,
                            line.colorKoreman && `Koreman ${line.colorKoreman}`,
                            line.pileHeight && `${t('catalog.pileHeight')} ${line.pileHeight}`,
                            line.material,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {line.notes ? (
                          <p className="mt-1 text-xs text-navy-500">{line.notes}</p>
                        ) : null}
                        <SketchList files={line.sketches} />
                      </div>
                      <p className="text-lg font-semibold tabular-nums text-navy-900">
                        {estimate?.total != null ? money(estimate.total) : '—'}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {estimate?.reasons.map((r) => (
                        <Badge key={r} tone="amber">
                          {t(`catalog.reason.${r}`)}
                        </Badge>
                      ))}
                      <span className="flex-1" />
                      <Link
                        to={`/bestellen/${line.designId}?regel=${line.key}`}
                        className="inline-flex items-center gap-1 text-sm text-accent-blue hover:underline"
                      >
                        <Pencil className="h-3.5 w-3.5" /> {t('common.edit')}
                      </Link>
                      <button
                        type="button"
                        onClick={() => cart.remove(line.key)}
                        className="inline-flex items-center gap-1 text-sm text-status-redfg hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> {t('catalog.removeLine')}
                      </button>
                    </div>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>

          <div>
            <Card>
              <CardHeader title={t('catalog.checkout')} />
              <CardBody className="space-y-4">
                {place.error ? <Alert tone="error">{(place.error as Error).message}</Alert> : null}
                {agentOptions.length > 0 ? (
                  <Field
                    label={t('catalog.orderFor')}
                    htmlFor="orderFor"
                    hint={
                      !isAdmin && selectedAgent && selectedAgent !== profile?.id
                        ? t('catalog.orderForHint')
                        : undefined
                    }
                  >
                    <Select
                      id="orderFor"
                      value={selectedAgent}
                      onChange={(e) => {
                        setAgentId(e.target.value);
                        setArchitectId('');
                        setProjectId('');
                      }}
                    >
                      {isAdmin ? <option value="">{t('catalog.allAgents')}</option> : null}
                      {agentOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.id === profile?.id
                            ? `${t('catalog.myself')} (${p.full_name})`
                            : p.full_name}
                          {isAdmin && p.role === 'subagent' ? ` · ${t('catalog.subagent')}` : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                <Field label={t('architect.one')} htmlFor="architect" required>
                  <Select
                    id="architect"
                    value={architectId}
                    onChange={(e) => {
                      setArchitectId(e.target.value);
                      setProjectId('');
                    }}
                  >
                    <option value="">{t('catalog.chooseArchitect')}</option>
                    {sortedArchitects.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.company_name || `${a.first_name} ${a.last_name}`}
                        {a.company_name ? ` (${a.first_name} ${a.last_name})` : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                {architectId && projects.length > 0 ? (
                  <Field label={t('project.one')} htmlFor="project">
                    <Select
                      id="project"
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                    >
                      <option value="">—</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                <Field label={t('order.reference')} htmlFor="reference">
                  <Input
                    id="reference"
                    value={reference}
                    placeholder={t('catalog.referencePlaceholder')}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </Field>
                <Field label={t('catalog.orderNotes')} htmlFor="orderNotes">
                  <Textarea
                    id="orderNotes"
                    rows={3}
                    value={notes}
                    placeholder={t('catalog.orderNotesPlaceholder')}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </Field>
                <div className="flex items-baseline justify-between border-t border-line pt-3">
                  <span className="font-medium text-navy-700">{t('catalog.indicativeTotal')}</span>
                  <span className="text-2xl font-bold tabular-nums text-navy-900">
                    {money(total)}
                  </span>
                </div>
                <p className="text-xs text-navy-400">
                  {isAdmin ? t('catalog.adminOrderHint') : t('catalog.priceDisclaimer')}
                </p>
                <Button
                  className="w-full"
                  icon={<Send className="h-4 w-4" />}
                  disabled={!architectId || rows.some((r) => !r.estimate?.total)}
                  loading={place.isPending}
                  onClick={() => place.mutate()}
                >
                  {t('catalog.placeOrder')}
                </Button>
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
