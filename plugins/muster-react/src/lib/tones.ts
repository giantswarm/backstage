import type {
  StatusDotTone,
  Tone,
} from '@giantswarm/backstage-plugin-ui-react';
import { MCPServerSeverity } from './k8s';

/**
 * Maps an MCPServer's severity onto a badge tone.
 *
 * Stays here rather than moving with the palette: it takes a muster type, so a
 * generic component library has no business knowing about it.
 */
export function severityTone(severity: MCPServerSeverity): Tone {
  switch (severity) {
    case 'ok':
      return 'ok';
    case 'warning':
      return 'warning';
    case 'error':
      return 'error';
    default:
      return 'neutral';
  }
}

/** The MCPServer severity as a `StatusDot` tone. */
export const SEVERITY_DOT_TONE: Record<MCPServerSeverity, StatusDotTone> = {
  ok: 'success',
  warning: 'warning',
  error: 'danger',
  unknown: 'neutral',
};
