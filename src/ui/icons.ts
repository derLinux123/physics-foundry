/** Eigene, schlichte Strich-Icons (24×24). */
const P: Record<string, string> = {
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="5" width="4" height="14" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" fill="currentColor" stroke="none"/>',
  step: '<path d="M6 5v14l9-7z" fill="currentColor" stroke="none"/><rect x="16" y="5" width="2.5" height="14" fill="currentColor" stroke="none"/>',
  undo: '<path d="M9 7H4v-5"/><path d="M4 7a9 9 0 1 1-1 7"/>',
  redo: '<path d="M15 7h5V2"/><path d="M20 7a9 9 0 1 0 1 7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  balance: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  hand: '<path d="M7 12V6.5a1.5 1.5 0 0 1 3 0V11M10 11V4.5a1.5 1.5 0 0 1 3 0V11M13 11V5.5a1.5 1.5 0 0 1 3 0V12M16 12V8.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.5-1.6L7 14"/>',
  brush: '<path d="M14 4l6 6-8 8H6v-6z"/><path d="M11 7l6 6"/>',
  eraser: '<path d="M8 20h12"/><path d="M4 15l9-9 6 6-7 7H8z"/><path d="M9 10l6 6"/>',
  line: '<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.5"/><circle cx="19" cy="5" r="1.5"/>',
  rect: '<rect x="4" y="6" width="16" height="12"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  fill: '<path d="M5 11l7-7 7 7-7 7z"/><path d="M5 11h14"/><path d="M20 15c1 1.5 1.5 2.5 1.5 3.2a1.5 1.5 0 0 1-3 0c0-.7.5-1.7 1.5-3.2z" fill="currentColor"/>',
  pipette: '<path d="M14 4l6 6"/><path d="M17 7l-9.5 9.5L5 19l-1-1 2.5-2.5L16 6"/><path d="M13 3l8 8"/>',
  flame: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5"/>',
  thermo: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>',
  pipe: '<path d="M3 7h9v14M3 12h4v9"/><path d="M2 5v9M5 21h9"/><path d="M18 8c2 2.6 3 4 3 5.4a3 3 0 0 1-6 0C15 12 16 10.6 18 8z"/>',
  gear: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.5 2.5M16.2 16.2l2.5 2.5M18.7 5.3l-2.5 2.5M7.8 16.2l-2.5 2.5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  signal: '<circle cx="4.5" cy="17" r="2.5"/><path d="M7 17c6 0 4-10 11-10"/><path d="M14.5 3.5L18.5 7l-4 3.5"/>',
  chart: '<path d="M3 3v18h18"/><path d="M6 16l4-6 4 3 6-8"/>',
  wire: '<path d="M3 18h7V6h11"/><circle cx="3" cy="18" r="1.6" fill="currentColor"/><circle cx="21" cy="6" r="1.6" fill="currentColor"/>',
  cut: '<path d="M3 12h6M15 12h6"/><path d="M10 7l4 10M14 7l-4 10"/>',
  zoomin: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6"/>',
  chip: '<rect x="3" y="9" width="18" height="6"/><path d="M1 12h2M21 12h2M9 9v6M15 9v6"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  palette: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
  fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  filled: '<rect x="4" y="6" width="16" height="12" fill="currentColor"/>',
};

export function icon(name: keyof typeof P | string): string {
  const body = P[name] ?? '';
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
