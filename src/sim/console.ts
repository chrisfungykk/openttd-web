/**
 * Game console — P17b. A small deterministic text command interpreter.
 * Spec: docs/spec/20-cheats-console.md.
 */

import { CHEAT_FLAGS, Cheats, MONEY_CHEAT_AMOUNT, type CheatFlag } from './cheats';

export interface ConsoleContext {
  state: { money: number };
  cheats: Cheats;
}

export type ConsoleHandler = (args: string[], ctx: ConsoleContext) => string[];

export class Console {
  private readonly cmds = new Map<string, ConsoleHandler>();

  register(name: string, handler: ConsoleHandler): void {
    this.cmds.set(name, handler);
  }

  commandNames(): string[] {
    return [...this.cmds.keys()].sort();
  }

  /** Execute one command line, returning its output lines. */
  exec(line: string, ctx: ConsoleContext): string[] {
    const parts = line.trim().split(/\s+/).filter((p) => p.length > 0);
    if (parts.length === 0) return [];
    const [name, ...args] = parts;
    const handler = this.cmds.get(name!);
    if (!handler) return [`Unknown command: ${name}`];
    return handler(args, ctx);
  }
}

/** Register the built-in console commands (help / echo / money / cheat). */
export function registerBuiltinConsole(console: Console): void {
  console.register('help', () => [`Commands: ${console.commandNames().join(', ')}`]);

  console.register('echo', (args) => [args.join(' ')]);

  console.register('money', (args, ctx) => {
    if (args.length === 0) return [`money: ${ctx.state.money}`];
    const amount = Number(args[0]);
    if (!Number.isFinite(amount)) return [`invalid amount: ${args[0]}`];
    ctx.state.money += amount === 0 ? MONEY_CHEAT_AMOUNT : amount;
    ctx.cheats.beenUsed.add('money');
    return [`money: ${ctx.state.money}`];
  });

  console.register('cheat', (args, ctx) => {
    const flag = args[0] as CheatFlag;
    if (!CHEAT_FLAGS.includes(flag)) return [`unknown cheat: ${args[0] ?? ''}`];
    if (args[1] === 'on') ctx.cheats.set(flag, true);
    else if (args[1] === 'off') ctx.cheats.set(flag, false);
    else ctx.cheats.toggle(flag);
    return [`${flag}: ${ctx.cheats.get(flag) ? 'on' : 'off'}`];
  });
}
