export type MetricCase = { firstContactAt: Date | null; resolvedAt: Date | null; outcome: string | null; rescued: boolean };

export function opsMetrics(cohort: MetricCase[]) {
  const contacted = cohort.filter(row => row.firstContactAt !== null);
  const resolved = contacted.filter(row => row.resolvedAt !== null);
  const durations = resolved.map(row => Math.max(0, row.resolvedAt!.getTime() - row.firstContactAt!.getTime())).sort((a, b) => a - b);
  const midpoint = Math.floor(durations.length / 2);
  const rescued = contacted.filter(row => row.rescued).length;
  return {
    contacted: contacted.length,
    resolved: resolved.length,
    rescued,
    rescuedPercent: contacted.length ? rescued * 100 / contacted.length : null,
    medianResolveMs: !durations.length ? null : durations.length % 2 ? durations[midpoint] : (durations[midpoint - 1] + durations[midpoint]) / 2,
    rto: resolved.filter(row => row.outcome === 'rto_committed').length,
    human: resolved.filter(row => row.outcome === 'human_resolved').length,
    unresolved: contacted.length - resolved.length,
  };
}
