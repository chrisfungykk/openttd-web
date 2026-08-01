/**
 * Game-script host state (P3, spec 63) — pure, integer-only.
 *
 * Goals (`goal_base.h:22-42`, `goal.cpp:60-320`), story pages
 * (`story_base.h:31-180`, `story.cpp:200-460`) and league tables
 * (`league_base.h:30-70`, `league_cmd.cpp:40-170`).
 *
 * Upstream these commands exist purely so a *game script* can call them. This
 * is the host side: the state they write and the rules they enforce, kept
 * deterministic (ascending-id iteration, no RNG) and hashed only when non-empty,
 * so a game with no script is byte-identical to one before P3.
 */

/** `INVALID_COMPANY` — a goal or page every company sees. */
export const GLOBAL_COMPANY = -1;

/** `GoalType` (goal_type.h:26-34). */
export enum GoalType {
  None = 0, Tile, Industry, Town, Company, StoryPage,
}

/** `GoalQuestionType` (goal_type.h:17-23). */
export enum GoalQuestionKind {
  Question = 0, Information, Warning, Error,
}
export const GQT_END = 4;

/** `GOAL_QUESTION_BUTTON_COUNT` (goal_type.h:15). */
export const GOAL_QUESTION_BUTTON_COUNT = 18;

/** `Goal` (goal_base.h:22-30). */
export interface Goal {
  id: number;
  /** `GLOBAL_COMPANY` for a goal every company sees. */
  company: number;
  type: GoalType;
  /** Tile / industry / town / company / story-page id, by `type`. */
  dst: number;
  text: string;
  progress: string;
  completed: boolean;
}

/** `StoryPageElementType` (story_base.h:31-40). */
export enum StoryElementType {
  Text = 0, Location, Goal, ButtonPush, ButtonTile, ButtonVehicle,
}
export const SPET_END = 6;

export interface StoryElement {
  id: number;
  page: number;
  type: StoryElementType;
  text: string;
  /** Tile for Location/ButtonTile, goal id for Goal, vehicle for ButtonVehicle. */
  reference: number;
}

/** `StoryPage` (story_base.h:167-180). */
export interface StoryPage {
  id: number;
  /**
   * Increases with every page created: the display order is *creation* order,
   * not id order, so a page removed and recreated moves to the end.
   */
  sortValue: number;
  date: number;
  company: number;
  title: string;
}

/** A clickable row target (`league_base.h`, `IsValidLink`). */
export interface LeagueLink {
  type: GoalType;
  target: number;
}

/** `LeagueTable` (league_base.h:66-70). */
export interface LeagueTable {
  id: number;
  title: string;
  header: string;
  footer: string;
}

/** `LeagueTableElement` (league_base.h:32-46). */
export interface LeagueElement {
  id: number;
  table: number;
  /** Sorted on this, **higher first** — the only ordering rule. */
  rating: number;
  /** Colour-blob company, or `GLOBAL_COMPANY` for none. */
  company: number;
  text: string;
  /** Display-only: a script may show "£1.2M" while sorting on the raw number. */
  score: string;
  link: LeagueLink | null;
}

/** An open goal question (`goal.cpp:243-285`). */
export interface GoalQuestion {
  /** The script's own handle — the answer is routed back by it. */
  uniqueId: number;
  company: number;
  kind: GoalQuestionKind;
  /** One bit per available button; at least one must be set. */
  buttonMask: number;
  text: string;
}

/** How a destination is validated — the caller knows what exists. */
export interface DestinationChecker {
  tileExists?(tile: number): boolean;
  industryExists?(id: number): boolean;
  townExists?(id: number): boolean;
  companyExists?(id: number): boolean;
  storyPageExists?(id: number): boolean;
}

/**
 * `IsValidGoalDestination` (goal.cpp:40-58). A goal pointing at a demolished
 * industry is refused rather than left dangling, which is why the check runs on
 * create *and* on every `SetGoalDestination`.
 */
