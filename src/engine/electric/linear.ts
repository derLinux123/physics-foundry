/**
 * Löst A·x = b (dicht, N×N, zeilenweise) per Gauß-Elimination mit Spaltenpivotsuche.
 * Gibt null zurück, wenn das System (numerisch) singulär ist oder das Ergebnis die
 * Probe nicht besteht – dann werden keine Werte erfunden.
 */
export function solveLinear(A: Float64Array, b: Float64Array, N: number): Float64Array | null {
  const M = A.slice();
  const x = b.slice();
  let scale = 0;
  for (let k = 0; k < M.length; k++) scale = Math.max(scale, Math.abs(M[k]!));
  if (N === 0) return x;
  if (scale === 0) return null;
  const eps = scale * 1e-14;
  for (let col = 0; col < N; col++) {
    let piv = col;
    let best = Math.abs(M[col * N + col]!);
    for (let r = col + 1; r < N; r++) {
      const v = Math.abs(M[r * N + col]!);
      if (v > best) {
        best = v;
        piv = r;
      }
    }
    if (best <= eps) return null;
    if (piv !== col) {
      for (let k = 0; k < N; k++) {
        const t = M[col * N + k]!;
        M[col * N + k] = M[piv * N + k]!;
        M[piv * N + k] = t;
      }
      const t = x[col]!;
      x[col] = x[piv]!;
      x[piv] = t;
    }
    const d = M[col * N + col]!;
    for (let r = col + 1; r < N; r++) {
      const f = M[r * N + col]! / d;
      if (f === 0) continue;
      for (let k = col; k < N; k++) M[r * N + k]! -= f * M[col * N + k]!;
      x[r]! -= f * x[col]!;
    }
  }
  for (let r = N - 1; r >= 0; r--) {
    let s = x[r]!;
    for (let k = r + 1; k < N; k++) s -= M[r * N + k]! * x[k]!;
    x[r] = s / M[r * N + r]!;
  }
  // Probe: Residuum relativ zur Größenordnung
  let resMax = 0;
  let ref = 0;
  for (let r = 0; r < N; r++) {
    let s = 0;
    for (let k = 0; k < N; k++) s += A[r * N + k]! * x[k]!;
    if (!Number.isFinite(s)) return null;
    resMax = Math.max(resMax, Math.abs(s - b[r]!));
    ref = Math.max(ref, Math.abs(b[r]!));
  }
  let xMax = 0;
  for (let k = 0; k < N; k++) xMax = Math.max(xMax, Math.abs(x[k]!));
  if (resMax > 1e-8 * (ref + scale * xMax) + 1e-300) return null;
  return x;
}
