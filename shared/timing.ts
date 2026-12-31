import type { Ev } from "./engine";
import { YARD } from "./engine";

/** Animation lengths in ms. The server uses them so turn timers start after the board settles. */
export const ROLL_MS = 1150;
export const STEP_MS = 170;
export const LEAVE_YARD_MS = 420;
export const CAPTURE_MS = 520;
export const SKIP_MS = 550;
export const FINISH_MS = 700;

export function eventMs(e: Ev): number {
  switch (e[0]) {
    case "r":
      return ROLL_MS;
    case "m":
      return (e[3] === YARD ? LEAVE_YARD_MS : (e[4] - e[3]) * STEP_MS) + (e[5].length ? CAPTURE_MS : 0);
    case "s":
      return SKIP_MS;
    case "f":
      return FINISH_MS;
  }
}

export const eventsMs = (events: Ev[]) => events.reduce((sum, e) => sum + eventMs(e), 0);
