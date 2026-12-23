declare module 'express' {
  export interface Request {
    headers: Record<string, string | string[] | undefined>;
    ip?: string;
    on(event: string, listener: (...args: any[]) => void): this;
  }

  export interface Response {
    setHeader(name: string, value: string | string[]): this;
    flushHeaders?(): void;
    write(chunk: any): boolean;
    send(body?: any): this;
  }
}
