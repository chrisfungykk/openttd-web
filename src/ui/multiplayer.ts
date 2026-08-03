/**
 * Multiplayer UI models — Q9, spec 100 §5. Pure, no DOM and no socket.
 *
 * The lobby, the chat scrollback and the client list, as models a test can
 * drive without standing up a server. The pix windows project them.
 */

/** One saved server address. */
export interface ServerEntry {
  /** `ws://host:port`, as the player typed it. */
  address: string;
  /** When it was last connected to, for ordering. */
  lastUsed: number;
}

const SERVERS_KEY = 'ottd-servers';
const NAME_KEY = 'ottd-player-name';

/**
 * The "server browser".
 *
 * There is **no master-server list to browse** — that is openttd.org
 * infrastructure we neither run nor should pretend to — so this is the list of
 * addresses the player has actually used, most recent first. Calling it a
 * browser without saying that would promise a directory that does not exist.
 */
export class ServerList {
  private entries: ServerEntry[] = [];

  constructor(private readonly storage: Storage | null = null) {
    this.load();
  }

  /** Most recently used first. */
  all(): ServerEntry[] {
    return [...this.entries].sort((a, b) => b.lastUsed - a.lastUsed);
  }

  /** Record a connection. An address already present is moved to the top. */
  remember(address: string, now: number): void {
    const trimmed = address.trim();
    if (trimmed === '') return;
    const existing = this.entries.find((e) => e.address === trimmed);
    if (existing) existing.lastUsed = now;
    else this.entries.push({ address: trimmed, lastUsed: now });
    this.save();
  }

  forget(address: string): void {
    this.entries = this.entries.filter((e) => e.address !== address);
    this.save();
  }

  private load(): void {
    try {
      const raw = this.storage?.getItem(SERVERS_KEY);
      if (raw) this.entries = JSON.parse(raw) as ServerEntry[];
    } catch {
      this.entries = []; // a corrupt list is not worth failing a boot over
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(SERVERS_KEY, JSON.stringify(this.entries));
    } catch {
      /* private browsing, or a full quota — the list is a convenience */
    }
  }
}

/** The player's display name, persisted. */
export function loadPlayerName(storage: Storage | null): string {
  try {
    return storage?.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function savePlayerName(storage: Storage | null, name: string): void {
  try {
    storage?.setItem(NAME_KEY, name);
  } catch {
    /* see above */
  }
}

/** One chat line, already attributed. */
export interface ChatLine {
  /** 0 for a system message, which has no sender. */
  clientId: number;
  name: string;
  text: string;
}

/**
 * The chat scrollback.
 *
 * Bounded, because a long game generates a lot of lines and an unbounded
 * array is a slow leak rather than a crash — the failure mode nobody notices
 * until it matters.
 */
export class ChatLog {
  readonly lines: ChatLine[] = [];

  constructor(readonly limit = 200) {}

  add(line: ChatLine): void {
    this.lines.push(line);
    while (this.lines.length > this.limit) this.lines.shift();
  }

  /** A server-side notice: a join, a leave, a desync. */
  system(text: string): void {
    this.add({ clientId: 0, name: '', text });
  }

  /** The newest `n` lines, oldest first — what a window renders. */
  recent(n: number): ChatLine[] {
    return this.lines.slice(Math.max(0, this.lines.length - n));
  }

  /** One rendered line: system messages have no `name:` prefix. */
  static format(line: ChatLine): string {
    return line.clientId === 0 ? `* ${line.text}` : `<${line.name}> ${line.text}`;
  }
}

/** Connection state, for what the lobby shows. */
export type ConnectionState = 'offline' | 'connecting' | 'connected' | 'desynced';

export const CONNECTION_TEXT: Readonly<Record<ConnectionState, string>> = {
  offline: 'Not connected',
  connecting: 'Connecting…',
  connected: 'Connected',
  // Named rather than folded into `connected`, because a desynced client is
  // still *connected* and still receiving — it is its world that is wrong, and
  // a player needs to be told the difference to know that resyncing will help.
  desynced: 'Desynced — resyncing',
};

/** The client list, as rows. */
export function clientListRows(
  clients: readonly { id: number; name: string }[],
  self: number,
): string[] {
  if (clients.length === 0) return ['(nobody connected)'];
  return clients.map((c) => `${c.id === self ? '> ' : '  '}${c.name}`);
}