export function isValidGoalDestination(
  type: GoalType, dst: number, check: DestinationChecker,
): boolean {
  switch (type) {
    case GoalType.None: return true;
    case GoalType.Tile: return check.tileExists?.(dst) ?? true;
    case GoalType.Industry: return check.industryExists?.(dst) ?? true;
    case GoalType.Town: return check.townExists?.(dst) ?? true;
    case GoalType.Company: return check.companyExists?.(dst) ?? true;
    case GoalType.StoryPage: return check.storyPageExists?.(dst) ?? true;
    default: return false;
  }
}

/** Buttons a mask offers, low bit first. */
export function questionButtons(mask: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < GOAL_QUESTION_BUTTON_COUNT; i++) {
    if ((mask & (1 << i)) !== 0) out.push(i);
  }
  return out;
}

/**
 * The host. Three pools with their own allocators; every listing is in
 * ascending id (or `sortValue`) order, so nothing depends on Map insertion.
 */
export class GameScriptHost {
  readonly goals = new Map<number, Goal>();
  readonly pages = new Map<number, StoryPage>();
  readonly elements = new Map<number, StoryElement>();
  readonly tables = new Map<number, LeagueTable>();
  readonly leagueElements = new Map<number, LeagueElement>();
  /** Open questions, by `uniqueId`. */
  readonly questions = new Map<number, GoalQuestion>();
  /**
   * The most recent story-button press. Upstream hands this to the script as an
   * event; with no script language yet it is recorded so a host can read it.
   */
  lastButtonPress: { element: number; reference: number } | null = null;

  private nextGoal = 1;
  private nextPage = 1;
  private nextElement = 1;
  private nextTable = 1;
  private nextLeagueElement = 1;
  private nextSortValue = 1;

  /** True while nothing has been posted — the hash and save skip the host then. */
  get isEmpty(): boolean {
    return this.goals.size === 0 && this.pages.size === 0 && this.tables.size === 0
      && this.questions.size === 0;
  }

  /* ------------------------------------------------------------- goals */

  /** `CmdCreateGoal` (goal.cpp:60-107). */
  createGoal(
    company: number, type: GoalType, dst: number, text: string,
    check: DestinationChecker = {},
  ): Goal | null {
    if (text === '') return null;
    if (!isValidGoalDestination(type, dst, check)) return null;
    const goal: Goal = {
      id: this.nextGoal++, company, type, dst, text, progress: '', completed: false,
    };
    this.goals.set(goal.id, goal);
    return goal;
  }

  /** `CmdRemoveGoal` (:109-136). */
  removeGoal(id: number): boolean {
    return this.goals.delete(id);
  }

  /** `CmdSetGoalDestination` (:138-158) — revalidated, as upstream does. */
  setGoalDestination(
    id: number, type: GoalType, dst: number, check: DestinationChecker = {},
  ): boolean {
    const g = this.goals.get(id);
    if (!g) return false;
    if (!isValidGoalDestination(type, dst, check)) return false;
    g.type = type;
    g.dst = dst;
    return true;
  }

  /** `CmdSetGoalText` (:160-185). */
  setGoalText(id: number, text: string): boolean {
    const g = this.goals.get(id);
    if (!g || text === '') return false;
    g.text = text;
    return true;
  }

  /** `CmdSetGoalProgress` (:187-211) — an empty string clears the progress line. */
  setGoalProgress(id: number, text: string): boolean {
    const g = this.goals.get(id);
    if (!g) return false;
    g.progress = text;
    return true;
  }

  /** `CmdSetGoalCompleted` (:213-241). */
  setGoalCompleted(id: number, completed: boolean): boolean {
    const g = this.goals.get(id);
    if (!g) return false;
    g.completed = completed;
    return true;
  }

  /** Goals visible to `company`: its own plus every global one. */
  goalsFor(company: number): Goal[] {
    return this.allGoals().filter((g) => g.company === GLOBAL_COMPANY || g.company === company);
  }

  allGoals(): Goal[] {
    return [...this.goals.keys()].sort((a, b) => a - b).map((id) => this.goals.get(id)!);
  }

  /* --------------------------------------------------------- questions */

