declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}

declare module 'cloudflare:workers' {
  export class DurableObject<Env> {
    constructor(context: { waitUntil(work: Promise<unknown>): void; storage: MinutesObjectStorage }, env: Env);
    protected readonly ctx: { waitUntil(work: Promise<unknown>): void; storage: MinutesObjectStorage };
    protected readonly env: Env;
  }
}

interface MinutesObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  deleteAll(): Promise<void>;
  transaction<T>(callback: (transaction: MinutesObjectStorage) => Promise<T>): Promise<T>;
  setAlarm(scheduledTime: number): Promise<void>;
}
