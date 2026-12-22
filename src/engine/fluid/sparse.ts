/**
 * Direkter Löser für symmetrische Leitwertmatrizen dünn besetzter Netze (LDLᵀ).
 * Die Eliminationsreihenfolge (kleinster Grad zuerst) wird einmal je Topologie bestimmt;
 * Rohrnetze sind fast baumförmig, dadurch bleibt der Aufwand nahezu linear.
 */
export class SparseSolver {
  private readonly order: Int32Array;
  private readonly start: Int32Array;
  private readonly nbr: Int32Array;
  private readonly updates: Int32Array;
  private readonly val: Float64Array;
  private readonly low: Float64Array;
  private readonly inv: Float64Array;
  private readonly slotOfEdge: Int32Array;

  constructor(
    readonly n: number,
    private readonly ea: readonly number[],
    private readonly eb: readonly number[],
  ) {
    const adj: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
    for (let e = 0; e < ea.length; e++) {
      if (ea[e] === eb[e]) continue;
      adj[ea[e]!]!.add(eb[e]!);
      adj[eb[e]!]!.add(ea[e]!);
    }
    const buckets: number[][] = [];
    const put = (k: number): void => {
      const d = adj[k]!.size;
      (buckets[d] ??= []).push(k);
    };
    for (let k = n - 1; k >= 0; k--) put(k);
    const done = new Uint8Array(n);
    const pos = new Int32Array(n);
    const order: number[] = [];
    const lists: number[][] = [];
    let d = 0;
    while (order.length < n) {
      while (!buckets[d] || buckets[d]!.length === 0) d++;
      const k = buckets[d]!.pop()!;
      if (done[k] === 1 || adj[k]!.size !== d) continue; // veralteter Eintrag
      done[k] = 1;
      pos[k] = order.length;
      order.push(k);
      const nb = [...adj[k]!];
      lists.push(nb);
      for (const a of nb) {
        adj[a]!.delete(k);
        for (const b of nb) if (b !== a) adj[a]!.add(b);
      }
      for (const a of nb) {
        put(a);
        d = Math.min(d, adj[a]!.size);
      }
      adj[k]!.clear();
    }
    this.order = Int32Array.from(order);
    this.start = new Int32Array(n + 1);
    for (let k = 0; k < n; k++) this.start[k + 1] = this.start[k]! + lists[k]!.length;
    const slots: Map<number, number>[] = lists.map((l, k) => new Map(l.map((b, j) => [b, this.start[k]! + j])));
    const slot = (a: number, b: number): number => (pos[a]! < pos[b]! ? slots[pos[a]!]!.get(b)! : slots[pos[b]!]!.get(a)!);
    this.nbr = Int32Array.from(lists.flat());
    const upd: number[] = [];
    for (const l of lists) for (let p = 0; p < l.length; p++) for (let q = p + 1; q < l.length; q++) upd.push(slot(l[p]!, l[q]!));
    this.updates = Int32Array.from(upd);
    this.val = new Float64Array(this.nbr.length);
    this.low = new Float64Array(this.nbr.length);
    this.inv = new Float64Array(n);
    this.slotOfEdge = Int32Array.from(ea, (a, e) => (a === eb[e] ? -1 : slot(a, eb[e]!)));
  }

  /**
   * Zerlegt die Matrix aus Kantenleitwerten g und zusätzlichen Leitwerten gegen den Bezug (ref).
   * Teile ohne Bezug sind singulär: Dort wird ein Knoten auf 0 gesetzt.
   */
  factor(g: Float64Array, ref: Float64Array): void {
    const { n, val, low, inv, nbr, start, updates } = this;
    const diag = Float64Array.from(ref);
    val.fill(0);
    for (let e = 0; e < this.slotOfEdge.length; e++) {
      const s = this.slotOfEdge[e]!;
      if (s < 0) continue;
      diag[this.ea[e]!]! += g[e]!;
      diag[this.eb[e]!]! += g[e]!;
      val[s]! -= g[e]!;
    }
    const scale = diag.slice();
    let u = 0;
    for (let k = 0; k < n; k++) {
      const c = this.order[k]!;
      const d = diag[c]!;
      const iv = d > 1e-11 * scale[c]! ? 1 / d : 0;
      inv[c] = iv;
      const s1 = start[k + 1]!;
      for (let p = start[k]!; p < s1; p++) {
        const vp = val[p]!;
        const l = vp * iv;
        low[p] = l;
        diag[nbr[p]!]! -= vp * l;
        for (let q = p + 1; q < s1; q++) val[updates[u++]!]! -= l * val[q]!;
      }
    }
  }

  /** Löst mit der letzten Zerlegung; b wird durch die Lösung ersetzt. */
  solve(b: Float64Array): Float64Array {
    const { n, order, start, nbr, low, inv } = this;
    for (let k = 0; k < n; k++) {
      const v = b[order[k]!]!;
      if (v !== 0) for (let p = start[k]!; p < start[k + 1]!; p++) b[nbr[p]!]! -= low[p]! * v;
    }
    for (let k = n - 1; k >= 0; k--) {
      const c = order[k]!;
      let v = b[c]! * inv[c]!;
      for (let p = start[k]!; p < start[k + 1]!; p++) v -= low[p]! * b[nbr[p]!]!;
      b[c] = v;
    }
    return b;
  }
}
