import type { SketchFile } from './Sketches';
import type { DesignRow, OrderLineShape } from '@/types/database';

/**
 * Prijsindicatie in de browser. Moet exact sporen met fn_order_lines_price in
 * de database; die rekent bij het opslaan opnieuw en is leidend.
 */
export type LineConfig = {
  designId: string;
  constructionId: string;
  widthCm: number;
  lengthCm: number;
  shape: OrderLineShape;
  colorMode: 'standard' | 'custom';
  colorArs?: string;
  colorKoreman?: string;
  pileHeight?: string;
  material?: string;
  quantity: number;
  notes?: string;
  sketches?: SketchFile[];
};

/** Kleuren zijn altijd eigen kleuren; 'custom' zodra er iets is ingevuld. */
export function colorModeOf(config: LineConfig): 'standard' | 'custom' {
  return config.colorArs?.trim() || config.colorKoreman?.trim() ? 'custom' : 'standard';
}

// 'kleur' komt alleen nog voor bij oudere orderregels.
export type CustomReason = 'maat' | 'vorm' | 'kleur' | 'maakwijze';

export function parseSize(value: string): [number, number] | null {
  const match = value.match(/(\d+(?:[.,]\d+)?)\s*[x×X*]\s*(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const a = Number(match[1].replace(',', '.'));
  const b = Number(match[2].replace(',', '.'));
  return [Math.min(a, b), Math.max(a, b)];
}

export function customReasons(design: DesignRow, config: LineConfig): CustomReason[] {
  const reasons: CustomReason[] = [];
  if (design.standard_sizes.length > 0) {
    const size = [
      Math.min(config.widthCm, config.lengthCm),
      Math.max(config.widthCm, config.lengthCm),
    ];
    const standard = design.standard_sizes.some((s) => {
      const parsed = parseSize(s);
      return parsed !== null && parsed[0] === size[0] && parsed[1] === size[1];
    });
    if (!standard) reasons.push('maat');
  }
  if (config.shape !== 'rechthoek') reasons.push('vorm');
  if (
    design.standard_construction_id &&
    config.constructionId !== design.standard_construction_id
  ) {
    reasons.push('maakwijze');
  }
  return reasons;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function estimateLine(
  design: DesignRow,
  config: LineConfig,
  pricePerM2: number | undefined,
  surchargePct: number,
) {
  const area =
    config.widthCm > 0 && config.lengthCm > 0
      ? round2((config.widthCm * config.lengthCm) / 10000)
      : 0;
  const reasons = customReasons(design, config);
  const surcharge = reasons.length > 0 ? surchargePct : 0;
  const base = pricePerM2 !== undefined ? round2(area * pricePerM2 * config.quantity) : null;
  const total =
    pricePerM2 !== undefined
      ? round2(area * pricePerM2 * config.quantity * (1 + surcharge / 100))
      : null;
  return { area, reasons, surcharge, base, total };
}
