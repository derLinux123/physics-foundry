import { MODEL } from '../core/units';
import type { Simulation } from '../core/simulation';
import { PHASE_LIQUID, PHASE_SOLID } from '../materials/registry';
import { footprint, ports, shaftSides, type ComponentDefinition, type ComponentInstance, type ElectricModel, type SignalLink } from '../electric/types';

/**
 * Signale (M7). Ein Signal ist eine Zahl, die ein Bauteil bereitstellt und ein anderes liest. Es
 * überträgt weder Stoff noch Energie. Messwerte (value) haben eine Einheit, Schaltsignale
 * (logic) liegen zwischen 0 (aus) und 1 (an).
 *
 * Takt: Am Ende eines Ticks lesen alle Quellen den gerade berechneten Zustand. Zu Beginn des
 * nächsten Ticks rechnen alle Logikbauteile gleichzeitig mit den alten Signalen, danach stellen
 * sich die Aktoren. Jede Stufe verzögert also um einen Tick; Schleifen können nicht hängen.
 *
 * Ohne gültiges Signal (Quelle fehlt oder ist defekt) schalten Aktoren ab.
 */
export type SignalKind = 'value' | 'logic';

export interface SignalOutput {
  label: string;
  unit: string;
  kind: SignalKind;
}

export interface SignalInput {
  /** Eingänge mit eigener Bedeutung; ein Eintrag = alle Verbindungen sind gleichwertig. */
  slots: readonly string[];
  /** Erlaubte Signalart; any = beides. */
  accepts: SignalKind | 'any';
  /** Höchstzahl Verbindungen je Eingang. */
  max: number;
}

/** Glättung aller Messwerte (Zeitkonstante in s), damit einzelne Dampfblasen nicht schalten. */
export const SIGNAL_SMOOTHING = 0.5;
/** Ab diesem Signalwert gilt ein Aktor als eingeschaltet. */
export const SIGNAL_ON = 0.5;
/** Kleinster Stellwert, unter dem stufenlose Aktoren ganz schließen. */
const MIN_CONTROL = 1e-3;

const LOGIC_OUT: readonly SignalOutput[] = [{ label: 'Schaltsignal', unit: '', kind: 'logic' }];

export function signalOutputs(def: ComponentDefinition): readonly SignalOutput[] {
  switch (def.model) {
    case 'tempsensor':
      return [{ label: 'Temperatur', unit: '°C', kind: 'value' }];
    case 'pressuresensor':
      return [{ label: 'Raumdruck', unit: 'bar', kind: 'value' }];
    case 'levelsensor':
      return [{ label: 'Füllstand', unit: 'cm', kind: 'value' }];
    case 'threshold':
    case 'logic':
    case 'latch':
    case 'timer':
    case 'handswitch':
      return LOGIC_OUT;
    case 'pi':
      return [{ label: 'Stellwert', unit: '', kind: 'logic' }];
    case 'counter':
      return [{ label: 'Zählerstand', unit: '', kind: 'value' }];
    case 'voltmeter':
      return [{ label: 'Spannung', unit: 'V', kind: 'value' }];
    case 'ammeter':
      return [{ label: 'Strom', unit: 'A', kind: 'value' }];
    case 'lamp':
    case 'heater':
    case 'source':
    case 'solar':
      return [{ label: 'Leistung', unit: 'W', kind: 'value' }];
    case 'battery':
      return [{ label: 'Ladung', unit: '%', kind: 'value' }];
    case 'pipegauge':
      return [
        { label: 'Durchfluss', unit: 'l/min', kind: 'value' },
        { label: 'Druck', unit: 'bar', kind: 'value' },
        { label: 'Temperatur', unit: '°C', kind: 'value' },
      ];
    case 'tank':
      return [
        { label: 'Druck', unit: 'bar', kind: 'value' },
        { label: 'Füllung', unit: '%', kind: 'value' },
      ];
    default:
      if (shaftSides(def.model) === 0) return [];
      return [
        { label: 'Drehzahl', unit: 'U/min', kind: 'value' },
        { label: 'Drehmoment', unit: 'N·m', kind: 'value' },
      ];
  }
}

/** Aktoren, deren Wirkung stufenlos mit dem Signal wächst (sonst nur an/aus). */
export function isProportional(model: ElectricModel): boolean {
  return model === 'valve' || model === 'drive' || model === 'source';
}

export function signalInput(def: ComponentDefinition): SignalInput | null {
  switch (def.model) {
    case 'threshold':
      return { slots: ['Messwert'], accepts: 'any', max: 1 };
    case 'pi':
      return { slots: ['Messwert'], accepts: 'value', max: 1 };
    case 'logic':
      return { slots: ['Eingänge'], accepts: 'logic', max: 8 };
    case 'latch':
      return { slots: ['Setzen', 'Zurücksetzen'], accepts: 'logic', max: 4 };
    case 'counter':
      return { slots: ['Zählen', 'Zurücksetzen'], accepts: 'logic', max: 4 };
    case 'timer':
      return { slots: ['Eingang'], accepts: 'logic', max: 1 };
    case 'source':
    case 'switch':
    case 'valve':
    case 'drive':
    case 'clutch':
    case 'brake':
      return { slots: ['Steuerung'], accepts: 'logic', max: 1 };
    default:
      return null;
  }
}

