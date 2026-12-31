import type { Ev } from "./engine";
import { HOME, YARD } from "./engine";

/**
 * Animation lengths in ms. The server uses them so turn timers start after the board settles.
 * Ordinary moves are quick; captures, sixes and reaching home get time to be enjoyed.
 */
export const ROLL_MS = 1250;
export const SIX_MS = 450;
export const STEP_MS = 185;
export const LEAVE_YARD_MS = 560;
export const CAPTURE_MS = 1900;
export const HOME_MS = 1100;
export const SKIP_MS = 700;
export const FINISH_MS = 1800;

export function eventMs(e: Ev): number {
  switch (e[0]) {
    case "r":
      return ROLL_MS + (e[2] === 6 ? SIX_MS : 0);
    case "m":
      return (
        (e[3] === YARD ? LEAVE_YARD_MS : (e[4] - e[3]) * STEP_MS) +
        (e[4] === HOME ? HOME_MS : 0) +
        (e[5].length ? CAPTURE_MS : 0)
      );
    case "s":
      return SKIP_MS;
    case "f":
      return FINISH_MS;
  }
}

export const eventsMs = (events: Ev[]) => events.reduce((sum, e) => sum + eventMs(e), 0);
