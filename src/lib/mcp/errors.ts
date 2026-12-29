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

/**
 * The website that describes an app could not be reached, which says nothing about the app itself.
 * Trying again may work.
 */
export class AppUnreachableError extends Error {
  constructor(message = "The app's website could not be reached. Wait a moment, then try again.") {
    super(message);
    this.name = 'AppUnreachableError';
  }
}

/** The website could not be reached because it was too slow to connect or to reply in full. */
export class AppTimeoutError extends AppUnreachableError {
  constructor() {
    super("The app's website did not answer in time. Wait a moment, then try again.");
    this.name = 'AppTimeoutError';
  }
}
