import { MODEL } from '../engine/core/units';

export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
const MAX_STEPS_PER_FRAME = 8;
const MAX_FRAME_DT = 0.25;

export interface LoopTarget {
  step(): void;
  idle(): void;
  render(): void;
}

/**
 * Fester Simulationszeitschritt mit getrennter Darstellung.
 * Höhere Geschwindigkeit = mehr Ticks pro Echtzeitsekunde, nie größere Zeitschritte.
 * Kann das Gerät nicht mithalten, wird Rückstand verworfen statt nachsimuliert.
 */
export class FixedStepLoop {
  playing = true;
  speed: number = 1;
  fps = 0;
  tps = 0;
  /** true, wenn im letzten Messintervall Ticks verworfen wurden. */
  overloaded = false;
  private acc = 0;
  private last = -1;
  private frames = 0;
  private ticks = 0;
  private dropped = 0;
  private statStart = -1;
  private raf = 0;

  constructor(private readonly target: LoopTarget) {}

  start(): void {
    const frame = (now: number): void => {
      this.frame(now);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', () => {
      // Inaktive Tabs werden nicht nachsimuliert.
      this.last = -1;
      this.acc = 0;
    });
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  private frame(now: number): void {
    if (this.last < 0) {
      this.last = now;
      this.statStart = now;
    }
    const dt = Math.min(MAX_FRAME_DT, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.playing) {
      this.acc += dt * this.speed;
      let n = 0;
      while (this.acc >= MODEL.dtS && n < MAX_STEPS_PER_FRAME) {
        this.target.step();
        this.acc -= MODEL.dtS;
        n++;
      }
      if (this.acc >= MODEL.dtS) {
        this.dropped++;
        this.acc = 0;
      }
      this.ticks += n;
    } else {
      this.acc = 0;
      this.target.idle();
    }
    this.target.render();
    this.frames++;
    const span = now - this.statStart;
    if (span >= 1000) {
      this.fps = (this.frames * 1000) / span;
      this.tps = (this.ticks * 1000) / span;
      this.overloaded = this.dropped > 0;
      this.frames = 0;
      this.ticks = 0;
      this.dropped = 0;
      this.statStart = now;
    }
  }
}
