import { resourceUsageQueries } from './useMimirResourceUsage';
import { workloadDiagnosticsQueries } from './useMimirWorkloadDiagnostics';

/**
 * The queries the classic deployment details pane sends, pinned to the
 * text they had before the Software section's pod selection: the Software
 * pages use `resourceUsageQueriesOfPods` and
 * `workloadDiagnosticsQueriesOfPods` instead.
 */
describe('the classic pages’ workload queries', () => {
  it('ask about the resource usage of the pods named `<name>-…`, as before', () => {
    expect(resourceUsageQueries('thyme-juniper', 'shop', 'checkout')).toEqual({
      cpuUsageQuery:
        'sum(rate(container_cpu_usage_seconds_total{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*",container!=""}[5m]))',
      memoryUsageQuery:
        'sum(avg_over_time(container_memory_working_set_bytes{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*",container!=""}[5m]))',
      requestsQuery:
        'sum by (resource)(kube_pod_container_resource_requests{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*",container!="",resource=~"cpu|memory"})',
      limitsQuery:
        'sum by (resource)(kube_pod_container_resource_limits{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*",container!="",resource=~"cpu|memory"})',
    });
  });

  it('ask about the diagnostics of the pods named `<name>-…`, as before', () => {
    expect(
      workloadDiagnosticsQueries('thyme-juniper', 'shop', 'checkout'),
    ).toEqual({
      waitingQuery:
        'kube_pod_container_status_waiting_reason{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*"} == 1',
      terminatedQuery:
        'kube_pod_container_status_terminated_reason{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*"} == 1',
      restartsQuery:
        'sum by (container) (kube_pod_container_status_restarts_total{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*"})',
      phasesQuery:
        'count by (phase) (kube_pod_status_phase{cluster_id="thyme-juniper",namespace="shop",pod=~"checkout-.*"} == 1)',
      conditionsQuery:
        'kube_deployment_status_condition{cluster_id="thyme-juniper",namespace="shop",deployment="checkout"} == 1',
    });
  });
});
