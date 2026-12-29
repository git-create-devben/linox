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
