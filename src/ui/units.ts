/**
 * UI-only unit conversion helpers between SI and Imperial.
 * Internal physics and Zustand store values always stay strictly in SI.
 */

export type UnitSystem = 'si' | 'imperial';

export type QuantityKind =
  | 'length'
  | 'area'
  | 'mass'
  | 'airspeed'
  | 'altitude'
  | 'roc'
  | 'power'
  | 'range'
  | 'angle'
  | 'ratio'
  | 'percent';

const M_TO_FT = 3.280839895013123;
const M2_TO_FT2 = 10.763910416709722;
const KG_TO_LB = 2.2046226218487757;
const MS_TO_KT = 1.9438444924406046;
const MS_TO_FPM = 196.8503937007874;
const W_TO_HP = 1.0 / 745.6998715822702;
const KM_TO_NM = 0.5399568034557235;

export function toDisplay(
  valueSI: number,
  kind: QuantityKind,
  unit: UnitSystem,
): number {
  if (unit === 'si') {
    if (kind === 'power') return valueSI / 1000.0; // W -> kW
    if (kind === 'percent') return valueSI * 100.0;
    return valueSI;
  }

  switch (kind) {
    case 'length':
    case 'altitude':
      return valueSI * M_TO_FT;
    case 'area':
      return valueSI * M2_TO_FT2;
    case 'mass':
      return valueSI * KG_TO_LB;
    case 'airspeed':
      return valueSI * MS_TO_KT;
    case 'roc':
      return valueSI * MS_TO_FPM;
    case 'power':
      return valueSI * W_TO_HP;
    case 'range':
      return valueSI * KM_TO_NM;
    case 'percent':
      return valueSI * 100.0;
    case 'angle':
    case 'ratio':
      return valueSI;
  }
}

export function fromDisplay(
  valueUI: number,
  kind: QuantityKind,
  unit: UnitSystem,
): number {
  if (unit === 'si') {
    if (kind === 'power') return valueUI * 1000.0; // kW -> W
    if (kind === 'percent') return valueUI / 100.0;
    return valueUI;
  }

  switch (kind) {
    case 'length':
    case 'altitude':
      return valueUI / M_TO_FT;
    case 'area':
      return valueUI / M2_TO_FT2;
    case 'mass':
      return valueUI / KG_TO_LB;
    case 'airspeed':
      return valueUI / MS_TO_KT;
    case 'roc':
      return valueUI / MS_TO_FPM;
    case 'power':
      return valueUI / W_TO_HP;
    case 'range':
      return valueUI / KM_TO_NM;
    case 'percent':
      return valueUI / 100.0;
    case 'angle':
    case 'ratio':
      return valueUI;
  }
}

export function unitLabel(kind: QuantityKind, unit: UnitSystem): string {
  switch (kind) {
    case 'length':
      return unit === 'si' ? 'm' : 'ft';
    case 'altitude':
      return unit === 'si' ? 'm' : 'ft';
    case 'area':
      return unit === 'si' ? 'm²' : 'ft²';
    case 'mass':
      return unit === 'si' ? 'kg' : 'lb';
    case 'airspeed':
      return unit === 'si' ? 'm/s' : 'kt';
    case 'roc':
      return unit === 'si' ? 'm/s' : 'ft/min';
    case 'power':
      return unit === 'si' ? 'kW' : 'hp';
    case 'range':
      return unit === 'si' ? 'km' : 'NM';
    case 'angle':
      return '°';
    case 'percent':
      return '%';
    case 'ratio':
      return '';
  }
}

export function formatQuantity(
  valueSI: number,
  kind: QuantityKind,
  unit: UnitSystem,
  decimals?: number,
): string {
  const val = toDisplay(valueSI, kind, unit);
  const label = unitLabel(kind, unit);
  let dp = decimals;
  if (dp === undefined) {
    if (kind === 'altitude' || kind === 'range') dp = 0;
    else if (kind === 'mass' && unit === 'imperial') dp = 0;
    else if (kind === 'roc' && unit === 'imperial') dp = 0;
    else if (kind === 'power') dp = 1;
    else dp = 2;
  }
  return label ? `${val.toFixed(dp)} ${label}` : val.toFixed(dp);
}
