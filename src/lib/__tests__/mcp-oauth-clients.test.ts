import type { IncomingMessage, RequestListener } from 'node:http';
import type { RequestOptions } from 'node:https';
import type { LookupAddress } from 'node:dns';
import type { AddressInfo, LookupFunction, Server } from 'node:net';
import net from 'node:net';
import { constants } from 'node:os';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';
import { createTestCertificate } from './helpers/test-certificate';

/** Node's types leave the connection setting out of the request options. */
type SentOptions = RequestOptions & { autoSelectFamilyAttemptTimeout?: number };

const HOST = 'app.example';
const PUBLIC = '93.184.215.14';

const wire = vi.hoisted(() => ({
  port: 0,
  cert: '',
  /** What each host name resolves to. */
  dns: {} as Record<string, string[] | Promise<string[]>>,
  lookups: [] as string[],
  requests: [] as SentOptions[],
  /** Addresses production code told Node to connect to. */
  dialled: [] as string[],
  onResponse: undefined as (() => void) | undefined,
  /** What Node reports instead of connecting. */
  connectError: undefined as Error | undefined,
  /** Give Node an IPv6 address as well, as a host with both families does. */
  dualStack: false,
}));

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/memory-firestore')).memoryFirebaseAdmin()
);

vi.mock('node:dns/promises', () => {
  const lookup = async (host: string) => {
    wire.lookups.push(host);
    const found = await (wire.dns[host] ?? []);
    return found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  };
  return { lookup, default: { lookup } };
});

/**
 * Real HTTPS against a loopback test server. Only the final hop is changed: Node asks production's
 * own `lookup` where to connect, that answer is recorded, and the socket goes to the test server.
 */
vi.mock('node:https', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:https')>();
  const request = (options: RequestOptions, onResponse: (res: IncomingMessage) => void) => {
    wire.requests.push(options);
    const reroute: LookupFunction = (host, how, done) => {
      if (!options.lookup) throw new Error('the checked address was not passed on');
      options.lookup(host, how, (err, address) => {
        const list: LookupAddress[] =
          typeof address === 'string' ? [{ address, family: 4 }] : address;
        wire.dialled.push(...list.map((entry) => entry.address));
        const target = { address: '127.0.0.1', family: 4 };
        if (wire.connectError) done(wire.connectError, []);
        else if (how.all) done(err, wire.dualStack ? [target, { address: '::1', family: 6 }] : [target]);
        else done(err, '127.0.0.1', 4);
      });
    };
    return real.request({ ...options, port: wire.port, ca: wire.cert, lookup: reroute }, (res) => {
      onResponse(res);
      wire.onResponse?.();
    });
  };
  return { ...real, request, default: { ...real, request } };
});

import { createServer } from 'node:https';
import { AppTimeoutError, AppUnreachableError, OAuthError } from '@/lib/mcp/errors';
import {
  isRedirectAllowed,
  redirectDestination,
  registerClient,
  registrationResponse,
  resolveClient,
} from '@/lib/mcp/oauth-clients';
import type { OAuthClient } from '@/lib/mcp/oauth-clients';
import { safeFetchJson } from '@/lib/mcp/safe-fetch';

let server: Server;
let handler: RequestListener;
let hits: { url?: string; headers: Record<string, unknown> }[];
const URL_OK = `https://${HOST}/client.json`;

const json = (value: unknown): RequestListener => (_req, res) => void res.end(JSON.stringify(value));
const listen = (target: Server) =>
  new Promise<number>((done) =>
    target.listen(0, '127.0.0.1', () => done((target.address() as AddressInfo).port))
  );

beforeAll(async () => {
  const pair = createTestCertificate(HOST);
  wire.cert = pair.cert;
  server = createServer(pair, (req, res) => {
    hits.push({ url: req.url, headers: req.headers });
    handler(req, res);
  });
  await listen(server);
});
afterAll(() => void server.close());

