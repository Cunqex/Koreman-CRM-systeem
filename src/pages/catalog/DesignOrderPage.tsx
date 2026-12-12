import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ImageOff, ShoppingBag } from 'lucide-react';
import { useCollections } from '@/features/orders/queries';
import { useCart } from '@/features/catalog/cart';
import {
  useCatalogSettings,
  useConstructionMethods,
  useDesign,
  useDesignPrices,
} from '@/features/catalog/queries';
import { SketchUploader } from '@/features/catalog/Sketches';
import { estimateLine, parseSize, type LineConfig } from '@/features/catalog/pricing';
import { money } from '@/lib/format';
import type { OrderLineShape } from '@/types/database';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
} from '@/components/ui';

const SHAPES: OrderLineShape[] = ['rechthoek', 'rond', 'ovaal', 'organisch', 'anders'];

export function DesignOrderPage() {
  const { designId } = useParams<{ designId: string }>();
  const [searchParams] = useSearchParams();
  const editKey = searchParams.get('regel');
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cart = useCart();
  const { data: design, isLoading, error } = useDesign(designId);
  const { data: methods = [] } = useConstructionMethods();
  const { data: prices = [] } = useDesignPrices();
  const { data: settings } = useCatalogSettings();
  const { data: collections = [] } = useCollections();
  const [photo, setPhoto] = useState(0);

  const editing = editKey ? cart.lines.find((l) => l.key === editKey) : undefined;

  const designPrices = useMemo(
    () => prices.filter((p) => p.design_id === designId),
    [prices, designId],
  );
  const available = methods.filter((m) => designPrices.some((p) => p.construction_id === m.id));

  const [config, setConfig] = useState<LineConfig | null>(null);

  // Begin bij de standaard van het design (of bij de regel die je bewerkt).
  useEffect(() => {
    if (!design || config) return;
    if (editing) {
      setConfig(editing);
      return;
    }
    const firstSize = design.standard_sizes.map(parseSize).find(Boolean);
    setConfig({
      designId: design.id,
      constructionId:
        design.standard_construction_id &&
        designPrices.some((p) => p.construction_id === design.standard_construction_id)
          ? design.standard_construction_id
          : (available[0]?.id ?? ''),
      widthCm: firstSize ? firstSize[0] : 200,
      lengthCm: firstSize ? firstSize[1] : 300,
      shape: 'rechthoek',
      colorMode: 'standard',
      quantity: 1,
    });
  }, [design, designPrices, available, config, editing]);

  if (isLoading || !config) {
    if (error || (!isLoading && !design)) {
      return (
        <Card>
          <CardBody>
            <ErrorState title={t('errors.notFoundTitle')} description={t('errors.notFoundBody')} />
          </CardBody>
        </Card>
      );
    }
    return (
      <Card>
        <CardBody className="space-y-3">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-80 w-full" />
        </CardBody>
      </Card>
    );
  }

  if (!design) return null;

  const method = methods.find((m) => m.id === config.constructionId);
  const price = designPrices.find((p) => p.construction_id === config.constructionId);
  const surchargePct = Number(settings?.custom_surcharge_pct ?? 10);
  const estimate = estimateLine(
    design,
    config,
    price ? Number(price.price_per_m2) : undefined,
    surchargePct,
  );
  const set = (patch: Partial<LineConfig>) => setConfig({ ...config, ...patch });
  const valid = Boolean(price) && config.widthCm > 0 && config.lengthCm > 0 && config.quantity > 0;
  const collection = collections.find((c) => c.id === design.collection_id);
  const sizeKey = `${config.widthCm}x${config.lengthCm}`;

  return (
    <>
      <PageHeader
        title={design.name}
        description={collection?.name}
        action={
          <Button
            variant="secondary"
            icon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate('/bestellen')}
          >
            {t('catalog.backToCatalog')}
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Card>
            <div className="aspect-[4/3] max-h-72 w-full overflow-hidden rounded-t-xl bg-canvas sm:max-h-80 lg:aspect-square lg:max-h-none">
              {design.images[photo] ? (
                <img
                  src={design.images[photo]}
                  alt={design.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-navy-300">
                  <ImageOff className="h-6 w-6" />
                </div>
              )}
            </div>
            {design.images.length > 1 ? (
              <div className="flex gap-2 overflow-x-auto p-3">
                {design.images.map((src, i) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setPhoto(i)}
                    className={
                      'h-16 w-16 shrink-0 overflow-hidden rounded-lg ring-2 ' +
                      (i === photo ? 'ring-navy-900' : 'ring-transparent')
                    }
                  >
                    <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            ) : null}
            {design.description ? (
              <CardBody className="text-sm text-navy-600">{design.description}</CardBody>
            ) : null}
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-3">
          <Card>
            <CardHeader title={t('catalog.configure')} />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              {available.length === 0 ? (
                <Alert tone="warning" className="sm:col-span-2">
                  {t('catalog.noPrices')}
                </Alert>
              ) : null}

              <Field label={t('catalog.construction')} htmlFor="construction" required>
                <Select
                  id="construction"
                  value={config.constructionId}
                  onChange={(e) =>
                    set({ constructionId: e.target.value, pileHeight: '', material: '' })
                  }
                >
                  {available.map((m) => {
                    const p = designPrices.find((x) => x.construction_id === m.id);
                    return (
                      <option key={m.id} value={m.id}>
                        {m.name}
                        {m.id === design.standard_construction_id
                          ? ` (${t('catalog.standard')})`
                          : ''}
                        {p ? ` · ${money(p.price_per_m2)}/m²` : ''}
                      </option>
                    );
                  })}
                </Select>
              </Field>

              <Field label={t('order.shape')} htmlFor="shape" required>
                <Select
                  id="shape"
                  value={config.shape}
                  onChange={(e) => set({ shape: e.target.value as OrderLineShape })}
                >
                  {SHAPES.map((s) => (
                    <option key={s} value={s}>
                      {t(`shape.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>

              {design.standard_sizes.length > 0 ? (
                <div className="sm:col-span-2">
                  <p className="mb-1.5 text-sm font-medium text-navy-700">
                    {t('catalog.standardSizes')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {design.standard_sizes.map((s) => {
                      const parsed = parseSize(s);
                      if (!parsed) return null;
                      const key = `${parsed[0]}x${parsed[1]}`;
                      const selected = key === sizeKey || `${parsed[1]}x${parsed[0]}` === sizeKey;
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => set({ widthCm: parsed[0], lengthCm: parsed[1] })}
                          className={
                            'rounded-full border px-3 py-1.5 text-sm transition ' +
                            (selected
                              ? 'border-navy-900 bg-navy-900 text-white'
                              : 'border-line text-navy-700 hover:border-navy-400')
                          }
                        >
                          {parsed[0]} × {parsed[1]} cm
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <Field label={t('order.width')} htmlFor="width" required>
                <Input
                  id="width"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={config.widthCm || ''}
                  onChange={(e) => set({ widthCm: Number(e.target.value) })}
                />
              </Field>
              <Field
                label={config.shape === 'rond' ? t('catalog.lengthRound') : t('order.length')}
                htmlFor="length"
                required
              >
                <Input
                  id="length"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={config.lengthCm || ''}
                  onChange={(e) => set({ lengthCm: Number(e.target.value) })}
                />
              </Field>

              <Field label={t('catalog.color')} htmlFor="colorMode" className="sm:col-span-2">
                <Select
                  id="colorMode"
                  value={config.colorMode}
                  onChange={(e) => set({ colorMode: e.target.value as 'standard' | 'custom' })}
                >
                  <option value="standard">
                    {t('catalog.standardColor')}
                    {design.standard_color ? `: ${design.standard_color}` : ''}
                  </option>
                  <option value="custom">{t('catalog.customColor')}</option>
                </Select>
              </Field>

              {config.colorMode === 'custom' ? (
                <>
                  <Field label={t('catalog.colorArs')} htmlFor="ars" hint={t('catalog.colorHint')}>
                    <Input
                      id="ars"
                      value={config.colorArs ?? ''}
                      placeholder="bv. ARS AD11 & AH12"
                      onChange={(e) => set({ colorArs: e.target.value })}
                    />
                  </Field>
                  <Field label={t('catalog.colorKoreman')} htmlFor="kor">
                    <Input
                      id="kor"
                      value={config.colorKoreman ?? ''}
                      placeholder="bv. KO-A136"
                      onChange={(e) => set({ colorKoreman: e.target.value })}
                    />
                  </Field>
                </>
              ) : null}

              <Field label={t('catalog.pileHeight')} htmlFor="pile">
                {method && method.pile_heights.length > 0 ? (
                  <Select
                    id="pile"
                    value={config.pileHeight ?? ''}
                    onChange={(e) => set({ pileHeight: e.target.value })}
                  >
                    <option value="">—</option>
                    {method.pile_heights.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    id="pile"
                    value={config.pileHeight ?? ''}
                    placeholder="bv. 12 mm"
                    onChange={(e) => set({ pileHeight: e.target.value })}
                  />
                )}
              </Field>

              <Field label={t('catalog.material')} htmlFor="material">
                {method && method.materials.length > 0 ? (
                  <Select
                    id="material"
                    value={config.material ?? ''}
                    onChange={(e) => set({ material: e.target.value })}
                  >
                    <option value="">—</option>
                    {method.materials.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    id="material"
                    value={config.material ?? ''}
                    placeholder="bv. Wol & zijde"
                    onChange={(e) => set({ material: e.target.value })}
                  />
                )}
              </Field>

              <Field label={t('order.quantity')} htmlFor="qty" required>
                <Input
                  id="qty"
                  type="number"
                  min={1}
                  value={config.quantity}
                  onChange={(e) => set({ quantity: Math.max(1, Number(e.target.value) || 1) })}
                />
              </Field>

              <Field label={t('catalog.lineNotes')} htmlFor="notes" className="sm:col-span-2">
                <Textarea
                  id="notes"
                  rows={3}
                  value={config.notes ?? ''}
                  placeholder={t('catalog.lineNotesPlaceholder')}
                  onChange={(e) => set({ notes: e.target.value })}
                />
              </Field>

              <Field
                label={t('sketch.label')}
                hint={t('sketch.hint')}
                className="sm:col-span-2"
              >
                <SketchUploader
                  files={config.sketches ?? []}
                  onChange={(sketches) => set({ sketches })}
                />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardBody className="space-y-2 text-sm">
              <PriceRow label={t('catalog.area')} value={`${estimate.area} m²`} />
              <PriceRow
                label={t('catalog.pricePerM2')}
                value={price ? money(price.price_per_m2) : '—'}
              />
              {estimate.reasons.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-navy-400">
                    {t('catalog.customSurcharge', { pct: estimate.surcharge })}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {estimate.reasons.map((r) => (
                      <Badge key={r} tone="amber">
                        {t(`catalog.reason.${r}`)}
                      </Badge>
                    ))}
                  </span>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between border-t border-line pt-3">
                <span className="font-medium text-navy-700">{t('catalog.indicativePrice')}</span>
                <span className="text-2xl font-bold tabular-nums text-navy-900">
                  {estimate.total !== null ? money(estimate.total) : '—'}
                </span>
              </div>
              <p className="text-xs text-navy-400">{t('catalog.priceDisclaimer')}</p>
              <div className="flex justify-end pt-2">
                <Button
                  icon={<ShoppingBag className="h-4 w-4" />}
                  disabled={!valid}
                  onClick={() => {
                    if (editing) cart.update(editing.key, config);
                    else cart.add(config);
                    navigate('/bestellen/winkelmand');
                  }}
                >
                  {editing ? t('catalog.updateLine') : t('catalog.addToCart')}
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}

function PriceRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-navy-400">{label}</span>
      <span className="tabular-nums text-navy-800">{value}</span>
    </div>
  );
}