  /**
   * `CmdGoalQuestion` (:243-285). A question with **no** buttons could never be
   * dismissed, so an empty mask is refused.
   */
  askQuestion(
    uniqueId: number, company: number, kind: GoalQuestionKind, buttonMask: number, text: string,
  ): GoalQuestion | null {
    if (text === '') return null;
    if (kind < 0 || kind >= GQT_END) return null;
    const mask = buttonMask & ((1 << GOAL_QUESTION_BUTTON_COUNT) - 1);
    if (mask === 0) return null;
    const q: GoalQuestion = { uniqueId, company, kind, buttonMask: mask, text };
    this.questions.set(uniqueId, q);
    return q;
  }

  /**
   * `CmdGoalQuestionAnswer` (:287-320). The button must be one the mask
   * actually offered — a script cannot be told a button it never showed.
   */
  answerQuestion(uniqueId: number, button: number): boolean {
    const q = this.questions.get(uniqueId);
    if (!q) return false;
    if (button < 0 || button >= GOAL_QUESTION_BUTTON_COUNT) return false;
    if ((q.buttonMask & (1 << button)) === 0) return false;
    this.questions.delete(uniqueId);
    return true;
  }

  /* -------------------------------------------------------- story book */

  /** `CmdCreateStoryPage` (story.cpp:200-250). */
  createPage(company: number, date: number, title: string): StoryPage {
    const page: StoryPage = {
      id: this.nextPage++, sortValue: this.nextSortValue++, date, company, title,
    };
    this.pages.set(page.id, page);
    return page;
  }

  removePage(id: number): boolean {
    if (!this.pages.delete(id)) return false;
    // Elements are pool-wide, so a removed page's own must go with it.
    for (const [eid, e] of [...this.elements]) {
      if (e.page === id) this.elements.delete(eid);
    }
    return true;
  }

  setPageTitle(id: number, title: string): boolean {
    const p = this.pages.get(id);
    if (!p) return false;
    p.title = title;
    return true;
  }

  setPageDate(id: number, date: number): boolean {
    const p = this.pages.get(id);
    if (!p) return false;
    p.date = date;
    return true;
  }

  /** `CmdCreateStoryPageElement` (story.cpp:252-294). */
  addElement(
    page: number, type: StoryElementType, reference: number, text: string,
  ): StoryElement | null {
    if (!this.pages.has(page)) return null;
    if (type < 0 || type >= SPET_END) return null;
    // A text element with no text, or a goal element pointing nowhere, is
    // meaningless — upstream validates each type's payload.
    if (type === StoryElementType.Text && text === '') return null;
    if (type === StoryElementType.Goal && !this.goals.has(reference)) return null;
    const el: StoryElement = { id: this.nextElement++, page, type, reference, text };
    this.elements.set(el.id, el);
    return el;
  }

  /** `CmdUpdateStoryPageElement` (:296-320). The type may not change. */
  updateElement(id: number, reference: number, text: string): boolean {
    const el = this.elements.get(id);
    if (!el) return false;
    if (el.type === StoryElementType.Goal && !this.goals.has(reference)) return false;
    el.reference = reference;
    el.text = text;
    return true;
  }

  removeElement(id: number): boolean {
    return this.elements.delete(id);
  }

  /** Pages in **creation** order, which is what `sortValue` records. */
  pagesFor(company: number): StoryPage[] {
    return [...this.pages.values()]
      .filter((p) => p.company === GLOBAL_COMPANY || p.company === company)
      .sort((a, b) => a.sortValue - b.sortValue);
  }

  elementsOf(page: number): StoryElement[] {
    return [...this.elements.keys()].sort((a, b) => a - b)
      .map((id) => this.elements.get(id)!)
      .filter((e) => e.page === page);
  }

  /* ------------------------------------------------------ league tables */

  /** `CmdCreateLeagueTable` (league_cmd.cpp:40-70). */
  createTable(title: string, header: string, footer: string): LeagueTable | null {
    if (title === '') return null;
    const t: LeagueTable = { id: this.nextTable++, title, header, footer };
    this.tables.set(t.id, t);
    return t;
  }

