import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Paperclip, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/features/auth/SessionProvider';
import { Alert, Button } from '@/components/ui';

// Schetsen/foto's bij een bestelregel. Bucket en padafspraak staan in
// supabase/migrations/20261212140000_order_line_sketches.sql.
export const SKETCH_BUCKET = 'order-sketches';
const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';

export type SketchFile = {
  path: string;
  name: string;
  type: string | null;
  size: number | null;
};

function isImage(file: SketchFile) {
  return Boolean(file.type?.startsWith('image/')) && !/hei[cf]$/i.test(file.type ?? '');
}

/** Tijdelijke (1 uur) links naar de private bestanden. */
function useSignedUrls(files: SketchFile[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = files.map((f) => f.path).join('|');

  useEffect(() => {
    let cancelled = false;
    const paths = files.map((f) => f.path).filter((p) => !urls[p]);
    if (paths.length === 0) return;
    void supabase.storage
      .from(SKETCH_BUCKET)
      .createSignedUrls(paths, 3600)
      .then(({ data }) => {
        if (cancelled || !data) return;
        setUrls((prev) => {
          const next = { ...prev };
          for (const item of data) if (item.path && item.signedUrl) next[item.path] = item.signedUrl;
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return urls;
}

function Tile({
  file,
  url,
  onRemove,
}: {
  file: SketchFile;
  url: string | undefined;
  onRemove?: () => void;
}) {
  return (
    <div className="group relative w-24">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={file.name}
        className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-lg border border-line bg-canvas"
      >
        {url && isImage(file) ? (
          <img src={url} alt={file.name} className="h-full w-full object-cover" />
        ) : (
          <FileText className="h-7 w-7 text-navy-300" />
        )}
      </a>
      <p className="mt-1 truncate text-xs text-navy-500">{file.name}</p>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Verwijderen"
          className="absolute -right-2 -top-2 rounded-full bg-navy-900 p-1 text-white shadow"
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}

/** Alleen tonen (orderpagina, winkelmand). */
export function SketchList({ files }: { files: SketchFile[] | null | undefined }) {
  const list = files ?? [];
  const urls = useSignedUrls(list);
  if (list.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-3">
      {list.map((f) => (
        <Tile key={f.path} file={f} url={urls[f.path]} />
      ))}
    </div>
  );
}

/** Uploaden en weghalen tijdens het samenstellen. */
export function SketchUploader({
  files,
  onChange,
}: {
  files: SketchFile[];
  onChange: (files: SketchFile[]) => void;
}) {
  const { t } = useTranslation();
  const { profile } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urls = useSignedUrls(files);

  async function upload(list: FileList) {
    if (!profile?.id) return;
    setError(null);
    setBusy(true);
    const added: SketchFile[] = [];
    for (const file of Array.from(list)) {
      if (file.size > MAX_BYTES) {
        setError(t('sketch.tooLarge', { name: file.name }));
        continue;
      }
      const safeName = file.name.replace(/[^\w.-]+/g, '_');
      const path = `${profile.id}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage
        .from(SKETCH_BUCKET)
        .upload(path, file, { contentType: file.type || undefined });
      if (uploadError) {
        setError(`${file.name}: ${uploadError.message}`);
        continue;
      }
      added.push({ path, name: file.name, type: file.type || null, size: file.size });
    }
    if (added.length > 0) onChange([...files, ...added]);
    setBusy(false);
  }

  // Alleen uit de regel halen; het bestand zelf kan nog in een opgeslagen
  // winkelmandregel staan, dus niet uit de opslag verwijderen.
  function remove(file: SketchFile) {
    onChange(files.filter((f) => f.path !== file.path));
  }

  return (
    <div>
      {files.length > 0 ? (
        <div className="mb-3 flex flex-wrap gap-3">
          {files.map((f) => (
            <Tile key={f.path} file={f} url={urls[f.path]} onRemove={() => remove(f)} />
          ))}
        </div>
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(event) => {
          if (event.target.files?.length) void upload(event.target.files);
          event.target.value = '';
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="secondary"
        loading={busy}
        icon={<Paperclip className="h-4 w-4" />}
        onClick={() => input.current?.click()}
      >
        {t('sketch.add')}
      </Button>
      {error ? (
        <div className="mt-2">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
    </div>
  );
}
