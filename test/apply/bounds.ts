// Bounds of the Resource Manager jobs in stack.real.test.ts, so a stuck job cannot hold a run without end.
export const MINUTE = 60_000;
/** A job is cancelled this long after it starts. */
export const JOB_CANCEL_AFTER_MS = 30 * MINUTE;
/** A cancelled job that has not ended this long after the cancel is left, and the run fails. */
export const JOB_LEFT_AFTER_CANCEL_MS = 30 * MINUTE;
/** Longest one job can hold a run. */
export const JOB_BOUND_MS = JOB_CANCEL_AFTER_MS + JOB_LEFT_AFTER_CANCEL_MS + MINUTE;
/** The run: a pre-clean destroy, two applies and a destroy, and the launch check. */
export const RUN_BOUND_MS = 4 * JOB_BOUND_MS + 10 * MINUTE;