export function isActuator(def: ComponentDefinition): boolean {
  return def.category !== 'signal' && signalInput(def) !== null;
}

/** Prüft eine geplante Verbindung; null = erlaubt, sonst der Grund. */
export function linkProblem(from: ComponentInstance, fromDef: ComponentDefinition, out: number, to: ComponentInstance, toDef: ComponentDefinition, slot: number): string | null {
  const o = signalOutputs(fromDef)[out];
  const inp = signalInput(toDef);
  if (!o) return `${fromDef.name} gibt kein Signal ab.`;
  if (!inp || !inp.slots[slot]) return `${toDef.name} lässt sich nicht mit einem Signal steuern.`;
  if (from.id === to.id && toDef.category !== 'signal') return 'Ein Bauteil kann sich nicht selbst steuern.';
  if (inp.accepts === 'logic' && o.kind === 'value') return `${o.label} ist ein Messwert. Setze einen Schwellwertschalter oder Regler dazwischen.`;
  if (inp.accepts === 'value' && o.kind === 'logic') return `${toDef.name} braucht einen Messwert, kein Schaltsignal.`;
  if (inp.max > 1 && !to.inputs.some((l) => same(l, from.id, out, slot)) && to.inputs.filter((l) => l.slot === slot).length >= inp.max) return 'Dieser Eingang ist voll belegt.';
  return null;
}

const same = (l: SignalLink, from: number, out: number, slot: number): boolean => l.from === from && l.out === out && l.slot === slot;

/** Verbindung eintragen; Eingänge mit nur einem Platz ersetzen die alte Verbindung. */
export function addLink(to: ComponentInstance, toDef: ComponentDefinition, from: number, out: number, slot: number): void {
  if (to.inputs.some((l) => same(l, from, out, slot))) return;
  if (signalInput(toDef)!.max === 1) to.inputs = to.inputs.filter((l) => l.slot !== slot);
  to.inputs.push({ from, out, slot });
}

/** Aktor ohne Verbindung wird wieder von Hand bedient; er behält seinen Schaltzustand. */
export function releaseActuator(c: ComponentInstance): void {
  if (c.inputs.length === 0) c.control = 1;
}

/** Schritt 1b: Logik einen Takt weiterschalten, dann die Aktoren stellen. */
export function stepSignals(sim: Simulation): void {
  const comps = sim.components;
  const byId = new Map(comps.map((c) => [c.id, c] as const));
  const next: [ComponentInstance, number | null][] = [];
  for (const c of comps) {
    const def = sim.catalog.def(c.key);
    if (def.category !== 'signal' || isSensor(def.model)) continue;
    next.push([c, c.broken ? null : logic(def.model, c, (slot) => read(byId, c, slot))]);
  }
  for (const [c, v] of next) c.signals = [v];
  for (const c of comps) {
    if (c.inputs.length === 0 || !isActuator(sim.catalog.def(c.key))) continue;
    const v = clamp01(read(byId, c, 0)[0] ?? 0);
    const prop = isProportional(sim.catalog.def(c.key).model);
    c.closed = prop ? v > MIN_CONTROL : v >= SIGNAL_ON;
    c.control = prop ? (c.closed ? v : 0) : 1;
  }
}

/** Letzter Schritt: alle Messgrößen aus dem Zustand am Ende des Ticks lesen und glätten. */
export function sampleSignals(sim: Simulation): void {
  const share = MODEL.dtS / (SIGNAL_SMOOTHING + MODEL.dtS);
  for (const c of sim.components) {
    const def = sim.catalog.def(c.key);
    if (def.category === 'signal' && !isSensor(def.model)) continue;
    const outs = signalOutputs(def);
    if (outs.length === 0) continue;
    const old = c.signals;
    c.signals = outs.map((_, k) => {
      const v = c.broken && shaftSides(def.model) === 0 ? null : measure(sim, c, def.model, k);
      if (v === null || !Number.isFinite(v)) return null;
      const o = old[k];
      return o === null || o === undefined ? v : o + (v - o) * share;
    });
  }
}

function isSensor(model: ElectricModel): boolean {
  return model === 'tempsensor' || model === 'pressuresensor' || model === 'levelsensor';
}

function read(byId: ReadonlyMap<number, ComponentInstance>, c: ComponentInstance, slot: number): (number | null)[] {
  return c.inputs.filter((l) => l.slot === slot).map((l) => byId.get(l.from)?.signals[l.out] ?? null);
}

