export type ToolId = 'hand' | 'wire' | 'brush' | 'eraser' | 'line' | 'rect' | 'circle' | 'fill' | 'place' | 'pipette' | 'heat' | 'cool';

export interface ToolInfo {
  id: ToolId;
  label: string;
  icon: string;
  /** Verwendet die Pinselgröße. */
  sized: boolean;
  /** Bietet gefüllte Variante. */
  fillable: boolean;
  hint: string;
}

export const TOOLS: readonly ToolInfo[] = [
  { id: 'brush', label: 'Pinsel', icon: 'brush', sized: true, fillable: false, hint: 'Material frei zeichnen' },
  { id: 'eraser', label: 'Radierer', icon: 'eraser', sized: true, fillable: false, hint: 'Material durch Luft ersetzen oder, umgeschaltet, Technik dahinter entfernen' },
  { id: 'line', label: 'Linie', icon: 'line', sized: true, fillable: false, hint: 'Ziehen für eine gerade Linie' },
  { id: 'rect', label: 'Rechteck', icon: 'rect', sized: true, fillable: true, hint: 'Ziehen für ein Rechteck' },
  { id: 'circle', label: 'Kreis', icon: 'circle', sized: true, fillable: true, hint: 'Vom Mittelpunkt aus ziehen' },
  { id: 'fill', label: 'Füllen', icon: 'fill', sized: false, fillable: false, hint: 'Zusammenhängende Fläche gleichen Materials füllen' },
  { id: 'wire', label: 'Verbinden', icon: 'wire', sized: false, fillable: false, hint: 'Von Anschluss zu Anschluss ziehen: Leitung an runden, Welle an eckigen, Rohr an rautenförmigen Anschlüssen (Enden grün = verbunden)' },
  { id: 'place', label: 'Bauteil', icon: 'chip', sized: false, fillable: false, hint: 'Tippen setzt das Bauteil · Bauteil ziehen verschiebt es · Antippen öffnet es' },
  { id: 'heat', label: 'Heizen', icon: 'flame', sized: true, fillable: false, hint: 'Gedrückt halten: erwärmt um 300 K/s (externe Energie)' },
  { id: 'cool', label: 'Kühlen', icon: 'snow', sized: true, fillable: false, hint: 'Gedrückt halten: kühlt um 300 K/s (externe Energie)' },
  { id: 'pipette', label: 'Pipette', icon: 'pipette', sized: false, fillable: false, hint: 'Zelle prüfen und Material übernehmen' },
  { id: 'hand', label: 'Hand', icon: 'hand', sized: false, fillable: false, hint: 'Ziehen verschiebt die Ansicht · Bauteil, Leitung, Welle oder Rohr antippen öffnet die Werte' },
];

export function toolInfo(id: ToolId): ToolInfo {
  return TOOLS.find((t) => t.id === id) ?? TOOLS[0]!;
}

export function isToolId(v: unknown): v is ToolId {
  return typeof v === 'string' && TOOLS.some((t) => t.id === v);
}
