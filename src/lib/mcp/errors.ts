export type OAuthErrorCode =
  | 'invalid_grant'
  | 'invalid_client'
  | 'invalid_request'
  | 'invalid_client_metadata'
  | 'unsupported_grant_type';

/** A refusal in OAuth's own terms. `message` never contains a token, code or contact detail. */
export class OAuthError extends Error {
  constructor(
    readonly code: OAuthErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'OAuthError';
  }
}

/** The website that describes an app gave no full reply in time. Trying again may work. */
export class AppTimeoutError extends Error {
  constructor() {
    super("The app's website did not answer in time. Wait a moment, then try again.");
    this.name = 'AppTimeoutError';
  }
}
