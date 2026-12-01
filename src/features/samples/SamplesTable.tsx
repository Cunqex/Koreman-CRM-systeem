import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ImageOff } from "lucide-react";
import { useArchitects, useProfiles } from "@/features/architects/queries";
import { formatDate, type AppLanguage } from "@/lib/format";
import type { SampleRow } from "@/types/database";
import {
  Badge,
  DataTable,
  Modal,
  type BadgeTone,
  type Column,
} from "@/components/ui";
import { photoUrl, sampleState } from "./queries";

export function SampleStatusBadge({ sample }: { sample: SampleRow }) {
  const { t } = useTranslation();
  const { overdue } = sampleState(sample);
  if (overdue) return <Badge tone="red">{t("samples.overdue")}</Badge>;
  const status = sample.status.toLowerCase();
  const tone: BadgeTone = status.startsWith("uitgeleend")
    ? "blue"
    : status.startsWith("op voorraad")
      ? "green"
      : status.startsWith("retour")
        ? "grey"
        : status.startsWith("kwijt")
          ? "amber"
          : "grey";
  return <Badge tone={tone}>{sample.status}</Badge>;
}

function Thumb({ path, alt }: { path: string | null; alt: string }) {
  const url = photoUrl(path);
  if (!url) {
    return (
      <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-canvas text-navy-300">
        <ImageOff className="h-4 w-4" />
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      className="h-12 w-12 rounded-lg object-cover ring-1 ring-line"
    />
  );
}

/** Wie heeft de staal: architect (met agent) of agent, of nog niet gekoppeld. */
export function useHolderLabel() {
  const { t } = useTranslation();
  const { data: profiles = [] } = useProfiles();
  const { data: architects = [] } = useArchitects();
  return useMemo(() => {
    const profileById = new Map(profiles.map((p) => [p.id, p]));
    const architectById = new Map(architects.map((a) => [a.id, a]));
    return (sample: SampleRow) => {
      const architect = sample.architect_id
        ? architectById.get(sample.architect_id)
        : undefined;
      const agent = sample.agent_id
        ? profileById.get(sample.agent_id)
        : undefined;
      const agentName = agent
        ? agent.is_house_account
          ? t("users.houseAccountOption")
          : agent.full_name
        : null;
      if (architect) {
        return {
          text:
            architect.company_name ||
            `${architect.first_name} ${architect.last_name}`,
          sub: agentName,
          to: `/architecten/${architect.id}`,
          matched: true,
        };
      }
      if (agent)
        return { text: agentName ?? "", sub: null, to: null, matched: true };
      return {
        text: sample.holder_name ?? "—",
        sub: t("samples.unmatched"),
        to: null,
        matched: false,
      };
    };
  }, [profiles, architects, t]);
}

export function SamplesTable({
  samples,
  loading,
  error,
  search,
  showHolder = true,
}: {
  samples: SampleRow[];
  loading?: boolean;
  error?: unknown;
  search?: string;
  showHolder?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? "nl") as AppLanguage;
  const holderLabel = useHolderLabel();
  const [open, setOpen] = useState<SampleRow | null>(null);

  const columns: Column<SampleRow>[] = [
    {
      key: "photo",
      header: "",
      sortable: false,
      className: "w-16",
      cell: (row) => (
        <Thumb
          path={row.photo_front ?? row.photo_back}
          alt={row.design ?? row.sample_no}
        />
      ),
    },
    {
      key: "sample",
      header: t("samples.sample"),
      sortValue: (row) => row.sample_no,
      cell: (row) => (
        <div>
          <p className="font-medium text-navy-900">{row.design ?? "—"}</p>
          <p className="text-xs text-navy-400">
            {row.sample_no}
            {row.color ? ` · ${row.color}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "collection",
      header: t("samples.collection"),
      sortValue: (row) => row.collection ?? "",
      cell: (row) => row.collection ?? "—",
    },
    ...(showHolder
      ? [
          {
            key: "holder",
            header: t("samples.holder"),
            sortValue: (row: SampleRow) => holderLabel(row).text,
            cell: (row: SampleRow) => {
              const holder = holderLabel(row);
              return (
                <div>
                  {holder.to ? (
                    <Link
                      to={holder.to}
                      className="font-medium text-navy-900 hover:underline"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {holder.text}
                    </Link>
                  ) : (
                    <span className="font-medium text-navy-900">
                      {holder.text}
                    </span>
                  )}
                  {holder.sub ? (
                    <p
                      className={
                        holder.matched
                          ? "text-xs text-navy-400"
                          : "text-xs text-status-amberfg"
                      }
                    >
                      {holder.sub}
                    </p>
                  ) : null}
                </div>
              );
            },
          } satisfies Column<SampleRow>,
        ]
      : []),
    {
      key: "status",
      header: t("samples.status"),
      sortValue: (row) => row.status,
      cell: (row) => <SampleStatusBadge sample={row} />,
    },
    {
      key: "lent",
      header: t("samples.lentAt"),
      sortValue: (row) => row.lent_at ?? "",
      cell: (row) => {
        const { daysOut } = sampleState(row);
        if (!row.lent_at) return <span className="text-navy-300">—</span>;
        return (
          <div>
            <p>{formatDate(row.lent_at, lang)}</p>
            {daysOut !== null ? (
              <p className="text-xs text-navy-400">
                {t("samples.daysOut", { count: daysOut })}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "price",
      header: t("samples.price"),
      sortValue: (row) => row.price ?? "",
      cell: (row) => row.price ?? "—",
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={samples}
        rowKey={(row) => row.id}
        loading={loading}
        error={error}
        search={search}
        onRowClick={setOpen}
        initialSort={{ key: "sample", dir: "asc" }}
        emptyTitle={t("samples.title")}
        emptyDescription={t("samples.empty")}
      />
      <SampleDialog sample={open} onClose={() => setOpen(null)} />
    </>
  );
}

function SampleDialog({
  sample,
  onClose,
}: {
  sample: SampleRow | null;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? "nl") as AppLanguage;
  const holderLabel = useHolderLabel();
  if (!sample) return null;
  const holder = holderLabel(sample);
  const { daysOut } = sampleState(sample);

  const details: [string, string | null | undefined][] = [
    [t("samples.sampleNo"), sample.sample_no],
    [t("samples.collection"), sample.collection],
    [t("samples.color"), sample.color],
    [t("samples.size"), sample.size_cm],
    [t("samples.price"), sample.price],
    [t("samples.material"), sample.material],
    [t("samples.quality"), sample.quality],
    [t("samples.quantity"), String(sample.quantity)],
    [
      t("samples.holder"),
      holder.sub ? `${holder.text} (${holder.sub})` : holder.text,
    ],
    [
      t("samples.lentAt"),
      sample.lent_at ? formatDate(sample.lent_at, lang) : null,
    ],
    [t("samples.daysOutLabel"), daysOut !== null ? String(daysOut) : null],
    [
      t("samples.returnExpected"),
      sample.return_expected ? formatDate(sample.return_expected, lang) : null,
    ],
    [t("samples.notes"), sample.notes],
  ];

  return (
    <Modal
      open
      onClose={onClose}
      title={sample.design ?? sample.sample_no}
      closeLabel={t("common.close")}
      size="lg"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <SampleStatusBadge sample={sample} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["photo_front", "photo_back"] as const).map((key) => {
            const url = photoUrl(sample[key]);
            const label =
              key === "photo_front" ? t("samples.front") : t("samples.back");
            return (
              <figure key={key}>
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer">
                    <img
                      src={url}
                      alt={label}
                      className="aspect-square w-full rounded-xl object-cover ring-1 ring-line"
                    />
                  </a>
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center rounded-xl bg-canvas text-navy-300">
                    <ImageOff className="h-6 w-6" />
                  </div>
                )}
                <figcaption className="mt-1 text-xs text-navy-400">
                  {label}
                </figcaption>
              </figure>
            );
          })}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {details
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-navy-400">{label}</dt>
                <dd className="text-navy-800">{value}</dd>
              </div>
            ))}
        </dl>
      </div>
    </Modal>
  );
}
