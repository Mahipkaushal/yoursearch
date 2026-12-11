/**
 * The in-house fault-injecting static server for the Playwright suites (planning review
 * section 9, TD-28 M3-D12). Each test starts its own instance on 127.0.0.1 with an ephemeral
 * port, so tests never share state, caches, or request logs.
 *
 * It serves an in-memory site (path -> bytes and content type) and lets a test change how a
 * path is answered: another status, extra headers, a different body, a delay, a response held
 * until the test releases it, a body that stalls after some bytes, or a connection reset. A
 * fault can apply to the next N requests only. Files can be replaced or removed while a test
 * runs (deploy swaps). Every request is logged with its headers and how it ended, including
 * whether the client closed the connection before the response was complete.
 *
 * A server started with `{ cors: true }` plays a second origin (another port): every
 * response allows any origin, and preflight requests are answered.
 */
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

export interface SiteFile {
  readonly body: Uint8Array;
  readonly contentType: string;
}

export interface Fault {
  /** Response status (default 200 for a known path, 404 otherwise). */
  readonly status?: number;
  /** Extra or replacement response headers. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Replaces the file's body. */
  readonly body?: string | Uint8Array;
  /** Wait this long before answering. */
  readonly delayMs?: number;
  /** Hold the response until `release(path)`, then answer with this fault's other settings. */
  readonly hold?: boolean;
  /** Send the headers and the first `stallAfterBytes` body bytes, then never finish. */
  readonly stallAfterBytes?: number;
  /** Close the connection without a response. */
  readonly reset?: boolean;
  /**
   * The `Content-Length` header to send instead of the body's length, or `'none'` to send
   * none (chunked transfer). A wrong value also sends `Connection: close`, so the bytes it
   * misframes cannot leak into the next response on the connection.
   */
  readonly contentLength?: number | 'none';
  /** Apply to the next `times` requests for the path only. Default: every request. */
  readonly times?: number;
}

export type RequestOutcome =
  /** Still being answered (held, delayed, or stalled). */
  | 'pending'
  /** The complete response was written. */
  | 'sent'
  /** The server reset the connection (a `reset` fault). */
  | 'reset'
  /** The client closed the connection before the response was complete. */
  | 'closed-by-client';

export interface ServerOptions {
  /** Answer as a CORS-enabled second origin (`Access-Control-Allow-Origin: *`). */
  readonly cors?: boolean;
}

export interface LoggedRequest {
  readonly path: string;
  readonly method: string;
  readonly headers: IncomingHttpHeaders;
  readonly outcome: RequestOutcome;
}

interface ActiveFault {
  readonly fault: Fault;
  remaining: number;
}

const TEXT = 'text/plain; charset=utf-8';
const encoder = new TextEncoder();
const toBytes = (body: string | Uint8Array): Uint8Array =>
  typeof body === 'string' ? encoder.encode(body) : body;

export class FaultServer {
  readonly origin: string;
  private readonly server: Server;
  private readonly files: Map<string, SiteFile>;
  private readonly cors: boolean;
  private readonly faults = new Map<string, ActiveFault>();
  private readonly held = new Map<string, Array<() => void>>();
  private readonly log: Array<{ -readonly [K in keyof LoggedRequest]: LoggedRequest[K] }> = [];

  private constructor(
    server: Server,
    origin: string,
    files: Map<string, SiteFile>,
    options: ServerOptions,
  ) {
    this.server = server;
    this.origin = origin;
    this.files = files;
    this.cors = options.cors === true;
  }

