import type { ContactRule } from '../../engine/materials/types';

/**
 * Lokale Kontaktreaktionen (M1, qualitativ). Diese Regeln erhalten die Zellanzahl,
 * bilanzieren aber noch keine Energie: der Wärmebezug folgt mit dem Wärmefeld in M2.
 */
export const CONTACT_RULES: readonly ContactRule[] = [
  {
    key: 'lava-water-quench',
    description: 'Lava erstarrt bei Wasserkontakt zu Stein, das Wasser wird zu Dampf.',
    a: { material: 'lava' },
    b: { material: 'water' },
    chance: 0.2,
    priority: 30,
    effectA: { becomes: 'stone' },
    effectB: { becomes: 'steam' },
  },
  {
    key: 'water-extinguish',
    description: 'Wasser löscht einen brennenden Nachbarn und verdampft dabei.',
    a: { burning: true },
    b: { material: 'water' },
    chance: 0.6,
    priority: 20,
    effectA: { burning: false },
    effectB: { becomes: 'steam' },
  },
  {
    key: 'fire-spread',
    description: 'Brennende Zellen entzünden brennbare Nachbarn (skaliert mit deren Entzündbarkeit).',
    a: { burning: true },
    b: { tag: 'combustible', burning: false },
    chance: 1,
    priority: 10,
    effectB: { burning: true },
  },
  {
    key: 'lava-ignite',
    description: 'Lava entzündet brennbare Nachbarn (skaliert mit deren Entzündbarkeit).',
    a: { material: 'lava' },
    b: { tag: 'combustible', burning: false },
    chance: 1,
    priority: 10,
    effectB: { burning: true },
  },
];
