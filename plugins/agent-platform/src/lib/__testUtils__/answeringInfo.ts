import { TEST_PLATFORM_NAMESPACE } from '../__fixtures__/organizations';

/**
 * agent-manager's `get_info` as a test's installation answers it: the
 * platform's namespace {@link TEST_PLATFORM_NAMESPACE}, managing no other.
 */
export const TEST_AGENT_MANAGER_INFO = {
  namespaces: { default: TEST_PLATFORM_NAMESPACE, managed: [] },
};

type CallTool = (name: string, ...rest: any[]) => Promise<unknown>;

/**
 * A muster `callTool` that answers agent-manager's `get_info` itself and
 * hands every other tool to `callTool`, with the same arguments. An agent
 * tool reads `get_info` first, for the platform's namespace: a test whose
 * `callTool` answers every tool alike, or records the calls it asserts on,
 * then sees only the calls it is about.
 */
export function answeringInfo(
  callTool: CallTool,
  info: unknown = TEST_AGENT_MANAGER_INFO,
): CallTool {
  return (name, ...rest) =>
    name === 'x_agent-manager_get_info'
      ? Promise.resolve(info)
      : callTool(name, ...rest);
}
