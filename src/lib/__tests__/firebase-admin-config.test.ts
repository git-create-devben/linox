import { afterEach, describe, expect, it, vi } from 'vitest';
import { isFirebaseAdminConfigured, isRunningOnGoogleCloud } from '@/lib/firebase-admin';

const CLEARED = {
  FIREBASE_CLIENT_EMAIL: '',
  FIREBASE_PRIVATE_KEY: '',
  GOOGLE_APPLICATION_CREDENTIALS: '',
  K_SERVICE: '',
  FIREBASE_PROJECT_ID: '',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'linox-test',
};

function stubEnv(values: Record<string, string>) {
  for (const [key, value] of Object.entries({ ...CLEARED, ...values })) vi.stubEnv(key, value);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isFirebaseAdminConfigured', () => {
  it('is false locally with no key and no key file', () => {
    stubEnv({});
    expect(isRunningOnGoogleCloud()).toBe(false);
    expect(isFirebaseAdminConfigured()).toBe(false);
  });

  it('uses the built-in service account on App Hosting (Cloud Run sets K_SERVICE)', () => {
    stubEnv({ K_SERVICE: 'linox-backend' });
    expect(isRunningOnGoogleCloud()).toBe(true);
    expect(isFirebaseAdminConfigured()).toBe(true);
  });

  it('still needs a project id on App Hosting', () => {
    stubEnv({ K_SERVICE: 'linox-backend', NEXT_PUBLIC_FIREBASE_PROJECT_ID: '' });
    expect(isFirebaseAdminConfigured()).toBe(false);
  });

  it('accepts an explicit service-account key pair', () => {
    stubEnv({ FIREBASE_CLIENT_EMAIL: 'svc@linox-test.iam.gserviceaccount.com', FIREBASE_PRIVATE_KEY: 'dummy' });
    expect(isFirebaseAdminConfigured()).toBe(true);
  });
});
