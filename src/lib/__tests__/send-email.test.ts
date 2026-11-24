import { afterEach, describe, expect, it, vi } from 'vitest';

const resend = vi.hoisted(() => ({
  send: vi.fn(),
}));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: resend.send };
  },
}));

import { sendEmail } from '@/lib/email/send-email';

const MESSAGE = {
  to: 'ada@example.test',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
  idempotencyKey: 'order-confirmed/ord-1',
};

afterEach(() => {
  vi.unstubAllEnvs();
  resend.send.mockReset();
});

function configure() {
  vi.stubEnv('RESEND_API_KEY', 're_test');
  vi.stubEnv('EMAIL_FROM', 'LINØX <orders@linox.test>');
}

describe('sendEmail', () => {
  it('skips quietly when Resend is not configured', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    expect(await sendEmail(MESSAGE)).toEqual({ sent: false, reason: 'email_not_configured' });
    expect(resend.send).not.toHaveBeenCalled();
  });

  it('sends from the configured sender with the idempotency key', async () => {
    configure();
    resend.send.mockResolvedValue({ data: { id: 'em_1' }, error: null });
    expect(await sendEmail(MESSAGE)).toEqual({ sent: true, id: 'em_1' });
    expect(resend.send).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'LINØX <orders@linox.test>', to: 'ada@example.test' }),
      { idempotencyKey: 'order-confirmed/ord-1' }
    );
  });

  it('reports Resend errors and thrown failures without throwing', async () => {
    configure();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    resend.send.mockResolvedValueOnce({ data: null, error: { name: 'validation_error', message: 'bad from' } });
    expect(await sendEmail(MESSAGE)).toEqual({ sent: false, reason: 'validation_error' });
    resend.send.mockRejectedValueOnce(new Error('network down'));
    expect(await sendEmail(MESSAGE)).toEqual({ sent: false, reason: 'send_failed' });
  });
});
