/**
 * 极简 CDP 客户端：只用 Node 自带的 WebSocket，不引入 Playwright / Puppeteer（spec「Seam 2」）。
 * 一条浏览器级连接，通过 flatten 的 sessionId 与各个目标对话。
 */
export type CdpParams = Record<string, unknown>;
/** 事件监听器：params 是该事件的原始参数，sessionId 是事件所属的 flatten 会话。 */
export type CdpHandler = (params: unknown, sessionId: string | undefined) => void;

interface Pending {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface WireMessage {
  id?: number;
  method?: string;
  /** 事件带 params，命令回复带 result。 */
  params?: unknown;
  result?: unknown;
  sessionId?: string;
  error?: { code?: number; message?: string };
}

const DEFAULT_COMMAND_TIMEOUT_MS = 15_000;

export class CdpClient {
  readonly #ws: WebSocket;
  readonly #pending = new Map<number, Pending>();
  readonly #handlers = new Map<string, Set<CdpHandler>>();
  readonly #closeListeners = new Set<() => void>();
  #nextId = 1;
  #closed = false;

  private constructor(ws: WebSocket) {
    this.#ws = ws;
    ws.addEventListener('message', (event) => {
      const data: unknown = event.data;
      if (typeof data === 'string') this.#onMessage(data);
    });
    ws.addEventListener('close', () => this.#onClose());
  }

  static connect(url: string, timeoutMs: number): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`连接 CDP 超时：${url}`));
      }, timeoutMs);
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new CdpClient(ws));
        },
        { once: true },
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error(`无法连接 CDP：${url}`));
        },
        { once: true },
      );
    });
  }

  /** 发送命令；每条命令有自己的超时，绝不无限等待。 */
  send<T>(method: string, params: CdpParams = {}, sessionId?: string, timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS): Promise<T> {
    if (this.#closed) return Promise.reject(new Error(`CDP 连接已关闭，无法发送 ${method}`));
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`${method} 超时（${timeoutMs} ms）`));
      }, timeoutMs);
      this.#pending.set(id, { method, resolve: (value) => resolve(value as T), reject, timer });
      const message: WireMessage = sessionId === undefined ? { id, method, params } : { id, method, params, sessionId };
      this.#ws.send(JSON.stringify(message));
    });
  }

  /** 订阅事件（可按 sessionId 过滤，undefined 表示只看浏览器级事件）。返回取消订阅函数。 */
  on(method: string, handler: CdpHandler, sessionId?: string): () => void {
    let set = this.#handlers.get(method);
    if (set === undefined) {
      set = new Set();
      this.#handlers.set(method, set);
    }
    const wrapper: CdpHandler = (params, eventSessionId) => {
      if (sessionId === undefined || eventSessionId === sessionId) handler(params, eventSessionId);
    };
    set.add(wrapper);
    return () => {
      set?.delete(wrapper);
    };
  }

  /** 等待连接关闭（浏览器退出）。超时不报错，只是返回 false。 */
  waitForClose(timeoutMs: number): Promise<boolean> {
    if (this.#closed) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (closed: boolean): void => {
        clearTimeout(timer);
        this.#closeListeners.delete(onClose);
        resolve(closed);
      };
      const onClose = (): void => done(true);
      const timer = setTimeout(() => done(false), timeoutMs);
      this.#closeListeners.add(onClose);
    });
  }

  close(): void {
    this.#ws.close();
  }

  get isClosed(): boolean {
    return this.#closed;
  }

  #onMessage(raw: string): void {
    let message: WireMessage;
    try {
      message = JSON.parse(raw) as WireMessage;
    } catch {
      return;
    }
    if (typeof message.id === 'number') {
      const pending = this.#pending.get(message.id);
      if (pending === undefined) return;
      this.#pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error !== undefined) {
        pending.reject(new Error(`${pending.method} 失败：${message.error.message ?? '未知错误'}`));
      } else {
        pending.resolve(message.result);
      }
      return;
    }
    if (message.method !== undefined) {
      for (const handler of this.#handlers.get(message.method) ?? []) {
        handler(message.params, message.sessionId);
      }
    }
  }

  #onClose(): void {
    this.#closed = true;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`CDP 连接已关闭（${pending.method} 未收到回复）`));
    }
    this.#pending.clear();
    for (const listener of this.#closeListeners) listener();
    this.#closeListeners.clear();
  }
}