beforeEach(() => {
  resetMemoryFirestore();
  hits = [];
  handler = json({ ok: true });
  wire.port = (server.address() as AddressInfo).port;
  wire.dns = { [HOST]: [PUBLIC] };
  wire.lookups = [];
  wire.requests = [];
  wire.dialled = [];
  wire.onResponse = undefined;
  wire.connectError = undefined;
  wire.dualStack = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const metadata = (over: Record<string, unknown> = {}) => ({
  client_id: URL_OK,
  client_name: 'Desk Helper',
  redirect_uris: [`https://${HOST}/callback`],
  token_endpoint_auth_method: 'none',
  ...over,
});
const registration = (over: Record<string, unknown> = {}) => ({
  client_name: 'Desk Helper',
  redirect_uris: ['https://desk.example/callback'],
  token_endpoint_auth_method: 'none',
  ...over,
});
const REFUSED = { name: 'OAuthError', code: 'invalid_client_metadata' };
const refuses = (over: Record<string, unknown>) =>
  expect(registerClient(registration(over)), JSON.stringify(over)).rejects.toMatchObject(REFUSED);

describe('safeFetchJson', () => {
  it('connects to the checked address and verifies the original host name', async () => {
    wire.dns['other.example'] = [PUBLIC];
    await expect(safeFetchJson(URL_OK)).resolves.toEqual({ ok: true });
    expect(wire.dialled).toEqual([PUBLIC]);
    expect(wire.lookups).toEqual([HOST]);
    expect(wire.requests[0]).toMatchObject({ host: HOST, port: 443 });
    // The port is the test server's; on 443 the header is the name alone.
    expect(hits[0].headers.host).toBe(`${HOST}:${wire.port}`);

    // Same server, a name its certificate does not cover.
    await expect(safeFetchJson('https://other.example/client.json')).rejects.toThrow();
    expect(hits).toHaveLength(1);
  });

  it('still verifies the certificate when the environment turns verification off', async () => {
    wire.dns['other.example'] = [PUBLIC];
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    await expect(safeFetchJson('https://other.example/client.json')).rejects.toThrow();
    expect(hits).toEqual([]);
  });

  it('sends no credentials', async () => {
    await safeFetchJson(URL_OK);
    expect(Object.keys(hits[0].headers).sort()).toEqual(['accept', 'connection', 'host']);
    await expect(safeFetchJson(`https://user:pass@${HOST}/client.json`)).rejects.toThrow();
    expect(hits).toHaveLength(1);
  });

  it('safeFetchJson refuses 127.0.0.1, 10.0.0.1, 169.254.169.254, ::1, fc00::1 and hosts that resolve to them', async () => {
    for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', 'fc00::1']) {
      const host = address.includes(':') ? `[${address}]` : address;
      await expect(safeFetchJson(`https://${host}/x`), address).rejects.toThrow('not public');
      wire.dns['inside.example'] = [address];
      await expect(safeFetchJson('https://inside.example/x'), address).rejects.toThrow('not public');
    }
    expect(wire.requests).toEqual([]);
  });

  it('safeFetchJson refuses ::ffff:127.0.0.1, 100.64.0.1 and a host where only one address is private', async () => {
    for (const host of ['[::ffff:127.0.0.1]', '100.64.0.1']) {
      await expect(safeFetchJson(`https://${host}/x`), host).rejects.toThrow('not public');
    }
    for (const list of [[PUBLIC, '10.0.0.1'], ['10.0.0.1', PUBLIC], [PUBLIC, '::ffff:127.0.0.1']]) {
      wire.dns[HOST] = list;
      await expect(safeFetchJson(URL_OK), list.join()).rejects.toThrow('not public');
    }
    expect(wire.requests).toEqual([]);
  });

  it('refuses every other special range, in every notation', async () => {
    const addresses = [
      '0.0.0.0', '172.16.0.1', '172.31.255.255', '192.0.0.8', '192.0.2.1', '192.88.99.1',
      '192.168.1.1', '198.18.0.1', '198.19.255.255', '198.51.100.1', '203.0.113.1', '224.0.0.1',
      '240.0.0.1', '255.255.255.255', '::', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b:1::1',
      '100::1', '2001::1', '2001:2::1', '2001:db8::1', '2002:7f00:1::', '3fff::1', '5f00::1',
      'fe80::1', 'fe80::1%lo0', '2606:4700::1%lo0', 'fec0::1', 'ff02::1', 'not-an-address',
    ];
    for (const address of addresses) {
      wire.dns[HOST] = [address];
      await expect(safeFetchJson(URL_OK), address).rejects.toThrow('not public');
    }
    const hosts = [
      '2130706433', '0x7f.1', '0177.0.0.1', '127.1', '127.0.0.1.', '１２７.0.0.1',
      '[::ffff:7f00:1]', '[0:0:0:0:0:0:0:1]', '[64:ff9b::127.0.0.1]',
    ];
    for (const host of hosts) {
      await expect(safeFetchJson(`https://${host}/x`), host).rejects.toThrow('not public');
    }
    wire.dns[HOST] = [];
    await expect(safeFetchJson(URL_OK)).rejects.toThrow('not public');
    expect(wire.requests).toEqual([]);
  });

  it('accepts public addresses of both families', async () => {
    wire.dns[HOST] = ['2606:4700::1', '172.32.0.1', '100.128.0.1'];
    await expect(safeFetchJson(URL_OK)).resolves.toEqual({ ok: true });
  });

  it('refuses http and other ports', async () => {
    for (const url of [`http://${HOST}/x`, `https://${HOST}:8443/x`, 'file:///etc/hosts', 'x']) {
      await expect(safeFetchJson(url), url).rejects.toThrow('https');
    }
    expect(wire.lookups).toEqual([]);
  });

  describe('safeFetchJson refuses redirects, bodies over 64 KB and two replies slower than 10 seconds', () => {
    it('redirects and other statuses', async () => {
      for (const status of [201, 301, 302, 307, 404, 500]) {
        handler = (_req, res) => {
          res.writeHead(status, { location: `https://${HOST}/moved` });
          res.end('{}');
        };
        await expect(safeFetchJson(URL_OK), String(status)).rejects.toThrow('200');
      }
      expect(hits.map((hit) => hit.url)).not.toContain('/moved');
    });

    it('bodies', async () => {
      const text = JSON.stringify('x'.repeat(64 * 1024 - 2));
      handler = (_req, res) => void res.end(text);
      await expect(safeFetchJson(URL_OK)).resolves.toHaveLength(64 * 1024 - 2);
      handler = (_req, res) => void res.end(`${text} `);
      await expect(safeFetchJson(URL_OK)).rejects.toThrow('64 KB');

      // No Content-Length and no end: only counting the bytes as they arrive can stop this.
      let closed: Promise<unknown> = Promise.resolve();
      handler = (_req, res) => {
        closed = new Promise((done) => res.on('close', done));
        res.write('x'.repeat(70 * 1024));
      };
      await expect(safeFetchJson(URL_OK)).rejects.toThrow('64 KB');
      await closed;
    });

    it('a reply that is cut short or is not JSON, without repeating it', async () => {
      handler = (_req, res) => {
        res.writeHead(200, { 'content-length': '100' });
        res.write('{"ok":');
        setImmediate(() => res.destroy());
      };
      await expect(safeFetchJson(URL_OK)).rejects.toThrow();
      handler = (_req, res) => void res.end('private words');
      await expect(safeFetchJson(URL_OK)).rejects.toThrow(/^(?!.*private).*JSON/);
    });

    /**
     * Fetch, and check that each of the two tries ends at 10 seconds and not before.
     * `nextStuck` gives a promise for the moment the coming try gets stuck.
     */
    async function expectTimeout(nextStuck: () => Promise<unknown>) {
      let settled = false;
      const first = nextStuck();
      const result = safeFetchJson(URL_OK).then(
        () => 'resolved',
        (err: unknown) => err
      );
      void result.then(() => (settled = true));
      await first;
      await vi.advanceTimersByTimeAsync(9_999);
      const second = nextStuck();
      expect(wire.lookups).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await second;
      expect(wire.lookups).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toBeInstanceOf(AppTimeoutError);
      expect(wire.lookups).toHaveLength(2);
    }
    const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    it('slow DNS', async () => {
      fakeTimers();
      let answer: (addresses: string[]) => void = () => undefined;
      wire.dns[HOST] = new Promise((done) => (answer = done));
      await expectTimeout(() => Promise.resolve());
      // An answer that arrives after the refusal must not start a connection.
      answer([PUBLIC]);
      await new Promise((done) => setImmediate(done));
      expect(wire.requests).toEqual([]);
    });

    it('a connection that never finishes', async () => {
      const silent = net.createServer();
      wire.port = await listen(silent);
      fakeTimers();
      await expectTimeout(() => new Promise((done) => silent.once('connection', done)));
      silent.close();
    });

    it('a slow reply', async () => {
      fakeTimers();
      await expectTimeout(() => new Promise((done) => (handler = done)));
    });

    it('a slow body', async () => {
      fakeTimers();
      handler = (_req, res) => void res.write('{');
      await expectTimeout(() => new Promise<void>((done) => (wire.onResponse = done)));
    });

    it('answers when only the first try is slow, and checks the address again', async () => {
      fakeTimers();
      const stuck = new Promise((done) => (handler = done));
      const result = safeFetchJson(URL_OK);
      await stuck;
      handler = json({ ok: true });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await result).toEqual({ ok: true });
      expect(wire.lookups).toEqual([HOST, HOST]);
    });

    /** The only part of Node's socket handle this file replaces. */
    interface TcpWrap {
      TCP: { prototype: Record<'connect' | 'connect6', (...args: unknown[]) => number> };
    }

    it('waits for a slow IPv4 connection when IPv6 has no route', async () => {
      const { binding } = process as unknown as { binding: (name: string) => TcpWrap };
      const handle = binding('tcp_wrap').TCP.prototype;
      const { connect, connect6 } = handle;
      // Longer than the 250 ms Node allows by default.
      handle.connect = function (this: unknown, ...args) {
        setTimeout(() => connect.apply(this, args), 600);
        return 0;
      };
      handle.connect6 = () => -constants.errno.ENETUNREACH;
      wire.dns[HOST] = [PUBLIC, '2606:2800:21f::1'];
      wire.dualStack = true;
      try {
        await expect(safeFetchJson(URL_OK)).resolves.toEqual({ ok: true });
      } finally {
        Object.assign(handle, { connect, connect6 });
      }
      expect(wire.lookups).toHaveLength(1);
    });

    it('gives each address a few seconds, inside the 10-second limit', async () => {
      await safeFetchJson(URL_OK);
      const wait = wire.requests[0].autoSelectFamilyAttemptTimeout ?? 0;
      expect(wait).toBeGreaterThanOrEqual(2_000);
      expect(wait).toBeLessThanOrEqual(5_000);
    });

    const failure = (code: string) => Object.assign(new Error(`connect ${code}`), { code });
    const together = (...codes: string[]) => new AggregateError(codes.map(failure));

    it.each([
      ['ETIMEDOUT', failure('ETIMEDOUT')],
      ['ETIMEDOUT for one of two addresses', together('ETIMEDOUT', 'ENETUNREACH')],
      ['ETIMEDOUT for the last address', together('ENETUNREACH', 'ETIMEDOUT')],
    ])('a connection that ends with %s is a slow website, tried twice', async (_name, err) => {
      wire.connectError = err;
      await expect(safeFetchJson(URL_OK)).rejects.toBeInstanceOf(AppTimeoutError);
      expect(wire.lookups).toHaveLength(2);
    });

    it.each(['ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'ECONNRESET'])(
      '%s means the website could not be reached, tried once',
      async (code) => {
        for (const err of [failure(code), together(code, code)]) {
          wire.lookups = [];
          wire.connectError = err;
          const refused: unknown = await safeFetchJson(URL_OK).catch((e: unknown) => e);
          expect(refused).toBeInstanceOf(AppUnreachableError);
          expect(refused).not.toBeInstanceOf(AppTimeoutError);
          expect((refused as Error).message).toContain('could not be reached');
          expect(wire.lookups).toHaveLength(1);
        }
      }
    );

    it.each(['ENOTFOUND', 'EAI_AGAIN'])('so does the DNS error %s', async (code) => {
      wire.dns[HOST] = Promise.reject(failure(code));
      await expect(safeFetchJson(URL_OK)).rejects.toThrow('could not be reached');
      expect(wire.lookups).toHaveLength(1);
    });

    it('never describes a refused address or certificate as a network problem', async () => {
      wire.dns[HOST] = [PUBLIC, '10.0.0.1'];
      const inside: unknown = await safeFetchJson(URL_OK).catch((e: unknown) => e);
      expect(inside).not.toBeInstanceOf(AppUnreachableError);
      expect((inside as Error).message).toBe('The address is not public.');
      expect(wire.lookups).toHaveLength(1);
      expect(wire.requests).toEqual([]);

      wire.dns['other.example'] = [PUBLIC];
      const other: unknown = await safeFetchJson('https://other.example/client.json').catch(
        (e: unknown) => e
      );
      expect(other).toBeInstanceOf(Error);
      expect(other).not.toBeInstanceOf(AppUnreachableError);
    });

    it('asks only once when it gets an answer it refuses', async () => {
      handler = (_req, res) => void res.writeHead(404).end();
      await expect(safeFetchJson(URL_OK)).rejects.toThrow('200');
      expect(hits).toHaveLength(1);
    });
  });
});

describe('client metadata documents', () => {
  it('accepts a metadata document whose client_id equals its URL', async () => {
    handler = json(metadata());
    expect(await resolveClient(URL_OK)).toEqual({
      clientId: URL_OK,
      name: 'Desk Helper',
      host: HOST,
      redirectUris: [`https://${HOST}/callback`],
    });
  });

  it('rejects a mismatched client_id, a non-HTTPS URL and a URL without a path', async () => {
    handler = json(metadata({ client_id: `https://${HOST}/other.json` }));
    expect(await resolveClient(URL_OK)).toBeNull();
    hits = [];

    // Each document would match, so only the address rules can refuse these.
    const bad = [
      `http://${HOST}/client.json`,
      `https://${HOST}`,
      `https://${HOST}/`,
      `https://${HOST}/?a=b`,
      `https://${HOST}/client.json#`,
      `https://${HOST}/client.json#top`,
      `https://user:pass@${HOST}/client.json`,
      `https://@${HOST}/client.json`,
      `https://${HOST}/a/../client.json`,
      `https://${HOST}/./client.json`,
      `https://${HOST}/a/%2e%2E/client.json`,
      `https://${HOST}:8443/client.json`,
      ` https://${HOST}/client.json`,
      `https://${HOST}\\client.json`,
      `https://${HOST}/${'a'.repeat(2048)}`,
      'cursor://client/app',
      '',
    ];
    for (const id of bad) {
      handler = json(metadata({ client_id: id }));
      expect(await resolveClient(id), id).toBeNull();
    }
    expect(hits).toEqual([]);
  });

  it('refuses a document that is not for a public client or breaks the limits', async () => {
    const bad = [
      { token_endpoint_auth_method: 'private_key_jwt' },
      { token_endpoint_auth_method: undefined, token_endpoint_auth_methods_supported: ['private_key_jwt'] },
      { redirect_uris: [] },
      { redirect_uris: ['javascript:alert(1)'] },
      { client_name: 'x'.repeat(81) },
    ];
    for (const over of bad) {
      handler = json(metadata(over));
      expect(await resolveClient(URL_OK), JSON.stringify(over)).toBeNull();
    }
    for (const body of [null, [], 'text']) {
      handler = json(body);
      expect(await resolveClient(URL_OK)).toBeNull();
    }
  });

  it('treats a document with no sign-in method as public, and shows the host when unnamed', async () => {
    handler = json(metadata({ token_endpoint_auth_method: undefined, client_name: undefined }));
    expect(await resolveClient(URL_OK)).toMatchObject({ name: HOST });
  });

  it('says that a website could not be reached, instead of calling the app unknown', async () => {
    wire.dns[HOST] = Promise.reject(Object.assign(new Error('x'), { code: 'ENOTFOUND' }));
    await expect(resolveClient(URL_OK)).rejects.toBeInstanceOf(AppUnreachableError);
  });

  it('gives null when the address is not public', async () => {
    wire.dns[HOST] = ['10.0.0.1'];
    expect(await resolveClient(URL_OK)).toBeNull();
  });

  it('says that a slow website gave no answer, instead of calling the app unknown', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    wire.dns[HOST] = new Promise(() => undefined);
    const result = resolveClient(URL_OK).catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await result).toBeInstanceOf(AppTimeoutError);
  });
});

