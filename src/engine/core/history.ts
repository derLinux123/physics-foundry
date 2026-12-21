/**
 * Undo/Redo für Bau- und Zeichenoperationen auf Basis von Zustandsschnappschüssen.
 * Ein Undo stellt den Weltzustand vor der Operation wieder her – einschließlich
 * der seitdem abgelaufenen Simulation. Physikticks werden nicht rückwärts gerechnet.
 */
export class History<S> {
  private undoStack: S[] = [];
  private redoStack: S[] = [];

  constructor(readonly limit = 30) {}

  push(s: S): void {
    this.undoStack.push(s);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Entfernt den letzten Checkpoint ohne Redo-Eintrag (Abbruch einer Operation). */
  popForRevert(): S | undefined {
    return this.undoStack.pop();
  }

  undo(current: S): S | undefined {
    const s = this.undoStack.pop();
    if (s) this.redoStack.push(current);
    return s;
  }

  redo(current: S): S | undefined {
    const s = this.redoStack.pop();
    if (s) this.undoStack.push(current);
    return s;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
}
