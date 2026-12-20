import { request, type APIRequestContext } from '@playwright/test';
import { env } from './env';

export interface Res<T = any> {
  status: number;
  body: T;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Arranges and removes test data through the backend. Journeys act and assert in the browser; this only sets the
 * stage and cleans up. Holds a bearer token (or none) and never shares cookies between callers.
 */
export class Api {
  private constructor(
    private readonly ctx: APIRequestContext,
    readonly token: string | null,
  ) {}

  static async create(token: string | null = null): Promise<Api> {
    const ctx = await request.newContext({ baseURL: env.apiBaseUrl, extraHTTPHeaders: { Accept: 'application/json' } });
    return new Api(ctx, token);
  }

  /** Signs in. Login is limited to 20/hour/IP and the API suite shares the budget: call it sparingly. */
  static async login(username: string, password: string): Promise<Res> {
    const anon = await Api.create();
    try {
      return await anon.post('/api/auth/login', { username, password });
    } finally {
      await anon.dispose();
    }
  }

  async send(method: Method, path: string, data?: unknown): Promise<Res> {
    const headers: Record<string, string> = this.token ? { Authorization: `Bearer ${this.token}` } : {};
    let res = await this.ctx.fetch(path, { method, headers, data });
    // A salesperson may record 20 customer-credit entries a minute: wait for the window instead of failing.
    for (let wait = 0; res.status() === 429 && method === 'POST' && path.includes('/sales-credit/') && wait < 14; wait++) {
      await new Promise((r) => setTimeout(r, 5000));
      res = await this.ctx.fetch(path, { method, headers, data });
    }
    const text = await res.text();
    let body: any = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON: keep the text */
    }
    return { status: res.status(), body };
  }

  get = (path: string) => this.send('GET', path);
  post = (path: string, data?: unknown) => this.send('POST', path, data ?? {});
  put = (path: string, data?: unknown) => this.send('PUT', path, data ?? {});
  del = (path: string) => this.send('DELETE', path);

  /** Like post/put, but fails loudly when the arrangement did not work: a journey must never run on half-built data. */
  async must(method: Method, path: string, data?: unknown, expected = [200, 201]): Promise<any> {
    const res = await this.send(method, path, data ?? (method === 'GET' || method === 'DELETE' ? undefined : {}));
    if (!expected.includes(res.status)) throw new Error(`${method} ${path} → ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body;
  }

  dispose = () => this.ctx.dispose();
}