describe('registration', () => {
  it('stores a client under a random id and finds it again', async () => {
    const first = await registerClient(registration());
    const second = await registerClient(registration());
    expect(first.clientId).toMatch(/^mcp_[A-Za-z0-9_-]{43}$/);
    expect(second.clientId).not.toBe(first.clientId);
    expect(first).toEqual({
      clientId: first.clientId,
      name: 'Desk Helper',
      host: null,
      redirectUris: ['https://desk.example/callback'],
    });
    expect(await resolveClient(first.clientId)).toEqual(first);
    expect(await resolveClient(`mcp_${'a'.repeat(43)}`)).toBeNull();
    expect(await resolveClient('mcp_../mcp_codes/x')).toBeNull();
    expect(wire.lookups).toEqual([]);
  });

  it('registration rejects http redirects that are not loopback, and javascript: links', async () => {
    const bad = [
      'http://desk.example/callback',
      'http://127.0.0.1.desk.example/callback',
      'http://localhost.desk.example/callback',
      'http://10.0.0.1/callback',
      'javascript:alert(1)',
      'JavaScript://x/%0aalert(1)',
      'java\tscript://x/%0aalert(1)',
      ' javascript://x/%0aalert(1)',
      'data:text/html,x',
      'data://x/y',
      'file:///etc/passwd',
      'blob://desk.example/x',
      'about://blank',
      'vbscript://x/y',
      'view-source://desk.example/x',
      'https://desk.example/callback#',
      'https://desk.example/callback#x',
      'https://user:pass@desk.example/callback',
      'https://@desk.example/callback',
      'https:/@desk.example/callback',
      'http://user@localhost/callback',
      'cursor://user:pass@app/callback',
      'cursor://app/callback#x',
      'https://desk.example\\@evil.example/',
      'https://desk.example/call back',
      '/callback',
      '',
      `https://desk.example/${'a'.repeat(2048)}`,
      42,
    ];
    for (const uri of bad) await refuses({ redirect_uris: ['https://desk.example/ok', uri] });
    expect(db.docs.size).toBe(0);
  });

  it('registration accepts an app link such as cursor://', async () => {
    const links = [
      'cursor://anysphere.cursor-mcp/oauth/callback',
      'vscode://vscode.github-authentication/did-authenticate',
      'vscode-insiders://vscode.github-authentication/did-authenticate',
      'claude://oauth/callback',
      'windsurf://codeium.windsurf/callback',
      'com.example.app:/callback',
      'com.example.my-app2://callback',
      'CURSOR://anysphere.cursor-mcp/oauth/callback',
      'Com.Example.App:/callback',
    ];
    for (const uri of links) {
      const client = await registerClient(registration({ redirect_uris: [uri] }));
      expect(isRedirectAllowed(client, uri)).toBe(true);
    }
  });

  it('refuses every scheme that is not a known app or reverse-domain style', async () => {
    const schemes = [
      'ftp', 'ftps', 'sftp', 'smb', 'ws', 'wss', 'ms-msdt', 'search-ms', 'search', 'shell',
      'intent', 'feed', 'filesystem', 'jar', 'chrome', 'ldap', 'ssh', 'telnet', 'mailto', 'tel',
      'sms', 'ldaps', 'javascript', 'data', 'file', 'blob', 'about', 'vbscript', 'view-source',
      // These open a website or a system panel while looking like an app.
      'googlechrome', 'googlechromes', 'microsoft-edge', 'x-safari-https', 'ms-settings', 'afp',
      'vnc', 'x-apple.systempreferences', 'ms-example.app', 'X-Apple.SystemPreferences',
      'GoogleChrome', 'SMB', 'myapp', 'httpss', 'cursor2', 'com.', 'com..app',
    ];
    for (const scheme of schemes) {
      for (const slashes of ['/', '//']) {
        await refuses({ redirect_uris: [`${scheme}:${slashes}desk.example/cb`] });
      }
    }
  });

  it('tells the developer of a refused app what to use instead', async () => {
    const refused = registerClient(registration({ redirect_uris: ['myapp://callback'] }));
    await expect(refused).rejects.toThrow('http://127.0.0.1');
  });

  it('never names an app after an address nobody verified', async () => {
    const uris = ['https://claude.ai/cb', 'https://evil.example/cb'];
    const client = await registerClient(
      registration({ client_name: undefined, redirect_uris: uris })
    );
    expect(client).toMatchObject({ host: null, name: 'Unnamed app' });
    expect(await resolveClient(client.clientId)).toEqual(client);
    expect(db.docs.get(`mcp_clients/${client.clientId}`)).not.toHaveProperty('host');
    expect(isRedirectAllowed(client, uris[1])).toBe(true);
    expect(redirectDestination(uris[1])).toBe('https://evil.example/cb');
  });

  it('registers an app that wants a secret, or names no method, as a public client', async () => {
    const methods = ['none', undefined, 'client_secret_basic', 'client_secret_post', 'client_secret_jwt'];
    for (const method of methods) {
      const client = await registerClient(registration({ token_endpoint_auth_method: method }));
      expect(registrationResponse(client), String(method)).toEqual({
        client_id: client.clientId,
        client_name: 'Desk Helper',
        redirect_uris: ['https://desk.example/callback'],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      });
    }
  });

  it('refuses any other sign-in method', async () => {
    for (const method of ['private_key_jwt', 'tls_client_auth', 'NONE', '', null, 7, ['none']]) {
      await refuses({ token_endpoint_auth_method: method });
    }
  });

  it('limits redirects and names', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `https://desk.example/${i}`);
    await expect(registerClient(registration({ redirect_uris: many(10) }))).resolves.toBeTruthy();
    await expect(registerClient(registration({ client_name: 'x'.repeat(80) }))).resolves.toBeTruthy();
    for (const uris of [many(11), [], undefined, 'https://desk.example/']) {
      await refuses({ redirect_uris: uris });
    }
    for (const name of ['x'.repeat(81), 'a\nb', 'a\u202eb', 'a\u200bb', 'a\u0000', 7, {}]) {
      await refuses({ client_name: name });
    }
    // Looks blank or like another name: fillers, joiners, variation selectors, blank braille.
    const disguised = ['a\u3164', '\u3164', 'a\u115f', 'a\u034f', 'a\ufe0f', 'a\u{e0100}', 'a\u2800'];
    for (const name of [...disguised, '', ' ', '...', '\u{1f600}', '\u0301']) {
      await refuses({ client_name: name });
    }
    for (const name of ['Ọjà AI', '助手', 'مساعد', '7', 'Desk & Co. (beta)']) {
      await expect(registerClient(registration({ client_name: name })), name).resolves.toMatchObject({ name });
    }
    for (const body of [null, [], 'text', undefined]) {
      await expect(registerClient(body)).rejects.toBeInstanceOf(OAuthError);
    }
  });
});

