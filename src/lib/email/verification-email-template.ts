import { escapeHtml, type RenderedEmail } from './order-email-templates';

function greetingName(displayName: string | null | undefined): string {
  return displayName?.trim().split(/\s+/)[0] || 'there';
}

/** Branded "confirm your email" message carrying a Firebase verification link. */
export function verificationEmail(
  link: string,
  displayName?: string | null
): RenderedEmail {
  const name = greetingName(displayName);
  const html = `<!doctype html><html><body style="margin:0;background:#f4f2ee;font-family:Helvetica,Arial,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;padding:32px 24px;background:#fff">
<p style="letter-spacing:4px;font-weight:700;margin:0 0 24px">LINØX</p>
<h1 style="font-size:20px;margin:0 0 16px">Confirm your email</h1>
<p>Hi ${escapeHtml(name)}, tap the button below to verify your email and finish creating your LINØX account.</p>
<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#111;color:#fff;padding:12px 20px;text-decoration:none;display:inline-block">Verify email</a></p>
<p style="font-size:13px;color:#555">Or paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(link)}</span></p>
<p style="font-size:12px;color:#777;margin-top:32px">If you didn't create a LINØX account, you can ignore this email.</p>
</div></body></html>`;
  const text = [
    `Hi ${name}, verify your email to finish creating your LINØX account:`,
    link,
    '',
    "If you didn't create a LINØX account, you can ignore this email.",
  ].join('\n');
  return { subject: 'Confirm your LINØX email', html, text };
}
