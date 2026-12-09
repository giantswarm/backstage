import { useMemo } from 'react';
import { Button, ButtonIcon, Flex, Text } from '@backstage/ui';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import CloseIcon from '@material-ui/icons/Close';

import type { GpuNodePoolRow } from '../../hooks/useGpuNodePools';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- GPU node pools and model hosting go through cluster-manager.
import type { NodePoolWriteResult } from '@giantswarm/backstage-plugin-cluster-manager';
import type { LifecycleStep } from '../../lib/lifecycle';
import {
  poolLifecycleSteps,
  poolPhase,
  poolPhaseLabel,
  poolTeardownSteps,
} from '../../lib/poolLifecycle';
import {
  serveChoiceLabel,
  serveIntentStep,
  type ServeIntent,
} from '../../lib/serveIntent';
import { serveSeedSearch } from '../../lib/modelManagerServe';
import type { ServedModel } from '../../lib/serving';
import { serveModelRouteRef } from '../../routes';
import { LifecycleSteps } from '../LifecycleSteps';

/** The pool whose lifecycle panel is open: Deploy's result, or a row's chevron. */
export type OpenedPool = {
  /** `<installation>/<cluster>/<cluster>-<pool>`, the row id. */
  id: string;
  installation: string;
  cluster: string;
  /** The pool name as given to `create_node_pool`. */
  poolName: string;
  /** Deploy's answer, when the panel opened from it: the objects stay readable here. */
  applied?: NodePoolWriteResult;
  /** Remove's answer, when the panel opened from an accepted Remove: the teardown's objects. */
  removed?: NodePoolWriteResult;
  /** RFC3339: when that Remove was accepted. */
  removedAt?: string;
};

/** The pool's serve intent as the panel shows it: the preset Deploy chose, its served model, the load in flight. */
export type PoolServeState = {
  intent: ServeIntent;
  /** The served model of the intent, while model-manager lists it. */
  model: ServedModel | undefined;
  /** `check_fit` → `load_model` is in flight. */
  loading: boolean;
  /** After a failed `load_model`: ask model-manager once more. */
  onRetry: () => void;
};

export type PoolLifecyclePanelProps = {
  opened: OpenedPool;
  /** The pool's row, once `list_node_pools` lists it. */
  row: GpuNodePoolRow | undefined;
  /** The preset Deploy chose to serve on this pool, if any (giantswarm/backstage#2437). */
  serve?: PoolServeState;
  onClose: () => void;
};

export const SERVE_FIRST_MODEL = 'Serve your first model';
export const TRY_SERVING_AGAIN = 'Try serving again';

/**
 * The link to Serve model on the pool: the installation, cluster and pool
 * preselected (giantswarm/backstage#2415), and the preset too where the pool
 * carries a serve intent (giantswarm/backstage#2437) — `serveModelRouteRef`'s
 * query (`serveSeedSearch`).
 */
export function serveFirstModelHref(
  servePath: string,
  opened: Pick<OpenedPool, 'installation' | 'cluster' | 'poolName'>,
  preset?: string,
): string {
  return `${servePath}${serveSeedSearch({
    installation: opened.installation,
    cluster: opened.cluster,
    pool: opened.poolName,
    model: preset,
  })}`;
}

/**
 * What happens underneath after Deploy and after Remove, per pool. After
 * Deploy: the lifecycle steps from `list_node_pools` and `list_clusters`,
 * ending in **Serve your first model** once every step is done — or, where
 * Deploy carried a preset, in **Serving <preset>**: the served model's own
 * timeline once model-manager has it, `check_fit`'s reason where the preset
 * fits no size of the pool (`lib/serveIntent`). After Remove (or while
 * cluster-manager reports `removing`): the teardown's groups from the
 * delete's answer, in progress while `list_node_pools` still lists their
 * objects as pending, until the pool is gone from the list. Opened by Deploy
 * or Remove (their objects stay listed here, and Deploy's word on the zones
 * and the model cache — `zonesNote`, `cache.note`) or by the row's chevron;
 * the reads keep coming while the pool is unsettled, so the steps turn done
 * as the managers report them.
 */