const on = (v: number | null): boolean => v !== null && v >= SIGNAL_ON;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Neuer Ausgangswert eines Logikbauteils; mem ist sein Gedächtnis. */
function logic(model: ElectricModel, c: ComponentInstance, input: (slot: number) => (number | null)[]): number | null {
  const p = c.params;
  const mem = c.mem;
  switch (model) {
    case 'handswitch':
      return c.closed ? 1 : 0;
    case 'threshold': {
      const v = input(0)[0] ?? null;
      if (v === null) mem[0] = 0;
      else if (p.on! >= p.off!) {
        if (v >= p.on!) mem[0] = 1;
        else if (v < p.off! || p.on === p.off) mem[0] = 0;
      } else if (v <= p.on!) mem[0] = 1;
      else if (v >= p.off!) mem[0] = 0;
      return mem[0];
    }
    case 'logic': {
      const v = input(0).map(on);
      const n = v.filter(Boolean).length;
      if (p.mode === 0) return v.length > 0 && n === v.length ? 1 : 0;
      if (p.mode === 1) return n > 0 ? 1 : 0;
      if (p.mode === 2) return n === 1 ? 1 : 0;
      return n === 0 ? 1 : 0;
    }
    case 'latch':
      if (input(1).some(on)) mem[0] = 0;
      else if (input(0).some(on)) mem[0] = 1;
      return mem[0];
    case 'timer': {
      const ticks = Math.max(1, Math.round(p.seconds! / MODEL.dtS));
      const linked = c.inputs.length > 0;
      const e = on(input(0)[0] ?? null);
      if (p.mode === 2) {
        // Taktgeber: läuft ohne Eingang immer, sonst nur, solange der Eingang an ist.
        if (linked && !e) return (mem[0] = 0);
        const k = mem[0];
        mem[0] = (k + 1) % (2 * ticks);
        return k < ticks ? 1 : 0;
      }
      if (e === (p.mode === 0)) mem[0] = Math.min(ticks, mem[0] + 1);
      else mem[0] = 0;
      return mem[0] >= ticks === (p.mode === 0) ? 1 : 0;
    }
    case 'counter': {
      const e = input(0).some(on) ? 1 : 0;
      if (input(1).some(on)) mem[0] = 0;
      else if (e === 1 && mem[1] === 0) mem[0]++;
      mem[1] = e;
      return mem[0];
    }
    case 'pi': {
      const v = input(0)[0] ?? null;
      if (v === null) return 0;
      const e = p.direction === 0 ? p.setpoint! - v : v - p.setpoint!;
      const kp = 1 / p.band!;
      const step = (kp * e * MODEL.dtS) / p.integral!;
      const raw = kp * e + mem[0] + step;
      // Anti-Windup: kein Aufsummieren weiter in die Sättigung hinein
      if ((raw <= 1 || step < 0) && (raw >= 0 || step > 0)) mem[0] = clamp01(mem[0] + step);
      return clamp01(kp * e + mem[0]);
    }
    default:
      return null;
  }
}

function measure(sim: Simulation, c: ComponentInstance, model: ElectricModel, out: number): number | null {
  const g = sim.grid;
  const i = g.index(c.x, c.y);
  const el = sim.electric.results.get(c.id);
  const fl = sim.fluid.results.get(c.id);
  const valid = el && el.status !== 'invalid' ? el : null;
  switch (model) {
    case 'tempsensor':
      return g.temperature[i]! - 273.15;
    case 'pressuresensor':
      return sim.registry.phase[g.material[i]!] === PHASE_SOLID ? null : (sim.rooms.at(i)?.p ?? 0) / 1e5;
    case 'levelsensor': {
      // Wie eine Differenzdruckmessung: alle Flüssigkeit senkrecht darüber, Dampfblasen zählen nicht mit.
      if (sim.registry.phase[g.material[i]!] === PHASE_SOLID) return null;
      let n = 0;
      for (let j = i; j >= 0; j -= g.width) {
        const ph = sim.registry.phase[g.material[j]!];
        if (ph === PHASE_SOLID) break;
        if (ph === PHASE_LIQUID) n++;
      }
      return n * MODEL.cellSizeM * 100;
    }
    case 'voltmeter':
    case 'ammeter':
      return valid?.reading ?? null;
    case 'lamp':
    case 'heater':
      return valid ? valid.p : null;
    case 'source':
    case 'solar':
      return valid ? -valid.p : null;
    case 'battery':
      return (c.charge / (c.params.capacityWh! * 3600)) * 100;
    case 'pipegauge': {
      if (!fl) return null;
      if (out === 0) return fl.q * 60000;
      if (out === 1) return (fl.pa + fl.pb) / 2e5;
      const def = sim.catalog.def(c.key);
      for (const p of ports(def, c)) {
        const [x, y] = p.outward[0]!;
        if (g.inBounds(x, y) && sim.content.mass[g.index(x, y)]! > 0) return sim.content.temperature[g.index(x, y)]! - 273.15;
      }
      return null;
    }
    case 'tank':
      if (out === 1) return (sim.fluid.tankFill(c) / c.params.volume!) * 100;
      return fl && fl.pTank !== null ? fl.pTank / 1e5 : null;
    default:
      return out === 0 ? (c.omega[0] * 30) / Math.PI : (valid?.torque ?? null);
  }
}
