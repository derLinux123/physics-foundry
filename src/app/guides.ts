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

const CONDENSER_SVG = `<svg viewBox="0 0 340 262" role="img" aria-label="Schaltbild Dampf verflüssigen">
  <g fill="none" stroke="#35c2a8" stroke-width="4" stroke-linejoin="round"><path d="M44 66V24H76M144 24H176M264 24H322V92H290M222 92H124"/></g>
  <g fill="none" stroke="#5a9cf0" stroke-width="4" stroke-linejoin="round"><path d="M70 196V234H140M208 234H262"/></g>
  <g fill="none" stroke="#c7d2de" stroke-width="4"><path d="M262 150H124"/></g>
  <rect x="16" y="56" width="110" height="142" fill="#10161e" stroke="#c4ccd6" stroke-width="5"/>
  <rect x="19" y="76" width="104" height="42" fill="#2bb39a"/><path d="M16 121H126" stroke="#c4ccd6" stroke-width="5"/>
  <rect x="19" y="178" width="104" height="17" fill="#2f6fd6"/>
  <rect x="76" y="12" width="68" height="24" ${BOX}/><rect x="176" y="12" width="88" height="24" ${BOX}/><rect x="222" y="80" width="68" height="24" ${BOX}/><rect x="140" y="222" width="68" height="24" ${BOX}/><rect x="262" y="136" width="66" height="110" ${BOX}/>
  <text x="110" y="28" ${T}>Verdichter</text><text x="220" y="28" ${T}>3 Kühler</text><text x="256" y="96" ${T}>Exp.-Ventil</text><text x="174" y="238" ${T}>Pumpe</text><text x="295" y="188" ${T}>Kessel,</text><text x="295" y="202" ${T}>Turbine</text>
  <text x="71" y="101" ${T} style="fill:#06251f">Kältemittel</text><text x="71" y="152" ${T}>Dampf</text><text x="71" y="191" ${T}>Wasser</text>
  <g fill="#ffd479"><path d="M56 19L66 24L56 29ZM156 19L166 24L156 29ZM317 54H327L322 64ZM150 87L140 92L150 97ZM200 145L190 150L200 155ZM232 229L242 234L232 239Z"/></g>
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
    title: 'Dampf wieder zu Wasser machen',
    html: `${CONDENSER_SVG}
      <p>Dampf steigt auf, wird an einer kalten Decke flüssig und tropft als Wasser herunter. Deshalb gehört die Kältekammer <strong>oben auf</strong> die Dampfkammer. Seitlich daneben kühlt sie viel schwächer.</p>
      <ol>
        <li><strong>Kältekammer:</strong> über die ganze Breite der Dampfkammer, dazwischen eine durchgehende Stahlwand, 1 Zelle dick. Zu drei Vierteln mit Kältemittel füllen.</li>
        <li><strong>Verdichter:</strong> Saugrohr ganz oben in der Kältekammer. Fördervolumen auf 2 cm³/U stellen, am Antrieb das Drehmoment auf 20 N·m.</li>
        <li><strong>Drei Kühler</strong> hintereinander, alle mit Strom.</li>
        <li><strong>Expansionsventil</strong> mit 600 kPa, von dort zurück in die Kältekammer.</li>
        <li><strong>Wasser:</strong> Eine eigene Pumpe bringt es vom Boden der Dampfkammer in den Kessel. Wasser und Kältemittel dürfen nirgends verbunden sein.</li>
      </ol>
      <p>Das führt etwa 1,5 kW ab, der Antrieb braucht dafür rund 600 W. Sparsamer, aber etwas schwächer: den Dampf mit einer Pumpe direkt durch mehrere Kühler schicken.</p>
      <p>Steigt der Druck in der Kältekammer über etwa 3 bar, ist der Verdichter zu schwach oder es kommt zu viel Wärme an.</p>`,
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
