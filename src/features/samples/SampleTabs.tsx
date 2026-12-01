import { SamplesTable } from "./SamplesTable";
import { useSamples } from "./queries";

/** Stalen die bij deze architect liggen. */
export function ArchitectSamples({ architectId }: { architectId: string }) {
  const { data = [], isLoading, error } = useSamples({ architectId });
  return (
    <SamplesTable
      samples={data}
      loading={isLoading}
      error={error}
      showHolder={false}
    />
  );
}

/** Stalen bij de agent zelf én bij haar architecten. */
export function AgentSamples({ agentId }: { agentId: string }) {
  const { data = [], isLoading, error } = useSamples({ agentId });
  return <SamplesTable samples={data} loading={isLoading} error={error} />;
}
