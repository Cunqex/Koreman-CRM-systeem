import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { SampleHolderAliasRow, SampleRow } from "@/types/database";

/** Stalen, eventueel beperkt tot één agent of architect. RLS doet de rest. */
export function useSamples(filter?: {
  agentId?: string;
  architectId?: string;
}) {
  return useQuery({
    queryKey: ["samples", filter?.agentId ?? null, filter?.architectId ?? null],
    queryFn: async (): Promise<SampleRow[]> => {
      let query = supabase.from("samples").select("*").order("sample_no");
      if (filter?.agentId) query = query.eq("agent_id", filter.agentId);
      if (filter?.architectId)
        query = query.eq("architect_id", filter.architectId);
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
  });
}

export function useSampleAliases(enabled: boolean) {
  return useQuery({
    queryKey: ["sample-aliases"],
    enabled,
    queryFn: async (): Promise<SampleHolderAliasRow[]> => {
      const { data, error } = await supabase
        .from("sample_holder_aliases")
        .select("*")
        .order("name");
      if (error) throw error;
      return data;
    },
  });
}

export function photoUrl(path: string | null | undefined) {
  return path ? `${import.meta.env.BASE_URL}${path}` : null;
}

const LENT = "uitgeleend";

/** Status, dagen uit en of de retourdatum verstreken is. */
export function sampleState(sample: SampleRow, today = new Date()) {
  const lent = sample.status.toLowerCase() === LENT;
  const day = 24 * 60 * 60 * 1000;
  const start = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  ).getTime();
  const daysOut =
    lent && sample.lent_at
      ? Math.max(0, Math.round((start - Date.parse(sample.lent_at)) / day))
      : null;
  const overdue =
    lent && sample.return_expected
      ? Date.parse(sample.return_expected) < start
      : false;
  return { lent, daysOut, overdue };
}
