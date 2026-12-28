// Holds the cars back until the picture runs smoothly and nothing covers it.

/** Frames in a row that have to be on time, and what on time means. */
const FRAMES = 30;
const ON_TIME = 25;
/** After this time the race starts anyway: a slow computer must not wait for ever. */
const LONGEST = 20000;
/** The loading screen needs a moment to fade. */
const FADE = 700;

export class StartGate {
  open = false;
  /** Whether the picture had become smooth, or the time was simply up. */
  smooth = false;
  waited = 0;
  private streak = 0;
  private asked = false;
  private uncovered = false;
  private readonly uncover: () => Promise<void>;

  /** `uncover` takes the loading screen away and resolves once it is gone. */
  constructor(uncover: () => Promise<void>) {
    this.uncover = uncover;
  }

  /** Once per frame with the time since the last one. True when the cars may go. */
  frame(ms: number): boolean {
    if (this.open) return true;
    this.waited += ms;
    this.streak = ms < ON_TIME ? this.streak + 1 : 0;
    if (!this.asked && (this.streak >= FRAMES || this.waited >= LONGEST - FADE)) {
      this.asked = true;
      void this.uncover().then(() => { this.uncovered = true; });
    }
    this.smooth = this.streak >= FRAMES;
    this.open = this.uncovered && (this.smooth || this.waited >= LONGEST);
    return this.open;
  }

  /** The tab was in the background: those times say nothing. */
  again(): void {
    this.waited = 0;
    this.streak = 0;
  }
}
