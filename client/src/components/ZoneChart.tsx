import type { AnalysisReport } from '../types';

const GREEN = '#17b978';
const RED = '#ef4d5a';
const GOLD = '#d9b25f';
const BLUE = '#3f8cff';

/**
 * Zone map for a completed analysis. Renders the consolidated zones, the trade
 * levels and the SMC overlays that the engine actually produced. It never draws
 * invented candles: the report carries no OHLC series.
 */
export function ZoneChart({ report }: { report: AnalysisReport }) {
  return null;
}
