declare module 'plotly.js-basic-dist-min' {
  export interface PlotlyTrace {
    x?: number[];
    y?: number[];
    type?: 'scatter';
    mode?: 'lines' | 'markers' | 'lines+markers';
    name?: string;
    line?: {
      color?: string;
      width?: number;
      dash?: 'solid' | 'dot' | 'dash' | 'longdash';
    };
    marker?: {
      color?: string;
      size?: number;
      line?: { color?: string; width?: number };
    };
    fill?: 'none' | 'tozeroy';
    fillcolor?: string;
    hovertemplate?: string;
  }

  export interface PlotlyLayout {
    margin?: { l?: number; r?: number; t?: number; b?: number };
    paper_bgcolor?: string;
    plot_bgcolor?: string;
    font?: { color?: string; size?: number; family?: string };
    title?: { text?: string; font?: { size?: number; color?: string }; x?: number };
    xaxis?: Record<string, unknown>;
    yaxis?: Record<string, unknown>;
    showlegend?: boolean;
    legend?: Record<string, unknown>;
    shapes?: Array<Record<string, unknown>>;
    autosize?: boolean;
  }

  export interface PlotlyConfig {
    responsive?: boolean;
    displayModeBar?: boolean;
    staticPlot?: boolean;
  }

  const Plotly: {
    react: (
      root: HTMLElement,
      data: PlotlyTrace[],
      layout?: PlotlyLayout,
      config?: PlotlyConfig,
    ) => Promise<void>;
    purge: (root: HTMLElement) => void;
    Plots?: {
      resize: (root: HTMLElement) => void;
    };
  };

  export default Plotly;
}
