/**
 * Whether queued studio jobs may run inside the web server process.
 *
 * Serverless hosting (Firebase App Hosting) stops work once a response is sent,
 * so the in-process worker is off in production unless `STUDIO_WORKER_ENABLED=true`.
 * Jobs still queue in Firestore and can be drained with `pnpm studio:worker`.
 */
export function isInProcessStudioWorkerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.STUDIO_WORKER_ENABLED?.trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return env.NODE_ENV !== 'production';
}
