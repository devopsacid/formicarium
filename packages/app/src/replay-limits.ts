/** Largest log the worker accepts (the golden 3,000-tick log is a few kB). Shared by page and worker. */
export const MAX_REPLAY_BYTES = 8 * 1024 * 1024;
/** Longest replay it runs, in ticks (about 5.5 h of sim time). */
export const MAX_REPLAY_TICKS = 200_000;
/** Largest entity capacity a log may ask for. */
export const MAX_REPLAY_CAPACITY = 32_768;
