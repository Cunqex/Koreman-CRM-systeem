import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/features/auth/SessionProvider";
import { useArchitects, useProfiles } from "@/features/architects/queries";
import {
  sampleState,
  useSampleAliases,
  useSamples,
} from "@/features/samples/queries";
import { SamplesTable } from "@/features/samples/SamplesTable";
import { formatDateTime, number, type AppLanguage } from "@/lib/format";
import type { SampleRow } from "@/types/database";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  KpiCard,
  PageHeader,
  Select,
  Tabs,
} from "@/components/ui";

type Filter = "all" | "lent" | "overdue" | "stock" | "unmatched";

export function SamplesPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? "nl") as AppLanguage;
  const { isAdmin } = useSession();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const { data: samples = [], isLoading, error } = useSamples();

  const stats = useMemo(() => {
    const states = samples.map((s) => ({ s, ...sampleState(s) }));
    return {
      total: samples.length,
      lent: states.filter((x) => x.lent).length,
      overdue: states.filter((x) => x.overdue).length,
      stock: samples.filter((s) =>
        s.status.toLowerCase().startsWith("op voorraad"),
      ).length,
      unmatched: samples.filter((s) => !s.agent_id && !s.architect_id).length,
      lastSync: samples.reduce<string | null>(
        (max, s) => (!max || s.synced_at > max ? s.synced_at : max),
        null,
      ),
    };
  }, [samples]);

  const rows = useMemo(() => {
    return samples.filter((sample) => {
      const state = sampleState(sample);
      switch (filter) {
        case "lent":
          return state.lent;
        case "overdue":
          return state.overdue;
        case "stock":
          return sample.status.toLowerCase().startsWith("op voorraad");
        case "unmatched":
          return !sample.agent_id && !sample.architect_id;
        default:
          return true;
      }
    });
  }, [samples, filter]);

  const tabs = [
    { key: "all", label: t("common.all"), count: stats.total },
    { key: "lent", label: t("samples.filterLent"), count: stats.lent },
    { key: "overdue", label: t("samples.overdue"), count: stats.overdue },
    { key: "stock", label: t("samples.filterStock"), count: stats.stock },
    ...(isAdmin && stats.unmatched > 0
      ? [
          {
            key: "unmatched",
            label: t("samples.unmatched"),
            count: stats.unmatched,
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t("samples.title")}
        description={
          stats.lastSync
            ? t("samples.syncedAt", {
                at: formatDateTime(stats.lastSync, lang),
              })
            : t("samples.excelLeading")
        }
        search={{ value: search, onChange: setSearch }}
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={t("samples.kpiTotal")}
          value={number(stats.total)}
          loading={isLoading}
        />
        <KpiCard
          label={t("samples.filterLent")}
          value={number(stats.lent)}
          tone="blue"
          loading={isLoading}
        />
        <KpiCard
          label={t("samples.overdue")}
          value={number(stats.overdue)}
          tone="purple"
          loading={isLoading}
        />
        <KpiCard
          label={t("samples.filterStock")}
          value={number(stats.stock)}
          tone="green"
          loading={isLoading}
        />
      </div>

      {isAdmin ? <UnmatchedHolders samples={samples} /> : null}

      <Tabs
        items={tabs}
        active={filter}
        onChange={(key) => setFilter(key as Filter)}
        className="mb-4"
      />

      <Card>
        <SamplesTable
          samples={rows}
          loading={isLoading}
          error={error}
          search={search}
        />
      </Card>

      <p className="mt-3 text-xs text-navy-400">{t("samples.excelLeading")}</p>
    </>
  );
}

/** Namen uit "In bezit van" die nog aan niemand in het portaal hangen. */
function UnmatchedHolders({ samples }: { samples: SampleRow[] }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { profile } = useSession();
  const { data: profiles = [] } = useProfiles();
  const { data: architects = [] } = useArchitects();
  const { data: aliases = [] } = useSampleAliases(true);
  const [choice, setChoice] = useState<Record<string, string>>({});

  const names = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of samples) {
      if (s.agent_id || s.architect_id) continue;
      const name = s.holder_name?.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [samples]);

  const link = useMutation({
    mutationFn: async ({ name, target }: { name: string; target: string }) => {
      const [kind, id] = target.split(":");
      const existing = aliases.find(
        (a) => a.name.trim().toLowerCase() === name.toLowerCase(),
      );
      const values = {
        agent_id: kind === "agent" ? id : null,
        architect_id: kind === "architect" ? id : null,
      };
      const { error } = existing
        ? await supabase
            .from("sample_holder_aliases")
            .update(values)
            .eq("id", existing.id)
        : await supabase
            .from("sample_holder_aliases")
            .insert({ name, ...values, created_by: profile?.id ?? null });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["samples"] });
      void queryClient.invalidateQueries({ queryKey: ["sample-aliases"] });
    },
  });

  if (names.length === 0) return null;

  const agents = profiles.filter(
    (p) => p.role === "agent" || p.role === "subagent",
  );

  return (
    <Card className="mb-4">
      <CardHeader
        title={t("samples.linkTitle")}
        description={t("samples.linkHelp")}
      />
      <CardBody className="space-y-3">
        {link.error ? (
          <Alert tone="error">{(link.error as Error).message}</Alert>
        ) : null}
        {names.map(([name, count]) => (
          <div key={name} className="flex flex-wrap items-center gap-3">
            <div className="min-w-40">
              <p className="font-medium text-navy-900">{name}</p>
              <p className="text-xs text-navy-400">
                {t("samples.countSamples", { count })}
              </p>
            </div>
            <Select
              aria-label={t("samples.linkTo", { name })}
              className="max-w-xs"
              value={choice[name] ?? ""}
              onChange={(event) =>
                setChoice((c) => ({ ...c, [name]: event.target.value }))
              }
            >
              <option value="">{t("samples.chooseTarget")}</option>
              <optgroup label={t("roles.agent")}>
                {agents.map((p) => (
                  <option key={p.id} value={`agent:${p.id}`}>
                    {p.is_house_account
                      ? t("users.houseAccountOption")
                      : p.full_name}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t("architect.other")}>
                {architects.map((a) => (
                  <option key={a.id} value={`architect:${a.id}`}>
                    {a.company_name || `${a.first_name} ${a.last_name}`}
                  </option>
                ))}
              </optgroup>
            </Select>
            <Button
              variant="secondary"
              icon={<Link2 className="h-4 w-4" />}
              disabled={!choice[name]}
              loading={link.isPending && link.variables?.name === name}
              onClick={() => link.mutate({ name, target: choice[name] })}
            >
              {t("samples.link")}
            </Button>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
