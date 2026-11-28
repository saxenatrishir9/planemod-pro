import Plotly, {
  type PlotlyConfig,
  type PlotlyLayout,
  type PlotlyTrace,
} from 'plotly.js-basic-dist-min';
import { useEffect, useMemo, useRef } from 'react';

interface PlotlyChartProps {
  data: PlotlyTrace[];
  layout: PlotlyLayout;
  className?: string;
  staticPlot?: boolean;
}

const PlotlyLib =
  (Plotly as unknown as { default?: typeof Plotly }).default ?? Plotly;

export function PlotlyChart({
  data,
  layout,
  className,
  staticPlot = false,
}: PlotlyChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const plotlyConfig = useMemo<PlotlyConfig>(
    () => ({
      responsive: true,
      displayModeBar: false,
      staticPlot,
    }),
    [staticPlot],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const mergedLayout: PlotlyLayout = {
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(15,23,42,0.45)',
      font: {
        color: '#94a3b8',
        size: 10,
        family: 'Inter, ui-sans-serif, system-ui, sans-serif',
      },
      margin: { l: 42, r: 12, t: 28, b: 34 },
      autosize: true,
      ...layout,
    };

    void PlotlyLib.react(el, data, mergedLayout, plotlyConfig);
  }, [data, layout, plotlyConfig]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        PlotlyLib.Plots?.resize(el);
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      PlotlyLib.purge(el);
    };
  }, []);

  return <div ref={containerRef} className={className ?? 'h-full w-full min-w-0'} />;
}