  /** `CmdCreateLeagueTableElement` (:72-107). */
  addLeagueElement(
    table: number, rating: number, company: number, text: string, score: string,
    link: LeagueLink | null = null,
  ): LeagueElement | null {
    if (!this.tables.has(table)) return null;
    if (text === '') return null;
    const el: LeagueElement = {
      id: this.nextLeagueElement++, table, rating, company, text, score, link,
    };
    this.leagueElements.set(el.id, el);
    return el;
  }

  /** `CmdUpdateLeagueTableElementData` (:109-133) — text, company and link. */
  updateLeagueElementData(
    id: number, company: number, text: string, link: LeagueLink | null,
  ): boolean {
    const el = this.leagueElements.get(id);
    if (!el || text === '') return false;
    el.company = company;
    el.text = text;
    el.link = link;
    return true;
  }

  /**
   * `CmdUpdateLeagueTableElementScore` (:135-153) — the rating and its display
   * string. A script updating a scoreboard monthly touches only this.
   */
  updateLeagueElementScore(id: number, rating: number, score: string): boolean {
    const el = this.leagueElements.get(id);
    if (!el) return false;
    el.rating = rating;
    el.score = score;
    return true;
  }

  removeLeagueElement(id: number): boolean {
    return this.leagueElements.delete(id);
  }

  removeTable(id: number): boolean {
    if (!this.tables.delete(id)) return false;
    for (const [eid, e] of [...this.leagueElements]) {
      if (e.table === id) this.leagueElements.delete(eid);
    }
    return true;
  }

  /** A table's rows, **highest rating first**; ties fall to id for determinism. */
  leagueRows(table: number): LeagueElement[] {
    return [...this.leagueElements.values()]
      .filter((e) => e.table === table)
      .sort((a, b) => (b.rating - a.rating) || (a.id - b.id));
  }

  allTables(): LeagueTable[] {
    return [...this.tables.keys()].sort((a, b) => a - b).map((id) => this.tables.get(id)!);
  }

  /* ------------------------------------------------------- persistence */

  serialize(): GsHostState {
    return {
      goals: this.allGoals(),
      pages: [...this.pages.values()].sort((a, b) => a.id - b.id),
      elements: [...this.elements.values()].sort((a, b) => a.id - b.id),
      tables: this.allTables(),
      leagueElements: [...this.leagueElements.values()].sort((a, b) => a.id - b.id),
      questions: [...this.questions.values()].sort((a, b) => a.uniqueId - b.uniqueId),
      next: {
        goal: this.nextGoal, page: this.nextPage, element: this.nextElement,
        table: this.nextTable, leagueElement: this.nextLeagueElement,
        sortValue: this.nextSortValue,
      },
    };
  }

  restore(s: GsHostState): void {
    this.goals.clear(); this.pages.clear(); this.elements.clear();
    this.tables.clear(); this.leagueElements.clear(); this.questions.clear();
    for (const g of s.goals) this.goals.set(g.id, { ...g });
    for (const p of s.pages) this.pages.set(p.id, { ...p });
    for (const e of s.elements) this.elements.set(e.id, { ...e });
    for (const t of s.tables) this.tables.set(t.id, { ...t });
    for (const e of s.leagueElements) this.leagueElements.set(e.id, { ...e });
    for (const q of s.questions) this.questions.set(q.uniqueId, { ...q });
    this.nextGoal = s.next.goal;
    this.nextPage = s.next.page;
    this.nextElement = s.next.element;
    this.nextTable = s.next.table;
    this.nextLeagueElement = s.next.leagueElement;
    this.nextSortValue = s.next.sortValue;
  }
}

export interface GsHostState {
  goals: Goal[];
  pages: StoryPage[];
  elements: StoryElement[];
  tables: LeagueTable[];
  leagueElements: LeagueElement[];
  questions: GoalQuestion[];
  next: {
    goal: number; page: number; element: number;
    table: number; leagueElement: number; sortValue: number;
  };
}
