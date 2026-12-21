import type { ComponentDefinition } from '../../engine/electric/types';

/**
 * Bauteilkatalog M3 (Gleichstrom). Werte sind Modellwerte.
 * Zweipolige Bauteile: Port A links, Port B rechts (bei Drehung 0).
 * Quellen und Voltmeter: B ist der Pluspol.
 */
export const COMPONENTS: readonly ComponentDefinition[] = [
  {
    key: 'supply',
    name: 'Netzteil',
    model: 'source',
    length: 3,
    params: [
      { key: 'voltage', label: 'Spannung', unit: 'V', min: 0, max: 1000, default: 12 },
      { key: 'currentLimit', label: 'Strombegrenzung', unit: 'A', min: 0.01, max: 1000, default: 10 },
    ],
    color: [70, 90, 150],
    symbol: 'U',
    maxTemperatureK: 400,
    description: 'Externe Gleichspannungsquelle (ideal, ohne Innenwiderstand) mit Strombegrenzung. Gelieferte Energie wird als externe Zufuhr gebucht. Pluspol rechts.',
  },
  {
    key: 'battery',
    name: 'Batterie',
    model: 'battery',
    length: 3,
    params: [
      { key: 'voltage', label: 'Leerlaufspannung', unit: 'V', min: 0.1, max: 1000, default: 12 },
      { key: 'internalResistance', label: 'Innenwiderstand', unit: 'Ω', min: 0.001, max: 100, default: 0.05 },
      { key: 'capacityWh', label: 'Kapazität', unit: 'Wh', min: 0.01, max: 1000, default: 1 },
    ],
    color: [60, 120, 80],
    symbol: 'B',
    maxTemperatureK: 420,
    description: 'Energiespeicher mit konstanter Leerlaufspannung und Innenwiderstand. Verluste I²·Ri erwärmen das Gehäuse. Pluspol rechts.',
  },
  {
    key: 'resistor',
    name: 'Widerstand',
    model: 'resistor',
    length: 3,
    params: [{ key: 'resistance', label: 'Widerstand', unit: 'Ω', min: 0.001, max: 1e9, default: 6 }],
    color: [150, 120, 80],
    symbol: 'R',
    maxTemperatureK: 600,
    description: 'Ohmscher Widerstand. Die gesamte aufgenommene Leistung wird zu Wärme im Gehäuse.',
  },
  {
    key: 'lamp',
    name: 'Lampe',
    model: 'lamp',
    length: 3,
    params: [
      { key: 'ratedVoltage', label: 'Nennspannung', unit: 'V', min: 0.1, max: 1000, default: 12 },
      { key: 'ratedPower', label: 'Nennleistung', unit: 'W', min: 0.01, max: 10000, default: 10 },
    ],
    color: [120, 110, 60],
    symbol: 'L',
    maxTemperatureK: 800,
    description: 'Konstanter Widerstand R = U²/P. Helligkeit zeigt P/Pₙ. Das Licht wird im Modell vollständig im Gehäuse zu Wärme.',
  },
  {
    key: 'heater',
    name: 'Heizelement',
    model: 'heater',
    length: 3,
    params: [
      { key: 'ratedVoltage', label: 'Nennspannung', unit: 'V', min: 0.1, max: 1000, default: 12 },
      { key: 'ratedPower', label: 'Nennleistung', unit: 'W', min: 0.01, max: 100000, default: 100 },
    ],
    color: [150, 70, 50],
    symbol: 'H',
    maxTemperatureK: 1100,
    description: 'Konstanter Widerstand R = U²/P, gibt die Leistung als Wärme an die Umgebung ab (z. B. Wasser erhitzen).',
  },
  {
    key: 'switch',
    name: 'Schalter',
    model: 'switch',
    length: 3,
    params: [],
    color: [90, 90, 100],
    symbol: 'S',
    maxTemperatureK: 400,
    description: 'Ein/Aus über den Inspektor. Geschlossen: Kontaktwiderstand 1 mΩ (Modellwert).',
  },
  {
    key: 'fuse',
    name: 'Sicherung',
    model: 'fuse',
    length: 3,
    params: [{ key: 'ratedCurrent', label: 'Auslösestrom', unit: 'A', min: 0.01, max: 1000, default: 5 }],
    color: [140, 140, 150],
    symbol: 'F',
    maxTemperatureK: 600,
    description: 'Löst aus, wenn der Strom 3 Ticks (0,1 s) über dem Auslösestrom liegt. Widerstand 10 mΩ. Rücksetzen im Inspektor.',
  },
  {
    key: 'voltmeter',
    name: 'Voltmeter',
    model: 'voltmeter',
    length: 3,
    params: [],
    color: [50, 110, 130],
    symbol: 'V',
    maxTemperatureK: 400,
    description: 'Misst V(rechts) − V(links). Idealer Innenwiderstand (belastet nicht). Ohne gemeinsamen Stromkreis kein Messwert.',
  },
  {
    key: 'ammeter',
    name: 'Amperemeter',
    model: 'ammeter',
    length: 3,
    params: [],
    color: [130, 80, 120],
    symbol: 'A',
    maxTemperatureK: 400,
    description: 'Misst den Strom von links nach rechts. Wird in Reihe geschaltet; Innenwiderstand 1 mΩ.',
  },
  {
    key: 'ground',
    name: 'Masse',
    model: 'ground',
    length: 1,
    params: [],
    color: [80, 80, 80],
    symbol: '⏚',
    maxTemperatureK: 2000,
    description: 'Bezugspunkt 0 V. Alle Massepunkte sind miteinander verbunden. Verbindet sich mit Leitern auf allen vier Seiten.',
  },
];

/** Kontaktwiderstand geschlossener Schalter (Ω). */
export const SWITCH_RESISTANCE = 1e-3;
/** Widerstand einer intakten Sicherung (Ω). */
export const FUSE_RESISTANCE = 1e-2;
/** Innenwiderstand des Amperemeters (Ω). */
export const AMMETER_RESISTANCE = 1e-3;
/** Ticks über Nennstrom bis zur Auslösung. */
export const FUSE_TRIP_TICKS = 3;
