// What a user can change on a drawing, and which tools support which option.
export interface Style {
  color?: string;
  width?: number;
  dash?: number; // 0 solid, 1 dashed, 2 dotted
  fill?: string;
  fillOpacity?: number;
  fillOn?: boolean;
  text?: string;
  textColor?: string;
  textSize?: number;
  bold?: boolean;
  italic?: boolean;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle' | 'bottom';
  extendLeft?: boolean;
  extendRight?: boolean;
  middle?: boolean;
  middleColor?: string;
  middleWidth?: number;
  middleDash?: number;
  middlePoint?: boolean;
  priceLabels?: boolean;
  stats?: boolean;
  leftArrow?: boolean;
  rightArrow?: boolean;
  /** timeframes where the drawing is not shown */
  hiddenOn?: string[];
  /** long/short position: account size and percent risked */
  account?: number;
  risk?: number;
  /** fib retracement levels */
  levels?: FibLevel[];
}

export interface FibLevel { value: number; color: string; fill: string; on: boolean }

const fib = (value: number, color: string, fill: string): FibLevel => ({ value, color, fill, on: true });
/** `fill` colours the band between this level and the one before it. */
export const FIB_LEVELS: FibLevel[] = [
  fib(0, '#787b86', 'transparent'),
  fib(0.5, '#000000', 'rgba(120,120,120,0.38)'),
  fib(0.62, '#b2b5be', 'rgba(160,160,160,0.14)'),
  fib(0.705, '#e0434a', 'rgba(180,180,180,0.18)'),
  fib(0.79, '#b2b5be', 'rgba(200,80,90,0.30)'),
  fib(1, '#000000', 'rgba(130,50,60,0.40)'),
];

export const SEGMENTS = ['trend', 'ray', 'extended', 'info', 'arrow'];
export const FILLED = ['rect', 'rotrect', 'channel', 'regression', 'flat', 'disjoint', 'circle', 'ellipse', 'polyline', 'triangle', 'arc'];
export const ALERTS = [...SEGMENTS, 'hline', 'hray', 'rect'];
export const NO_COLOR = ['long', 'short'];

export const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/** The values a tool starts with, so the menus show the right state. */
export function defaults(tool: string): Style {
  return {
    color: tool === 'highlight' ? '#ffc107' : '#2962ff',
    width: tool === 'highlight' ? 16 : tool === 'brush' || tool === 'fib' ? 2 : 1,
    dash: 0,
    fill: '#2962ff',
    fillOpacity: tool === 'rect' ? 0.2 : 0.1,
    fillOn: true,
    text: '',
    textSize: 14,
    // On lines the text continues from the end of the line, level with it.
    hAlign: [...SEGMENTS, 'hline', 'hray'].includes(tool) ? 'right' : 'center',
    vAlign: [...SEGMENTS, 'hline', 'hray', 'rect'].includes(tool) ? 'middle' : 'top',
    extendLeft: tool === 'extended',
    extendRight: tool === 'extended' || tool === 'ray',
    account: 1000,
    risk: 15,
    levels: FIB_LEVELS,
    middle: false,
    middleColor: '#787b86',
    middleWidth: 1,
    middleDash: 1,
    stats: tool === 'info',
    rightArrow: tool === 'arrow',
  };
}
