import { request, type APIRequestContext } from '@playwright/test';
import { env } from './env';

export interface Res<T = any> {
  status: number;
  body: T;
  headers: Record<string, string>;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** The one place an HTTP request is built. Holds a bearer token (or none) and never shares cookies between callers. */
export class Api {
  private constructor(
    private readonly ctx: APIRequestContext,
    readonly token: string | null,
  ) {}

  static async create(token: string | null = null): Promise<Api> {
    // A context of its own per caller: the login cookie of one role must never authenticate another.
    const ctx = await request.newContext({ baseURL: env.baseUrl, extraHTTPHeaders: { Accept: 'application/json' } });
    return new Api(ctx, token);
  }

  /** Signs in and returns the access token plus the login body. Login is limited to 20/hour/IP: call it sparingly. */
  static async login(username: string, password: string): Promise<Res> {
    const anon = await Api.create();
    try {
      return await anon.post('/api/auth/login', { username, password });
    } finally {
      await anon.dispose();
    }
  }

  async send(method: Method, path: string, data?: unknown, headers: Record<string, string> = {}): Promise<Res> {
    const h = { ...headers };
    if (this.token && !('Authorization' in h)) h.Authorization = `Bearer ${this.token}`;
    let res = await this.ctx.fetch(path, { method, headers: h, data: data === undefined ? undefined : data });
    // A salesperson may record 20 customer-credit entries a minute. A scenario that needs more simply waits for the
    // window to reopen instead of failing; any other 429 (such as the login limit) is returned as it is.
    for (let wait = 0; res.status() === 429 && method === 'POST' && path.includes('/sales-credit/') && wait < 14; wait++) {
      await new Promise((r) => setTimeout(r, 5000));
      res = await this.ctx.fetch(path, { method, headers: h, data: data === undefined ? undefined : data });
    }
    const text = await res.text();
    let body: any = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON: keep the text */
    }
    return { status: res.status(), body, headers: res.headers() };
  }

  get = (path: string, headers?: Record<string, string>) => this.send('GET', path, undefined, headers);
  post = (path: string, data?: unknown, headers?: Record<string, string>) => this.send('POST', path, data ?? {}, headers);
  put = (path: string, data?: unknown) => this.send('PUT', path, data ?? {});
  patch = (path: string, data?: unknown) => this.send('PATCH', path, data ?? {});
  del = (path: string) => this.send('DELETE', path);

  dispose = () => this.ctx.dispose();
}
