export interface EmailConfig {
  apiKey: string;
  /** Verified sender, e.g. `LINOX <orders@linox.ng>`. */
  from: string;
  /** Optional address customers' replies go to. */
  replyTo?: string;
}

/** Read Resend settings from the environment; `null` means email is switched off. */
export function readEmailConfig(
  env: Record<string, string | undefined> = process.env
): EmailConfig | null {
  const apiKey = (env.RESEND_API_KEY ?? '').trim();
  const from = (env.EMAIL_FROM ?? '').trim();
  if (!apiKey || !from) return null;
  const replyTo = (env.EMAIL_REPLY_TO ?? '').trim();
  return { apiKey, from, ...(replyTo ? { replyTo } : {}) };
}