describe('redirectDestination', () => {
  it.each([
    ['https://desk.example/cb', 'https://desk.example/cb'],
    ['https://desk.example/cb?a=1', 'https://desk.example/cb?a=1'],
    ['https://desk.example/cb?', 'https://desk.example/cb?'],
    ['https://desk.example:443/~sam/cb', 'https://desk.example/~sam/cb'],
    ['https://desk.example:8443/cb', 'https://desk.example:8443/cb'],
    ['https://desk.example/trusted/../sam/cb', 'https://desk.example/sam/cb'],
    ['https://xn--80ak6aa92e.com/cb', 'https://xn--80ak6aa92e.com/cb'],
    ['https://localhost.evil.example/cb', 'https://localhost.evil.example/cb'],
    ['http://localhost:51004/cb', 'this computer (http://localhost:51004/cb)'],
    ['http://127.0.0.1/cb?a=1', 'this computer (http://127.0.0.1/cb?a=1)'],
    ['http://[::1]:3000/cb', 'this computer (http://[::1]:3000/cb)'],
    ['cursor://anysphere.cursor-mcp/cb?x=1', 'an app on this device (cursor://anysphere.cursor-mcp/cb?x=1)'],
    ['httpss://claude.ai/cb', 'an app on this device (httpss://claude.ai/cb)'],
    ['com.example.app:/cb', 'an app on this device (com.example.app:/cb)'],
  ])('%s is shown as %s', (uri, shown) => {
    expect(redirectDestination(uri)).toBe(shown);
  });
});

