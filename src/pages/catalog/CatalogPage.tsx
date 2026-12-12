import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ImageOff, ShoppingBag } from 'lucide-react';
import { useCollections } from '@/features/orders/queries';
import { useCart } from '@/features/catalog/cart';
import { useDesignPrices, useDesigns } from '@/features/catalog/queries';
import { money } from '@/lib/format';
import {
  Button,
  Card,
  CardSkeleton,
  EmptyState,
  ErrorState,
  PageHeader,
  Tabs,
} from '@/components/ui';

export function CatalogPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { lines } = useCart();
  const { data: designs = [], isLoading, error } = useDesigns();
  const { data: prices = [] } = useDesignPrices();
  const { data: collections = [] } = useCollections();
  const [search, setSearch] = useState('');
  const [collection, setCollection] = useState('all');

  const active = designs.filter((d) => d.active);

  const fromPrice = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of prices) {
      const current = map.get(p.design_id);
      if (current === undefined || Number(p.price_per_m2) < current) {
        map.set(p.design_id, Number(p.price_per_m2));
      }
    }
    return map;
  }, [prices]);

  const collectionName = useMemo(
    () => new Map(collections.map((c) => [c.id, c.name])),
    [collections],
  );

  const tabs = [
    { key: 'all', label: t('common.all'), count: active.length },
    ...collections
      // Vaste hoofdcollecties (sort < 100) altijd tonen, ook als ze nog leeg zijn.
      .filter(
        (c) => !c.is_exclusive && (c.sort < 100 || active.some((d) => d.collection_id === c.id)),
      )
      .map((c) => ({
        key: c.id,
        label: c.name,
        count: active.filter((d) => d.collection_id === c.id).length,
      })),
    ...(active.some((d) => !d.collection_id)
      ? [
          {
            key: 'none',
            label: t('catalog.otherDesigns'),
            count: active.filter((d) => !d.collection_id).length,
          },
        ]
      : []),
  ];

  const collectionSort = new Map(collections.map((c) => [c.id, c.sort]));
  const rank = (id: string | null) => (id ? (collectionSort.get(id) ?? 100) : 1000);

  const visible = active.filter((d) => {
    if (collection === 'none' && d.collection_id) return false;
    if (collection !== 'all' && collection !== 'none' && d.collection_id !== collection)
      return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      (collectionName.get(d.collection_id ?? '') ?? '').toLowerCase().includes(q)
    );
  });
  // Op collectievolgorde (Nuance, Strata, Forma, Terra, Flatwave), daarbinnen op naam.
  visible.sort(
    (a, b) => rank(a.collection_id) - rank(b.collection_id) || a.name.localeCompare(b.name),
  );

  return (
    <>
      <PageHeader
        title={t('catalog.title')}
        description={t('catalog.subtitle')}
        search={{ value: search, onChange: setSearch }}
        action={
          <Button
            variant={lines.length > 0 ? 'primary' : 'secondary'}
            icon={<ShoppingBag className="h-4 w-4" />}
            onClick={() => navigate('/bestellen/bestellijst')}
          >
            {t('catalog.cart')} {lines.length > 0 ? `(${lines.length})` : ''}
          </Button>
        }
      />

      <Tabs items={tabs} active={collection} onChange={setCollection} className="mb-4" />

      {error ? (
        <Card>
          <ErrorState title={t('errors.genericTitle')} description={(error as Error).message} />
        </Card>
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState title={t('catalog.title')} description={t('catalog.empty')} />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((design) => {
            const price = fromPrice.get(design.id);
            return (
              <Link
                key={design.id}
                to={`/bestellen/${design.id}`}
                className="group overflow-hidden rounded-xl border border-line bg-white transition hover:shadow-md"
              >
                <div className="aspect-[3/4] overflow-hidden bg-canvas">
                  {design.images[0] ? (
                    <img
                      src={design.images[0]}
                      alt={design.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-navy-300">
                      <ImageOff className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="p-4">
                  <p className="text-xs uppercase tracking-wide text-navy-400">
                    {collectionName.get(design.collection_id ?? '') ?? t('catalog.otherDesigns')}
                  </p>
                  <p className="mt-0.5 font-semibold text-navy-900">{design.name}</p>
                  <p className="mt-1 text-sm text-navy-500">
                    {price !== undefined
                      ? t('catalog.fromPrice', { price: money(price) })
                      : t('catalog.priceOnRequest')}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
