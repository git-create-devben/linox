import { Resend } from 'resend';
import { readEmailConfig, type EmailConfig } from './email-config';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend drops a repeat send with the same key (24h), so retries never double-email. */
  idempotencyKey: string;
}

export type SendEmailResult = { sent: true; id: string } | { sent: false; reason: string };

const globalEmail = globalThis as typeof globalThis & {
  __linoxResend?: { apiKey: string; client: Resend };
};

function getClient(config: EmailConfig): Resend {
  const cached = globalEmail.__linoxResend;
  if (cached?.apiKey === config.apiKey) return cached.client;
  const client = new Resend(config.apiKey);
  globalEmail.__linoxResend = { apiKey: config.apiKey, client };
  return client;
}

/**
 * Send one transactional email. Never throws: a failed email must not undo
 * the order update that triggered it, so failures are logged and reported.
 */
export async function sendEmail(message: EmailMessage): Promise<SendEmailResult> {
  const config = readEmailConfig();
  if (!config) return { sent: false, reason: 'email_not_configured' };

  try {
    const { data, error } = await getClient(config).emails.send(
      {
        from: config.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(config.replyTo ? { replyTo: config.replyTo } : {}),
      },
      { idempotencyKey: message.idempotencyKey }
    );
    if (error || !data) {
      console.error('[LINOX Email] Resend rejected email:', error?.name, error?.message);
      return { sent: false, reason: error?.name ?? 'send_failed' };
    }
    return { sent: true, id: data.id };
  } catch (err) {
    console.error('[LINOX Email] Send failed:', err);
    return { sent: false, reason: 'send_failed' };
  }
}