export function PoolLifecyclePanel({
  opened,
  row,
  serve,
  onClose,
}: PoolLifecyclePanelProps) {
  const serveRoute = useRouteRef(serveModelRouteRef);
  const phase = row ? poolPhase(row.pool, row.cluster) : undefined;
  const removing = Boolean(opened.removed) || phase === 'removing';
  const steps = useMemo<LifecycleStep[]>(() => {
    if (removing) {
      // Until cluster-manager reports the teardown, every object of the
      // delete's answer is still assumed present.
      let pending = row?.pool.pending ?? [];
      if (row && phase !== 'removing') {
        pending = opened.removed?.objects ?? [];
      }
      return poolTeardownSteps({
        cluster: opened.cluster,
        poolName: opened.poolName,
        removed: opened.removed,
        removedAt: opened.removedAt,
        pending,
        gone: !row,
      });
    }
    if (!row) {
      return [];
    }
    const lifecycle = poolLifecycleSteps(row.pool, row.cluster);
    const allDone = lifecycle.every(step => step.state === 'done');
    if (serve) {
      return [
        ...lifecycle,
        serveIntentStep({
          intent: serve.intent,
          stackReady: allDone,
          loading: serve.loading,
          model: serve.model,
          serveAnotherHref: serveRoute
            ? serveFirstModelHref(serveRoute(), opened)
            : undefined,
          servePresetHref: serveRoute
            ? serveFirstModelHref(serveRoute(), opened, serve.intent.preset)
            : undefined,
        }),
      ];
    }
    const first: LifecycleStep = {
      id: 'serve',
      title: SERVE_FIRST_MODEL,
      state: allDone ? 'done' : 'pending',
      message: allDone
        ? 'the pool, the operator and the serving stack are ready'
        : 'once the steps above are done',
      action: serveRoute
        ? {
            label: SERVE_FIRST_MODEL,
            to: serveFirstModelHref(serveRoute(), opened),
          }
        : undefined,
    };
    return [...lifecycle, first];
  }, [row, opened, serve, serveRoute, phase, removing]);

  const fullName = `${opened.cluster}-${opened.poolName}`;
  const serveFailed = serve?.intent.outcome?.kind === 'failed';
  return (
    <Flex
      direction="column"
      gap="3"
      data-testid="pool-lifecycle"
      style={{
        border: '1px solid var(--bui-border)',
        borderRadius: 'var(--bui-radius-3)',
        padding: 'var(--bui-space-3)',
      }}
    >
      <Flex justify="between" align="center" gap="2">
        <Flex gap="2" align="baseline" style={{ flexWrap: 'wrap' }}>
          <Text as="span" variant="title-x-small">
            Pool {fullName}
          </Text>
          <Text as="span" variant="body-small" color="secondary">
            {opened.installation}
            {row && ` · ${poolPhaseLabel(row.pool, row.cluster)}`}
            {!row && opened.removed && ' · removed'}
            {serve &&
              !removing &&
              ` · serving ${serveChoiceLabel(serve.intent)}`}
          </Text>
        </Flex>
        <ButtonIcon
          size="small"
          variant="tertiary"
          icon={<CloseIcon />}
          aria-label={`Close lifecycle of pool ${fullName}`}
          onPress={onClose}
        />
      </Flex>
      {row || removing ? (
        <LifecycleSteps
          steps={steps}
          aria-label={`Lifecycle of pool ${fullName}`}
        />
      ) : (
        <Text as="p" variant="body-small" color="secondary">
          cluster-manager does not list the pool yet — the first read after
          Deploy follows in a moment.
        </Text>
      )}
      {!row && opened.removed && (
        <Text
          as="p"
          variant="body-small"
          color="secondary"
          data-testid="pool-removed"
        >
          The pool is gone: cluster-manager no longer lists it.
        </Text>
      )}
      {serve && serveFailed && !removing && (
        <Flex gap="2" align="center">
          <Button
            size="small"
            variant="secondary"
            onPress={serve.onRetry}
            isDisabled={serve.loading}
          >
            {TRY_SERVING_AGAIN}
          </Button>
          <Text as="span" variant="body-small" color="secondary">
            check_fit and load_model as you, once more
          </Text>
        </Flex>
      )}
      {opened.applied && (
        <Text
          as="p"
          variant="body-small"
          color="secondary"
          data-testid="applied-objects"
          style={{ overflowWrap: 'anywhere' }}
        >
          Applied as you:{' '}
          {opened.applied.objects
            .map(object => `${object.kind} ${object.name}: ${object.action}`)
            .join(' · ')}
        </Text>
      )}
      {opened.applied?.zonesNote && (
        <Text
          as="p"
          variant="body-small"
          color="secondary"
          data-testid="applied-zones"
        >
          Zones: {opened.applied.zonesNote}
        </Text>
      )}
      {opened.applied?.cache && (
        <Text
          as="p"
          variant="body-small"
          color="secondary"
          data-testid="applied-cache"
        >
          Model cache {opened.applied.cache.enabled ? 'on' : 'off'}:{' '}
          {opened.applied.cache.note}
        </Text>
      )}
    </Flex>
  );
}