  /** Serve `files` (keyed by URL path, for example `/search/manifest.json`). */
  static async start(
    files: ReadonlyMap<string, SiteFile>,
    options: ServerOptions = {},
  ): Promise<FaultServer> {
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });
    const { port } = server.address() as AddressInfo;
    const instance = new FaultServer(server, `http://127.0.0.1:${port}`, new Map(files), options);
    server.on('request', (request: IncomingMessage, response: ServerResponse) => {
      instance.handle(request, response).catch((error: unknown) => {
        response.destroy(error instanceof Error ? error : new Error(String(error)));
      });
    });
    return instance;
  }

  /** Answer `path` with `fault` (replacing any earlier fault for that path). */
  fault(path: string, fault: Fault): void {
    this.faults.set(path, { fault, remaining: fault.times ?? Number.POSITIVE_INFINITY });
  }

  /** Remove every fault; held responses stay held until released. */
  clearFaults(): void {
    this.faults.clear();
  }

  /** Send every response currently held for `path`. */
  release(path: string): void {
    const waiting = this.held.get(path) ?? [];
    this.held.delete(path);
    for (const resume of waiting) resume();
  }

  /** Publish or replace a file (a deploy). */
  put(path: string, file: SiteFile): void {
    this.files.set(path, file);
  }

  /** Delete a file (a deploy that removes it). */
  remove(path: string): void {
    this.files.delete(path);
  }

  /** Every request so far, in arrival order. */
  get requests(): readonly LoggedRequest[] {
    return this.log.map((entry) => ({ ...entry }));
  }

  /** The requests for one path, in arrival order. */
  requestsFor(path: string): readonly LoggedRequest[] {
    return this.requests.filter((entry) => entry.path === path);
  }

  async close(): Promise<void> {
    for (const path of [...this.held.keys()]) this.release(path);
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  private take(path: string): Fault | undefined {
    const active = this.faults.get(path);
    if (active === undefined) return undefined;
    active.remaining -= 1;
    if (active.remaining <= 0) this.faults.delete(path);
    return active.fault;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = new URL(request.url ?? '/', this.origin).pathname;
    const entry = {
      path,
      method: request.method ?? 'GET',
      headers: request.headers,
      outcome: 'pending' as RequestOutcome,
    };
    this.log.push(entry);
    response.on('finish', () => {
      entry.outcome = 'sent';
    });
    response.on('close', () => {
      if (entry.outcome === 'pending') entry.outcome = 'closed-by-client';
    });

    const corsHeaders: Record<string, string> = this.cors
      ? { 'access-control-allow-origin': '*' }
      : {};
    if (this.cors && request.method === 'OPTIONS') {
      response.writeHead(204, {
        ...corsHeaders,
        'access-control-allow-methods': 'GET, HEAD',
        'access-control-allow-headers': '*',
      });
      response.end();
      return;
    }

    const fault = this.take(path);
    if (fault?.delayMs !== undefined) {
      await new Promise((resolve) => setTimeout(resolve, fault.delayMs));
    }
    if (fault?.hold === true) {
      await new Promise<void>((resolve) => {
        const waiting = this.held.get(path) ?? [];
        waiting.push(resolve);
        this.held.set(path, waiting);
      });
    }
    if (response.destroyed) return;
    if (fault?.reset === true) {
      entry.outcome = 'reset';
      request.socket.destroy();
      return;
    }

    const file = this.files.get(path);
    const status = fault?.status ?? (file === undefined ? 404 : 200);
    const body =
      fault?.body === undefined ? (file?.body ?? toBytes('not found')) : toBytes(fault.body);
    const headers: Record<string, string> = {
      'content-type': file?.contentType ?? TEXT,
      'cache-control': 'no-store',
      ...corsHeaders,
      ...fault?.headers,
    };
    if (fault?.stallAfterBytes !== undefined) {
      response.writeHead(status, headers);
      response.write(body.subarray(0, fault.stallAfterBytes));
      return;
    }
    const length = fault?.contentLength ?? body.byteLength;
    if (length !== 'none') headers['content-length'] = String(length);
    if (typeof length === 'number' && length !== body.byteLength) headers.connection = 'close';
    response.writeHead(status, headers);
    response.end(request.method === 'HEAD' ? undefined : body);
  }
}
