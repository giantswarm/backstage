import { FleetAccessResponse } from '@giantswarm/backstage-plugin-gs-common';

/** Where the access of the broker-covered installations comes from. */
export type AccessSources = {
  /** Installations whose access the backend's answer gives. */
  server: string[];
  /** Installations the browser probes itself. */
  browser: string[];
};

/**
 * Splits the broker-covered installations between the backend's fleet
 * access answer and the browser's own probe. The browser probes everything
 * when reading on the server is switched off or the backend could not
 * answer, nothing while the answer is still on its way or the main session
 * is gone, and otherwise only what the answer leaves out.
 */
export function partitionAccess(
  installations: readonly string[],
  answer:
    | { kind: 'off' | 'failed' | 'pending' | 'signed-out' }
    | { kind: 'answered'; response: FleetAccessResponse },
): AccessSources {
  switch (answer.kind) {
    case 'off':
    case 'failed':
      return { server: [], browser: [...installations] };
    case 'pending':
    case 'signed-out':
      return { server: [], browser: [] };
    case 'answered': {
      const answered = answer.response.installations;
      return {
        server: installations.filter(name => name in answered),
        browser: installations.filter(name => !(name in answered)),
      };
    }
    default:
      throw new Error(
        `Unhandled fleet access answer: ${JSON.stringify(answer)}`,
      );
  }
}
