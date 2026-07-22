/**
 * Signs + land purchase (B6). Signs are free text markers placed on tiles
 * (CmdPlaceSign / CmdRenameSign / CmdRemoveSign, signs_cmd.cpp). Owned land is a
 * per-company tile claim (CmdPurchaseLandArea, misc_cmd.cpp) that blocks others.
 * Both are command-created → inert in the determinism replay corpus.
 */

export interface Sign {
  id: number;
  tile: number;
  text: string;
  owner: number;
}

export class SignManager {
  signs = new Map<number, Sign>();
  private nextId = 1;

  place(tile: number, text: string, owner = 1): Sign {
    const id = this.nextId++;
    const sign: Sign = { id, tile, text, owner };
    this.signs.set(id, sign);
    return sign;
  }

  rename(id: number, text: string): boolean {
    const s = this.signs.get(id);
    if (!s) return false;
    s.text = text;
    return true;
  }

  remove(id: number): boolean {
    return this.signs.delete(id);
  }

  /** Signs ordered by id (for the sign-list window). */
  list(): Sign[] {
    return [...this.signs.values()].sort((a, b) => a.id - b.id);
  }

  /** E1: persist signs + id allocator (round-trip identical). */
  serialize(): { signs: Sign[]; nextId: number } {
    return { signs: [...this.signs.values()], nextId: this.nextId };
  }
  restore(data: { signs: Sign[]; nextId: number }): void {
    this.signs.clear();
    for (const s of data.signs) this.signs.set(s.id, { ...s });
    this.nextId = data.nextId;
  }
}

export class LandManager {
  private owned = new Map<number, number>(); // tile → company

  purchase(tile: number, company = 1): boolean {
    if (this.owned.has(tile)) return false;
    this.owned.set(tile, company);
    return true;
  }

  sell(tile: number, company = 1): boolean {
    if (this.owned.get(tile) !== company) return false;
    return this.owned.delete(tile);
  }

  isOwned(tile: number): boolean {
    return this.owned.has(tile);
  }

  ownerOf(tile: number): number | undefined {
    return this.owned.get(tile);
  }

  get count(): number {
    return this.owned.size;
  }

  /** E1: persist owned-land claims as [tile, company] pairs. */
  serialize(): [number, number][] {
    return [...this.owned.entries()];
  }
  restore(pairs: [number, number][]): void {
    this.owned.clear();
    for (const [tile, company] of pairs) this.owned.set(tile, company);
  }
}
