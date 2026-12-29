import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import type { IncomingMessage } from 'node:http';
import https from 'node:https';
import type { RequestOptions } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { LookupFunction, TcpNetConnectOpts } from 'node:net';
import { AppTimeoutError, AppUnreachableError } from '@/lib/mcp/errors';

const TIMEOUT_MS = 10_000;
/**
 * How long Node tries each address of a host before the next one; the last has no such limit. Its
 * default of 250 ms gives up on a slow connection when the host also has an address without a route.
 */
const ADDRESS_TIMEOUT_MS = 3_000;
const MAX_BODY_BYTES = 64 * 1024;

/** What Node reports when the network, and not this file, stopped a request. */
const NETWORK_FAILURES = new Set([
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENOTFOUND',
]);

/**
 * Special-purpose ranges from the IANA registries. Everything in `192.0.0.0/24` and `2001::/23`
 * is refused, including the few anycast services there that are public.
 */
const SPECIAL_IPV4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // shared (carrier) space
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, including cloud metadata services
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24], // 6to4 relays
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
] as const) {
  SPECIAL_IPV4.addSubnet(network, prefix, 'ipv4');
}

/**
 * All public IPv6 addresses are in 2000::/3. Requiring it leaves out loopback, private, link-local,
 * multicast, IPv4-mapped and NAT64 addresses at once.
 */
const GLOBAL_IPV6 = new BlockList();
GLOBAL_IPV6.addSubnet('2000::', 3, 'ipv6');
const SPECIAL_IPV6 = new BlockList();
for (const [network, prefix] of [
  ['2001::', 23], // protocol assignments, including Teredo
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4
  ['3fff::', 20],
] as const) {
  SPECIAL_IPV6.addSubnet(network, prefix, 'ipv6');
}

function isPublicAddress(address: string): boolean {
  // A zone (`%eth0`) only has meaning on a local network.
  if (address.includes('%')) return false;
  const family = isIP(address);
  if (family === 4) return !SPECIAL_IPV4.check(address, 'ipv4');
  if (family === 6) return GLOBAL_IPV6.check(address, 'ipv6') && !SPECIAL_IPV6.check(address, 'ipv6');
  return false;
}

/** Look the host up once. Every address must be public, or none is used. */
async function resolvePublicAddresses(host: string): Promise<LookupAddress[]> {
  const family = isIP(host);
  const found = family ? [{ address: host, family }] : await lookup(host, { all: true });
  if (found.length === 0 || !found.every(({ address }) => isPublicAddress(address))) {
    throw new Error('The address is not public.');
  }
  return found;
}

function openRequest(
  url: URL,
  host: string,
  addresses: LookupAddress[],
  signal: AbortSignal
): Promise<IncomingMessage> {
  // Node connects to what this returns, so DNS cannot give a different answer after the check.
  // The host name itself is still used for the certificate.
  const checked: LookupFunction = (_host, options, done) => {
    if (options.all) done(null, addresses);
    else done(null, addresses[0].address, addresses[0].family);
  };
  // Node's types leave the connection setting out of the request options, though it is passed on.
  const options: RequestOptions & Pick<TcpNetConnectOpts, 'autoSelectFamilyAttemptTimeout'> = {
    host,
    port: 443,
    path: `${url.pathname}${url.search}`,
    headers: { accept: 'application/json' },
    // A new agent ignores proxy settings in the environment and shares no connections.
    agent: new https.Agent(),
    lookup: checked,
    autoSelectFamilyAttemptTimeout: ADDRESS_TIMEOUT_MS,
    rejectUnauthorized: true,
    signal,
  };
  return new Promise((resolve, reject) => {
    const request = https.request(options, resolve);
    request.on('error', reject);
    request.end();
  });
}

async function readJson(response: IncomingMessage): Promise<unknown> {
  if (response.statusCode !== 200) {
    response.destroy();
    throw new Error('The reply was not a 200 response.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  // Leaving this loop early closes the connection.
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('The reply is over 64 KB.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    // The parser's own message quotes the reply.
    throw new Error('The reply was not JSON.');
  }
}

/** Tell a network failure from a refusal. A refused address or certificate stays as it is. */
function describeFailure(err: unknown): unknown {
  // A host with several addresses fails with one error for each.
  const causes: unknown[] = err instanceof AggregateError ? err.errors : [err];
  const codes = causes.map((cause) =>
    cause instanceof Error && 'code' in cause ? String(cause.code) : ''
  );
  if (codes.includes('ETIMEDOUT')) return new AppTimeoutError();
  if (codes.some((code) => NETWORK_FAILURES.has(code))) return new AppUnreachableError();
  return err;
}

async function fetchOnce(target: URL, host: string): Promise<unknown> {
  const controller = new AbortController();
  const { signal } = controller;
  const timedOut = new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new AppTimeoutError()));
  });
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const run = async () => {
    const addresses = await resolvePublicAddresses(host);
    // A lookup cannot be cancelled, so it may finish after the time is up.
    signal.throwIfAborted();
    return readJson(await openRequest(target, host, addresses, signal));
  };
  try {
    return await Promise.race([run(), timedOut]);
  } catch (err) {
    throw describeFailure(err);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch JSON from an address a stranger chose, without letting it reach a private network.
 * Https on port 443 only, no redirects, 64 KB and 10 seconds at most, DNS included. A try that
 * runs out of time is repeated once, with the address looked up and checked again. Throws
 * `AppUnreachableError` when the network is at fault, and any other error for a refusal.
 */
export async function safeFetchJson(url: string): Promise<unknown> {
  const target = URL.canParse(url) ? new URL(url) : null;
  if (target?.protocol !== 'https:' || target.port || target.username || target.password) {
    throw new Error('Only plain https addresses on port 443 can be fetched.');
  }
  const host = target.hostname.replace(/^\[|\]$/g, '');
  try {
    return await fetchOnce(target, host);
  } catch (err) {
    if (!(err instanceof AppTimeoutError)) throw err;
    return fetchOnce(target, host);
  }
}
