/**
 * The draft after a save: the edits made while it was sending, applied again to what the server
 * saved. Keeping the old draft instead would miss what the server changed, such as linked prices,
 * and the next save would put the old values back.
 */
export function replayEdits<T>(saved: T, edits: ReadonlyArray<(prev: T) => T>): T {
  return edits.reduce((draft, edit) => edit(draft), saved);
}
