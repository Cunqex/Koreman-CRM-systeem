import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Eye,
  EyeOff,
  ImageOff,
  Loader2,
  Plus,
  Save,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useCollections } from '@/features/orders/queries';
import {
  useCatalogSettings,
  useConstructionMethods,
  useDesignPrices,
  useDesigns,
} from '@/features/catalog/queries';
import { money } from '@/lib/format';
import type { ConstructionMethodRow, DesignRow } from '@/types/database';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Tabs,
  Textarea,
  type Column,
} from '@/components/ui';

type Tab = 'designs' | 'prices' | 'methods' | 'settings';

function useInvalidateCatalog() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [
      'designs',
      'design',
      'design-prices',
      'construction-methods',
      'catalog-settings',
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

const splitList = (value: string) =>
  value
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);

export function CatalogAdminPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('designs');
  const [search, setSearch] = useState('');

  return (
    <>
      <PageHeader
        title={t('catalogAdmin.title')}
        description={t('catalogAdmin.subtitle')}
        search={
          tab === 'designs' || tab === 'prices' ? { value: search, onChange: setSearch } : undefined
        }
      />
      <Tabs
        className="mb-4"
        active={tab}
        onChange={(k) => setTab(k as Tab)}
        items={[
          { key: 'designs', label: t('catalogAdmin.designs') },
          { key: 'prices', label: t('catalogAdmin.prices') },
          { key: 'methods', label: t('catalogAdmin.methods') },
          { key: 'settings', label: t('catalogAdmin.settings') },
        ]}
      />
      {tab === 'designs' ? <DesignsTab search={search} /> : null}
      {tab === 'prices' ? <PriceMatrix search={search} /> : null}
      {tab === 'methods' ? <MethodsTab /> : null}
      {tab === 'settings' ? <SettingsTab /> : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Designs
// ---------------------------------------------------------------------------
const IMAGE_BUCKET = 'design-images';

/** Pad binnen de eigen bucket, of null voor een foto van elders (bv. de B2B-site). */
function ownImagePath(url: string) {
  const marker = `/storage/v1/object/public/${IMAGE_BUCKET}/`;
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}

async function deleteDesigns(designs: DesignRow[]) {
  const ids = designs.map((d) => d.id);
  const { error } = await supabase.from('designs').delete().in('id', ids);
  if (error) throw error;
  // Eigen geüploade foto's opruimen; foto's van de B2B-site laten we staan.
  const paths = designs.flatMap((d) => d.images.map(ownImagePath)).filter(Boolean) as string[];
  if (paths.length > 0) await supabase.storage.from(IMAGE_BUCKET).remove(paths);
}

function DesignsTab({ search }: { search: string }) {
  const { t } = useTranslation();
  const invalidate = useInvalidateCatalog();
  const { data: designs = [], isLoading, error } = useDesigns();
  const { data: prices = [] } = useDesignPrices();
  const { data: methods = [] } = useConstructionMethods();
  const { data: collections = [] } = useCollections();
  const [editing, setEditing] = useState<DesignRow | 'new' | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [bulkCollection, setBulkCollection] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const collectionName = new Map(collections.map((c) => [c.id, c.name]));
  const methodName = new Map(methods.map((m) => [m.id, m.name]));

  const rows = designs.filter((d) =>
    filter === '' ? true : filter === 'none' ? !d.collection_id : d.collection_id === filter,
  );
  const selectedRows = designs.filter((d) => selected.includes(d.id));

  const bulk = useMutation({
    mutationFn: async (
      action:
        | { kind: 'collection'; value: string | null }
        | { kind: 'active'; value: boolean }
        | { kind: 'delete' },
    ) => {
      if (action.kind === 'delete') return deleteDesigns(selectedRows);
      const patch =
        action.kind === 'collection' ? { collection_id: action.value } : { active: action.value };
      const { error: updateError } = await supabase
        .from('designs')
        .update(patch)
        .in('id', selected);
      if (updateError) throw updateError;
    },
    onSuccess: (_data, action) => {
      if (action.kind === 'delete') setSelected([]);
      setConfirmDelete(false);
      invalidate();
    },
  });

  const columns: Column<DesignRow>[] = [
    {
      key: 'img',
      header: '',
      sortable: false,
      className: 'w-16',
      cell: (row) =>
        row.images[0] ? (
          <img
            src={row.images[0]}
            alt=""
            loading="lazy"
            className="h-12 w-10 rounded object-cover"
          />
        ) : (
          <span className="flex h-12 w-10 items-center justify-center rounded bg-canvas text-navy-300">
            <ImageOff className="h-4 w-4" />
          </span>
        ),
    },
    {
      key: 'name',
      header: t('catalogAdmin.name'),
      sortValue: (row) => row.name,
      cell: (row) => (
        <div>
          <p className="font-medium text-navy-900">{row.name}</p>
          {row.active ? null : <Badge tone="grey">{t('catalogAdmin.inactive')}</Badge>}
        </div>
      ),
    },
    {
      key: 'collection',
      header: t('order.collection'),
      sortValue: (row) => collectionName.get(row.collection_id ?? '') ?? '',
      cell: (row) =>
        row.collection_id ? (
          collectionName.get(row.collection_id)
        ) : (
          <span className="text-status-amberfg">{t('catalogAdmin.noCollection')}</span>
        ),
    },
    {
      key: 'standard',
      header: t('catalogAdmin.standardMethod'),
      sortValue: (row) => methodName.get(row.standard_construction_id ?? '') ?? '',
      cell: (row) => methodName.get(row.standard_construction_id ?? '') ?? '—',
    },
    {
      key: 'prices',
      header: t('catalogAdmin.prices'),
      sortValue: (row) => prices.filter((p) => p.design_id === row.id).length,
      cell: (row) => {
        const own = prices.filter((p) => p.design_id === row.id);
        if (own.length === 0)
          return <span className="text-status-amberfg">{t('catalogAdmin.noPrices')}</span>;
        return (
          <span className="text-sm text-navy-600">
            {own
              .map((p) => `${methodName.get(p.construction_id) ?? ''} ${money(p.price_per_m2)}`)
              .join(' · ')}
          </span>
        );
      },
    },
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <Field label={t('catalogAdmin.filterCollection')} htmlFor="d-filter">
          <Select id="d-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{t('common.all')}</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="none">{t('catalogAdmin.noCollection')}</option>
          </Select>
        </Field>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
          {t('catalogAdmin.addDesign')}
        </Button>
      </div>

      {selected.length > 0 ? (
        <Card className="mb-3">
          <CardBody className="flex flex-wrap items-end gap-3">
            <p className="w-full text-sm font-medium text-navy-800 sm:w-auto sm:self-center">
              {t('catalogAdmin.selectedCount', { count: selected.length })}
            </p>
            <Field label={t('catalogAdmin.moveToCollection')} htmlFor="d-bulk-col">
              <Select
                id="d-bulk-col"
                value={bulkCollection}
                onChange={(e) => setBulkCollection(e.target.value)}
              >
                <option value="">—</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="none">{t('catalogAdmin.noCollection')}</option>
              </Select>
            </Field>
            <Button
              variant="secondary"
              disabled={!bulkCollection}
              loading={bulk.isPending}
              onClick={() =>
                bulk.mutate({
                  kind: 'collection',
                  value: bulkCollection === 'none' ? null : bulkCollection,
                })
              }
            >
              {t('catalogAdmin.apply')}
            </Button>
            <Button
              variant="secondary"
              icon={<EyeOff className="h-4 w-4" />}
              onClick={() => bulk.mutate({ kind: 'active', value: false })}
            >
              {t('catalogAdmin.hide')}
            </Button>
            <Button
              variant="secondary"
              icon={<Eye className="h-4 w-4" />}
              onClick={() => bulk.mutate({ kind: 'active', value: true })}
            >
              {t('catalogAdmin.show')}
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 className="h-4 w-4" />}
              onClick={() => setConfirmDelete(true)}
            >
              {t('catalogAdmin.delete')}
            </Button>
            <Button variant="ghost" onClick={() => setSelected([])}>
              {t('common.cancel')}
            </Button>
            {bulk.error ? (
              <Alert tone="error" className="w-full">
                {(bulk.error as Error).message}
              </Alert>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={isLoading}
          error={error}
          search={search}
          onRowClick={setEditing}
          selectable
          selected={selected}
          onSelectedChange={setSelected}
          initialSort={{ key: 'name', dir: 'asc' }}
          emptyTitle={t('catalogAdmin.designs')}
          emptyDescription={t('catalogAdmin.noDesigns')}
        />
      </Card>
      <DesignEditor design={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('catalogAdmin.deleteTitle', { count: selected.length })}
        description={t('catalogAdmin.deleteHelp')}
        confirmLabel={t('catalogAdmin.delete')}
        danger
        loading={bulk.isPending}
        onConfirm={() => bulk.mutate({ kind: 'delete' })}
      />
    </>
  );
}

function ImageManager({
  images,
  onChange,
}: {
  images: string[];
  onChange: (images: string[]) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [url, setUrl] = useState('');

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    setUploadError(null);
    const added: string[] = [];
    for (const file of Array.from(files)) {
      const safeName = file.name.replace(/[^\w.\-]+/g, '_');
      const path = `${crypto.randomUUID()}-${safeName}`;
      const { error } = await supabase.storage
        .from(IMAGE_BUCKET)
        .upload(path, file, { contentType: file.type });
      if (error) {
        setUploadError(`${file.name}: ${error.message}`);
        continue;
      }
      added.push(supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl);
    }
    onChange([...images, ...added]);
    setBusy(false);
  }

  const move = (i: number) => onChange([images[i], ...images.filter((_, j) => j !== i)]);
  const remove = (i: number) => onChange(images.filter((_, j) => j !== i));

  return (
    <div className="space-y-3">
      {images.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {images.map((src, i) => (
            <li
              key={src + i}
              className="group relative overflow-hidden rounded-lg border border-line"
            >
              <img src={src} alt="" className="aspect-[3/4] w-full object-cover" />
              {i === 0 ? (
                <span className="absolute left-1 top-1 rounded bg-navy-900/80 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  {t('catalogAdmin.mainImage')}
                </span>
              ) : null}
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-navy-950/70 to-transparent p-1">
                {i > 0 ? (
                  <button
                    type="button"
                    onClick={() => move(i)}
                    aria-label={t('catalogAdmin.makeMain')}
                    title={t('catalogAdmin.makeMain')}
                    className="rounded bg-white/90 p-1 text-navy-800 hover:bg-white"
                  >
                    <Star className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => remove(i)}
                  aria-label={t('catalogAdmin.removeImage')}
                  title={t('catalogAdmin.removeImage')}
                  className="rounded bg-white/90 p-1 text-status-redfg hover:bg-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-navy-400">{t('catalogAdmin.noImages')}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label
          className={
            'inline-flex cursor-pointer items-center gap-2 rounded-lg bg-navy-950 px-3 py-2 text-sm font-medium text-white hover:bg-navy-800 ' +
            (busy ? 'pointer-events-none opacity-60' : '')
          }
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {t('catalogAdmin.uploadImages')}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        <Input
          className="min-w-0 flex-1"
          placeholder={t('catalogAdmin.imageUrlPlaceholder')}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button
          variant="secondary"
          disabled={!/^https?:\/\//.test(url.trim())}
          onClick={() => {
            onChange([...images, url.trim()]);
            setUrl('');
          }}
        >
          {t('catalogAdmin.addUrl')}
        </Button>
      </div>
      {uploadError ? <Alert tone="error">{uploadError}</Alert> : null}
    </div>
  );
}

function DesignEditor({
  design,
  onClose,
}: {
  design: DesignRow | 'new' | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const invalidate = useInvalidateCatalog();
  const { data: methods = [] } = useConstructionMethods();
  const { data: prices = [] } = useDesignPrices();
  const { data: collections = [] } = useCollections();
  const isNew = design === 'new';
  const current = design && design !== 'new' ? design : null;
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [values, setValues] = useState({
    name: '',
    collection_id: '',
    description: '',
    images: [] as string[],
    standard_construction_id: '',
    standard_sizes: '',
    standard_color: '',
    active: true,
  });
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!design) return;
    setValues({
      name: current?.name ?? '',
      collection_id: current?.collection_id ?? '',
      description: current?.description ?? '',
      images: current?.images ?? [],
      standard_construction_id: current?.standard_construction_id ?? '',
      standard_sizes: (current?.standard_sizes ?? []).join(', '),
      standard_color: current?.standard_color ?? '',
      active: current?.active ?? true,
    });
    const inputs: Record<string, string> = {};
    for (const p of prices.filter((x) => x.design_id === current?.id)) {
      inputs[p.construction_id] = String(p.price_per_m2);
    }
    setPriceInputs(inputs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design]);

  const save = useMutation({
    mutationFn: async () => {
      const row = {
        name: values.name.trim(),
        collection_id: values.collection_id || null,
        description: values.description.trim() || null,
        images: values.images,
        standard_construction_id: values.standard_construction_id || null,
        standard_sizes: splitList(values.standard_sizes),
        standard_color: values.standard_color.trim() || null,
        active: values.active,
      };
      let id = current?.id;
      if (id) {
        const { error } = await supabase.from('designs').update(row).eq('id', id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('designs').insert(row).select('id').single();
        if (error) throw error;
        id = data.id;
      }
      await savePrices(id!, priceInputs, prices);
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteDesigns(current ? [current] : []),
    onSuccess: () => {
      setConfirmDelete(false);
      invalidate();
      onClose();
    },
  });

  return (
    <>
      <Modal
        open={Boolean(design)}
        onClose={onClose}
        size="lg"
        title={isNew ? t('catalogAdmin.addDesign') : (current?.name ?? '')}
        closeLabel={t('common.close')}
        footer={
          <>
            {current ? (
              <Button
                variant="danger"
                className="mr-auto"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => setConfirmDelete(true)}
                disabled={save.isPending}
              >
                {t('catalogAdmin.delete')}
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              {t('common.cancel')}
            </Button>
            <Button
              icon={<Save className="h-4 w-4" />}
              loading={save.isPending}
              disabled={!values.name.trim()}
              onClick={() => save.mutate()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {save.error ? (
            <Alert tone="error" className="sm:col-span-2">
              {(save.error as Error).message}
            </Alert>
          ) : null}
          <Field label={t('catalogAdmin.name')} htmlFor="d-name" required>
            <Input
              id="d-name"
              value={values.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
            />
          </Field>
          <Field label={t('order.collection')} htmlFor="d-col">
            <Select
              id="d-col"
              value={values.collection_id}
              onChange={(e) => setValues({ ...values, collection_id: e.target.value })}
            >
              <option value="">{t('catalogAdmin.noCollection')}</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>

          <div className="sm:col-span-2">
            <p className="mb-1.5 text-sm font-medium text-navy-700">{t('catalogAdmin.images')}</p>
            <ImageManager
              images={values.images}
              onChange={(images) => setValues((v) => ({ ...v, images }))}
            />
          </div>

          <div className="sm:col-span-2">
            <p className="mb-1.5 text-sm font-medium text-navy-700">
              {t('catalogAdmin.pricePerMethod')}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {methods.map((m) => (
                <label key={m.id} className="flex items-center gap-2">
                  <span className="w-32 shrink-0 text-sm text-navy-600">{m.name}</span>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    placeholder={t('catalogAdmin.notAvailable')}
                    value={priceInputs[m.id] ?? ''}
                    onChange={(e) => setPriceInputs({ ...priceInputs, [m.id]: e.target.value })}
                  />
                  <span className="text-sm text-navy-400">/m²</span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-navy-400">{t('catalogAdmin.pricePerMethodHelp')}</p>
          </div>

          <Field label={t('catalogAdmin.standardMethod')} htmlFor="d-std">
            <Select
              id="d-std"
              value={values.standard_construction_id}
              onChange={(e) => setValues({ ...values, standard_construction_id: e.target.value })}
            >
              <option value="">—</option>
              {methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('catalogAdmin.standardColor')} htmlFor="d-color">
            <Input
              id="d-color"
              value={values.standard_color}
              placeholder="bv. Ivory / KO-A136"
              onChange={(e) => setValues({ ...values, standard_color: e.target.value })}
            />
          </Field>
          <Field
            label={t('catalogAdmin.standardSizes')}
            htmlFor="d-sizes"
            hint={t('catalogAdmin.standardSizesHint')}
            className="sm:col-span-2"
          >
            <Input
              id="d-sizes"
              value={values.standard_sizes}
              placeholder="170x240, 200x300, 250x350"
              onChange={(e) => setValues({ ...values, standard_sizes: e.target.value })}
            />
          </Field>
          <Field label={t('catalogAdmin.description')} htmlFor="d-desc" className="sm:col-span-2">
            <Textarea
              id="d-desc"
              rows={3}
              value={values.description}
              onChange={(e) => setValues({ ...values, description: e.target.value })}
            />
          </Field>
          <div className="sm:col-span-2">
            <Checkbox
              label={t('catalogAdmin.activeLabel')}
              checked={values.active}
              onChange={(e) => setValues({ ...values, active: e.target.checked })}
            />
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('catalogAdmin.deleteTitle', { count: 1 })}
        description={t('catalogAdmin.deleteHelp')}
        confirmLabel={t('catalogAdmin.delete')}
        danger
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}

async function savePrices(
  designId: string,
  inputs: Record<string, string>,
  existing: { design_id: string; construction_id: string; id: string }[],
) {
  const upserts = Object.entries(inputs)
    .filter(([, v]) => v.trim() !== '' && !Number.isNaN(Number(v)))
    .map(([construction_id, v]) => ({
      design_id: designId,
      construction_id,
      price_per_m2: Number(v),
    }));
  const removeIds = existing
    .filter((p) => p.design_id === designId && (inputs[p.construction_id] ?? '').trim() === '')
    .map((p) => p.id);

  if (upserts.length > 0) {
    const { error } = await supabase
      .from('design_prices')
      .upsert(upserts, { onConflict: 'design_id,construction_id' });
    if (error) throw error;
  }
  if (removeIds.length > 0) {
    const { error } = await supabase.from('design_prices').delete().in('id', removeIds);
    if (error) throw error;
  }
}

// ---------------------------------------------------------------------------
// Prijsmatrix: alle designs × maakwijzen in één scherm
// ---------------------------------------------------------------------------
function PriceMatrix({ search }: { search: string }) {
  const { t } = useTranslation();
  const invalidate = useInvalidateCatalog();
  const { data: designs = [] } = useDesigns();
  const { data: methods = [] } = useConstructionMethods();
  const { data: prices = [] } = useDesignPrices();
  const { data: collections = [] } = useCollections();
  const [cells, setCells] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState({ collection: '', method: '', price: '' });
  const [saved, setSaved] = useState(false);

  const keyOf = (d: string, m: string) => `${d}|${m}`;

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const p of prices) next[keyOf(p.design_id, p.construction_id)] = String(p.price_per_m2);
    setCells(next);
    setDirty(new Set());
  }, [prices]);

  const collectionName = new Map(collections.map((c) => [c.id, c.name]));
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...designs]
      .filter((d) => !q || d.name.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          (collectionName.get(a.collection_id ?? '') ?? 'zzz').localeCompare(
            collectionName.get(b.collection_id ?? '') ?? 'zzz',
          ) || a.name.localeCompare(b.name),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designs, search, collections]);

  const setCell = (k: string, v: string) => {
    setCells((c) => ({ ...c, [k]: v }));
    setDirty((d) => new Set(d).add(k));
    setSaved(false);
  };

  const applyBulk = () => {
    if (!bulk.method || bulk.price === '') return;
    for (const d of designs) {
      if (
        bulk.collection === 'none'
          ? d.collection_id
          : bulk.collection && d.collection_id !== bulk.collection
      )
        continue;
      setCell(keyOf(d.id, bulk.method), bulk.price);
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      const upserts: { design_id: string; construction_id: string; price_per_m2: number }[] = [];
      const removeIds: string[] = [];
      for (const k of dirty) {
        const [design_id, construction_id] = k.split('|');
        const v = (cells[k] ?? '').trim();
        if (v === '') {
          const existing = prices.find(
            (p) => p.design_id === design_id && p.construction_id === construction_id,
          );
          if (existing) removeIds.push(existing.id);
        } else if (!Number.isNaN(Number(v))) {
          upserts.push({ design_id, construction_id, price_per_m2: Number(v) });
        }
      }
      if (upserts.length > 0) {
        const { error } = await supabase
          .from('design_prices')
          .upsert(upserts, { onConflict: 'design_id,construction_id' });
        if (error) throw error;
      }
      if (removeIds.length > 0) {
        const { error } = await supabase.from('design_prices').delete().in('id', removeIds);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      setSaved(true);
      invalidate();
    },
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={t('catalogAdmin.bulkTitle')} description={t('catalogAdmin.bulkHelp')} />
        <CardBody className="flex flex-wrap items-end gap-3">
          <Field label={t('order.collection')} htmlFor="b-col">
            <Select
              id="b-col"
              value={bulk.collection}
              onChange={(e) => setBulk({ ...bulk, collection: e.target.value })}
            >
              <option value="">{t('common.all')}</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="none">{t('catalogAdmin.noCollection')}</option>
            </Select>
          </Field>
          <Field label={t('catalog.construction')} htmlFor="b-m">
            <Select
              id="b-m"
              value={bulk.method}
              onChange={(e) => setBulk({ ...bulk, method: e.target.value })}
            >
              <option value="">—</option>
              {methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('catalog.pricePerM2')} htmlFor="b-p">
            <Input
              id="b-p"
              type="number"
              min={0}
              step="0.01"
              value={bulk.price}
              onChange={(e) => setBulk({ ...bulk, price: e.target.value })}
            />
          </Field>
          <Button
            variant="secondary"
            icon={<Wand2 className="h-4 w-4" />}
            disabled={!bulk.method || bulk.price === ''}
            onClick={applyBulk}
          >
            {t('catalogAdmin.bulkApply')}
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('catalogAdmin.matrixTitle')}
          description={t('catalogAdmin.matrixHelp')}
          action={
            <Button
              icon={<Save className="h-4 w-4" />}
              disabled={dirty.size === 0}
              loading={save.isPending}
              onClick={() => save.mutate()}
            >
              {t('catalogAdmin.saveChanges', { count: dirty.size })}
            </Button>
          }
        />
        {save.error ? (
          <CardBody>
            <Alert tone="error">{(save.error as Error).message}</Alert>
          </CardBody>
        ) : saved ? (
          <CardBody>
            <Alert tone="success">{t('catalogAdmin.saved')}</Alert>
          </CardBody>
        ) : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <th className="px-4 py-3 font-semibold text-navy-700">{t('catalogAdmin.name')}</th>
                <th className="px-4 py-3 font-semibold text-navy-700">{t('order.collection')}</th>
                {methods.map((m) => (
                  <th key={m.id} className="px-2 py-3 font-semibold text-navy-700">
                    {m.name}
                    <span className="block text-xs font-normal text-navy-400">€/m²</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-2 font-medium text-navy-900">{d.name}</td>
                  <td className="px-4 py-2 text-navy-500">
                    {collectionName.get(d.collection_id ?? '') ?? '—'}
                  </td>
                  {methods.map((m) => {
                    const k = keyOf(d.id, m.id);
                    const isStandard = d.standard_construction_id === m.id;
                    return (
                      <td key={m.id} className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          aria-label={`${d.name} ${m.name}`}
                          value={cells[k] ?? ''}
                          onChange={(e) => setCell(k, e.target.value)}
                          className={
                            'w-24 rounded-lg border px-2 py-1.5 text-right tabular-nums outline-none focus:border-navy-500 ' +
                            (dirty.has(k) ? 'border-accent-blue bg-blue-50' : 'border-line') +
                            (isStandard ? ' font-semibold' : '')
                          }
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Maakwijzen
// ---------------------------------------------------------------------------
function MethodsTab() {
  const { t } = useTranslation();
  const { data: methods = [] } = useConstructionMethods();
  return (
    <div className="space-y-3">
      {methods.map((m) => (
        <MethodCard key={m.id} method={m} />
      ))}
      <MethodCard method={null} />
      <p className="text-xs text-navy-400">{t('catalogAdmin.methodsHelp')}</p>
    </div>
  );
}

function MethodCard({ method }: { method: ConstructionMethodRow | null }) {
  const { t } = useTranslation();
  const invalidate = useInvalidateCatalog();
  const [values, setValues] = useState({
    name: method?.name ?? '',
    pile_heights: (method?.pile_heights ?? []).join(', '),
    materials: (method?.materials ?? []).join(', '),
    active: method?.active ?? true,
  });
  const [open, setOpen] = useState(Boolean(method));

  const save = useMutation({
    mutationFn: async () => {
      const row = {
        name: values.name.trim(),
        pile_heights: splitList(values.pile_heights),
        materials: splitList(values.materials),
        active: values.active,
      };
      const { error } = method
        ? await supabase.from('construction_methods').update(row).eq('id', method.id)
        : await supabase.from('construction_methods').insert({ ...row, sort: 99 });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      if (!method) {
        setValues({ name: '', pile_heights: '', materials: '', active: true });
        setOpen(false);
      }
    },
  });

  if (!method && !open) {
    return (
      <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>
        {t('catalogAdmin.addMethod')}
      </Button>
    );
  }

  return (
    <Card>
      <CardBody className="grid gap-3 sm:grid-cols-[12rem_1fr_1fr_auto] sm:items-end">
        <Field label={t('catalog.construction')} htmlFor={`m-n-${method?.id ?? 'new'}`}>
          <Input
            id={`m-n-${method?.id ?? 'new'}`}
            value={values.name}
            onChange={(e) => setValues({ ...values, name: e.target.value })}
          />
        </Field>
        <Field label={t('catalog.pileHeight')} htmlFor={`m-p-${method?.id ?? 'new'}`}>
          <Input
            id={`m-p-${method?.id ?? 'new'}`}
            value={values.pile_heights}
            placeholder="8 mm, 12 mm, 18 mm"
            onChange={(e) => setValues({ ...values, pile_heights: e.target.value })}
          />
        </Field>
        <Field label={t('catalog.material')} htmlFor={`m-m-${method?.id ?? 'new'}`}>
          <Input
            id={`m-m-${method?.id ?? 'new'}`}
            value={values.materials}
            placeholder="Wol, Wol & zijde, Tencel"
            onChange={(e) => setValues({ ...values, materials: e.target.value })}
          />
        </Field>
        <div className="flex items-center gap-3">
          <Checkbox
            label={t('catalogAdmin.activeShort')}
            checked={values.active}
            onChange={(e) => setValues({ ...values, active: e.target.checked })}
          />
          <Button
            size="sm"
            loading={save.isPending}
            disabled={!values.name.trim()}
            onClick={() => save.mutate()}
          >
            {t('common.save')}
          </Button>
        </div>
        {save.error ? (
          <Alert tone="error" className="sm:col-span-4">
            {(save.error as Error).message}
          </Alert>
        ) : null}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Instellingen
// ---------------------------------------------------------------------------
function SettingsTab() {
  const { t } = useTranslation();
  const invalidate = useInvalidateCatalog();
  const { data: settings } = useCatalogSettings();
  const [pct, setPct] = useState('');

  useEffect(() => {
    if (settings) setPct(String(settings.custom_surcharge_pct));
  }, [settings]);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from('catalog_settings')
        .update({ custom_surcharge_pct: Number(pct) })
        .eq('id', true);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  return (
    <Card>
      <CardHeader
        title={t('catalogAdmin.surchargeTitle')}
        description={t('catalogAdmin.surchargeHelp')}
      />
      <CardBody className="flex flex-wrap items-end gap-3">
        <Field label={t('catalogAdmin.surchargePct')} htmlFor="s-pct">
          <Input
            id="s-pct"
            type="number"
            min={0}
            step="0.5"
            value={pct}
            onChange={(e) => setPct(e.target.value)}
          />
        </Field>
        <Button loading={save.isPending} disabled={pct === ''} onClick={() => save.mutate()}>
          {t('common.save')}
        </Button>
        {save.isSuccess ? <Alert tone="success">{t('catalogAdmin.saved')}</Alert> : null}
        {save.error ? <Alert tone="error">{(save.error as Error).message}</Alert> : null}
      </CardBody>
    </Card>
  );
}
