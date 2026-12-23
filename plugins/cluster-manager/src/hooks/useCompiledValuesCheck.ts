import { useEffect, useState } from 'react';

import type { ChartValuesSchema } from '../lib/appDeployments';
import type { ValuesCheck } from '../lib/valuesSchema';

/**
 * The check of a chart's schema, none for one that does not compile. The
 * validator is large and only this step needs it, so it loads here and not
 * with the Software section. One that does not load leaves no check.
 */
export function useCompiledValuesCheck(answer: ChartValuesSchema | undefined): {
  check: ValuesCheck | undefined;
  isLoading: boolean;
} {
  const [compiled, setCompiled] = useState<{
    of: ChartValuesSchema;
    check: ValuesCheck | undefined;
  }>();
  useEffect(() => {
    if (!answer?.compiles) {
      return undefined;
    }
    let isCurrent = true;
    import('../lib/valuesSchema')
      .then(({ compileValuesCheck }) => compileValuesCheck(answer))
      .catch(() => undefined)
      .then(check => {
        if (isCurrent) {
          setCompiled({ of: answer, check });
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [answer]);
  // A check of an earlier answer is never used for this one.
  const isCompiled = compiled !== undefined && compiled.of === answer;
  return {
    check: isCompiled ? compiled.check : undefined,
    isLoading: Boolean(answer?.compiles) && !isCompiled,
  };
}
