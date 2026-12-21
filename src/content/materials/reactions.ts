import type { ContactRule } from '../../engine/materials/types';

/**
 * Lokale Kontaktreaktionen zwischen orthogonalen Nachbarn (datengetrieben).
 *
 * Seit M2 entstehen Abschrecken von Lava, Löschen und Entzünden aus dem
 * Wärmefeld (Wärmeleitung, Phasenwechsel, Zündtemperatur) und brauchen keine
 * eigenen Regeln mehr. Die Regel-Engine bleibt für spätere stoffliche
 * Reaktionen erhalten; Umwandlungen erhalten Masse und Enthalpie der Zelle.
 */
export const CONTACT_RULES: readonly ContactRule[] = [];
