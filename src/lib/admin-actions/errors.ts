/** A refusal the admin can act on. `code` is stable; `message` is plain words. */
export class AdminActionError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'AdminActionError';
  }
}
