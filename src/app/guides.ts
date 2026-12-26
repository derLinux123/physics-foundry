/**
 * Kurze Bauanleitungen für das Weltmenü: Text und Schaltbild, keine fertigen Anlagen.
 */
const T = 'font-size="11" fill="#c9d3de" text-anchor="middle"';
const BOX = 'fill="#1d2632" stroke="#8fa3b8" stroke-width="1.5" rx="5"';

const COOLING_SVG = `<svg viewBox="0 0 340 214" role="img" aria-label="Schaltbild Kühlkreis">
  <g fill="none" stroke="#35c2a8" stroke-width="4" stroke-linejoin="round"><path d="M60 96V40H106M174 40H226M294 40H316V186H214M146 186H60V150"/></g>
  <g fill="none" stroke="#b9c4d0" stroke-width="4"><path d="M140 28V14H190"/></g>
  <rect x="16" y="92" width="88" height="66" fill="#10161e" stroke="#c4ccd6" stroke-width="5"/>
  <rect x="19" y="118" width="82" height="37" fill="#2bb39a"/>
  <rect x="106" y="28" width="68" height="24" ${BOX}/><rect x="190" y="2" width="58" height="22" ${BOX}/><rect x="226" y="28" width="68" height="24" ${BOX}/><rect x="146" y="174" width="68" height="24" ${BOX}/>
  <text x="140" y="44" ${T}>Verdichter</text><text x="219" y="17" ${T}>Antrieb</text><text x="260" y="44" ${T}>Kühler</text><text x="180" y="190" ${T}>Exp.-Ventil</text>
  <text x="60" y="110" ${T}>Dampf</text><text x="60" y="141" ${T} style="fill:#06251f">Kältemittel</text>
  <g fill="#ffd479"><path d="M80 35L90 40L80 45ZM196 35L206 40L196 45ZM311 110H321L316 120ZM110 181L100 186L110 191Z"/></g>
  <text x="260" y="66" ${T}>Strom 12 V</text><text x="60" y="206" ${T}>Kalte Kammer</text>
</svg>`;

export const GUIDES: readonly { title: string; html: string }[] = [
  {
    title: 'Mit Kältemittel kühlen',
    html: `${COOLING_SVG}
      <p>Verdunsten braucht Wärme. Kältemittel siedet schon bei −26 °C und holt sich diese Wärme aus seiner Umgebung. Zum Ausprobieren: etwas Kältemittel in eine offene Schale malen und die Schale beobachten. Sie wird kalt, bis alles verdampft ist.</p>
      <p>Damit das dauerhaft klappt, fängt ein Kreis den Dampf wieder ein:</p>
      <ol>
        <li><strong>Kalte Kammer:</strong> rundum dicht aus Stahl, innen etwa 13 × 15 Zellen, zu drei Vierteln mit Kältemittel gefüllt.</li>
        <li><strong>Verdichter:</strong> Rohr oben aus der Kammer, wo der Dampf steht, zum linken Anschluss. Eine Welle verbindet ihn mit dem <strong>Antrieb</strong>. Antrieb einschalten.</li>
        <li><strong>Kühler:</strong> rechts vom Verdichter anschließen, dazu ein Netzteil. Hier wird der heiße Dampf wieder flüssig und gibt die Wärme ab.</li>
        <li><strong>Expansionsventil:</strong> vom Kühler zurück zum Boden der Kammer. Der Pfeil zeigt zur Kammer.</li>
      </ol>
      <p>Alle Startwerte passen schon. Was du kühlen willst, zum Beispiel ein Wasserbecken, muss die Kammerwand berühren. Nach etwa einer Minute wird es kalt.</p>`,
  },
  {
    title: 'Strom aus Sonne, Wind und Wasser',
    html: `<ul>
        <li><strong>Sonne:</strong> Solarzelle mit freiem Himmel darüber, Pluspol an den Pluspol der Batterie, Minus an Minus.</li>
        <li><strong>Wind:</strong> Windrad mit freiem Feld davor, Welle zum Generator, dann eine Diode zur Batterie. Ohne Diode treibt die Batterie bei Flaute den Generator an.</li>
        <li><strong>Wasser:</strong> Wasser rechts neben der Achse durch das Wasserrad fallen lassen, Welle zum Kleingenerator, daran eine Leuchtdiode. Das Wasser hebt eine Pumpe wieder nach oben, kostet dabei aber mehr, als das Rad liefert.</li>
      </ul>
      <p>Sonne und Wind stellst du oben unter „Umwelt“ ein.</p>`,
  },
];