describe('isRedirectAllowed', () => {
  const client = (...redirectUris: string[]): OAuthClient => ({
    clientId: 'c',
    name: 'n',
    host: 'h',
    redirectUris,
  });

  it('refuses redirects that already use a name the reply needs, however it is written', async () => {
    const names = ['code', 'state', 'iss', 'error', 'error_description', 'error_uri', 'c%6Fde'];
    for (const name of names) {
      for (const base of ['https://desk.example/cb', 'http://127.0.0.1/cb', 'cursor://app/cb']) {
        for (const query of [`${name}=x`, `a=1&${name}`]) {
          const uri = `${base}?${query}`;
          expect(isRedirectAllowed(client(uri), uri), uri).toBe(false);
          await expect(registerClient({ redirect_uris: [uri] }), uri).rejects.toMatchObject({
            code: 'invalid_client_metadata',
          });
        }
      }
    }
    for (const query of ['barcode=1', 'a=code', 'code_id=1', 'a=1%26code%3D2']) {
      const uri = `https://desk.example/cb?${query}`;
      expect(isRedirectAllowed(client(uri), uri), uri).toBe(true);
    }
  });

  it('refuses a metadata document with such a redirect', async () => {
    const redirect_uris = ['https://desk.example/cb?iss=x'];
    handler = (_req, res) => {
      res.writeHead(200);
      res.end(JSON.stringify({ client_id: URL_OK, client_name: 'n', redirect_uris }));
    };
    expect(await resolveClient(URL_OK)).toBeNull();
    redirect_uris[0] = 'https://desk.example/cb?a=x';
    expect(await resolveClient(URL_OK)).toMatchObject({ redirectUris: redirect_uris });
  });

  it('matches redirects exactly, except the port on localhost, 127.0.0.1 and [::1]', () => {
    const web = client('https://desk.example/cb?a=1');
    expect(isRedirectAllowed(web, 'https://desk.example/cb?a=1')).toBe(true);
    for (const uri of [
      'https://desk.example/cb',
      'https://desk.example/cb?a=1&b=2',
      'https://desk.example/cb/?a=1',
      'https://desk.example:443/cb?a=1',
      'https://desk.example:8443/cb?a=1',
      'https://DESK.example/cb?a=1',
      'http://desk.example/cb?a=1',
    ]) {
      expect(isRedirectAllowed(web, uri), uri).toBe(false);
    }

    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      for (const registered of [`http://${host}/cb`, `http://${host}:3000/cb`]) {
        const local = client('https://desk.example/cb', registered);
        for (const port of ['', ':3000', ':51004']) {
          expect(isRedirectAllowed(local, `http://${host}${port}/cb`), host + port).toBe(true);
        }
        for (const uri of [
          `http://${host}:51004/other`,
          `http://${host}:51004/cb?x=1`,
          `http://${host}:51004/cb#x`,
          `https://${host}:51004/cb`,
          `http://${host}:99999/cb`,
          `http://${host}:1@evil.example/cb`,
          `http://user@${host}:51004/cb`,
          `http://${host}.evil.example/cb`,
        ]) {
          expect(isRedirectAllowed(local, uri), uri).toBe(false);
        }
      }
    }
    expect(isRedirectAllowed(client('http://localhost/cb'), 'http://127.0.0.1/cb')).toBe(false);
    expect(isRedirectAllowed(client('cursor://app:1/cb'), 'cursor://app:2/cb')).toBe(false);
  });
});
