import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useMemo } from 'react';

interface MathFormulaProps {
  tex: string;
  displayMode?: boolean;
  className?: string;
}

export function MathFormula({
  tex,
  displayMode = false,
  className = '',
}: MathFormulaProps) {
  const html = useMemo(
    () =>
      katex.renderToString(tex, {
        displayMode,
        throwOnError: false,
        strict: false,
      }),
    [tex, displayMode],
  );

  return (
    <span
      className={
        displayMode
          ? `block max-w-full overflow-x-auto py-1 text-slate-100 ${className}`
          : `inline-block align-middle text-slate-200 ${className}`
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
