/**
 * Game-script commands (P3, spec 63) — the goal / story / league surface a
 * script (or, for now, the console and the QA harness) drives.
 *
 * These are the commands upstream marks GS-only: `goal.cpp:60-320`,
 * `story.cpp:200-460`, `league_cmd.cpp:40-170`. They go through the command
 * stream like any other, so a scripted game replays.
 */

import { registerCommand } from '../command';
import {
  GoalType, GoalQuestionKind, StoryElementType, GLOBAL_COMPANY,
  type DestinationChecker, type LeagueLink,
} from '../gs_host';
import { startTutorial, stopTutorial } from '../scripts/tutorial';
import { tutorialWorld } from '../scripts/tutorial_world';
import type { GameState } from '../state';

/** What a goal destination may point at, checked against the live world. */
function checker(state: GameState): DestinationChecker {
  return {
    tileExists: (t) => t >= 0 && t < state.map.size,
    industryExists: (id) => state.industryManager.industries.has(id),
    townExists: (id) => state.townManager.towns.has(id),
    companyExists: (id) => !state.companiesEnabled || state.companies.get(id) !== null,
    storyPageExists: (id) => state.gs.pages.has(id),
  };
}

const num = (v: unknown, d = 0): number => (v === undefined ? d : Number(v) | 0);
const str = (v: unknown, d = ''): string => (v === undefined ? d : String(v));

export function registerGsCommands(): void {
  // ---- goals ----

  // gs_create_goal {company, type, dst, text}
  registerCommand('gs_create_goal', (state, cmd) => {
    state.gs.createGoal(
      num(cmd.payload['company'], GLOBAL_COMPANY),
      num(cmd.payload['type']) as GoalType,
      num(cmd.payload['dst']),
      str(cmd.payload['text']),
      checker(state),
    );
  });

  registerCommand('gs_remove_goal', (state, cmd) => {
    state.gs.removeGoal(num(cmd.payload['goal']));
  });

  registerCommand('gs_set_goal_destination', (state, cmd) => {
    state.gs.setGoalDestination(
      num(cmd.payload['goal']),
      num(cmd.payload['type']) as GoalType,
      num(cmd.payload['dst']),
      checker(state),
    );
  });

  registerCommand('gs_set_goal_text', (state, cmd) => {
    state.gs.setGoalText(num(cmd.payload['goal']), str(cmd.payload['text']));
  });

  registerCommand('gs_set_goal_progress', (state, cmd) => {
    state.gs.setGoalProgress(num(cmd.payload['goal']), str(cmd.payload['text']));
  });

  registerCommand('gs_set_goal_completed', (state, cmd) => {
    state.gs.setGoalCompleted(num(cmd.payload['goal']), num(cmd.payload['completed']) === 1);
  });

  // ---- questions ----

  // gs_goal_question {id, company, kind, buttons, text}
  registerCommand('gs_goal_question', (state, cmd) => {
    state.gs.askQuestion(
      num(cmd.payload['id']),
      num(cmd.payload['company'], GLOBAL_COMPANY),
      num(cmd.payload['kind']) as GoalQuestionKind,
      num(cmd.payload['buttons']),
      str(cmd.payload['text']),
    );
  });

  registerCommand('gs_goal_answer', (state, cmd) => {
    state.gs.answerQuestion(num(cmd.payload['id']), num(cmd.payload['button']));
  });

  // ---- story book ----

  // gs_create_page {company, date, title}
  registerCommand('gs_create_page', (state, cmd) => {
    state.gs.createPage(
      num(cmd.payload['company'], GLOBAL_COMPANY),
      // A page dates itself to now unless the script says otherwise.
      cmd.payload['date'] === undefined ? state.economy.year : num(cmd.payload['date']),
      str(cmd.payload['title']),
    );
  });

  registerCommand('gs_remove_page', (state, cmd) => {
    state.gs.removePage(num(cmd.payload['page']));
  });

  registerCommand('gs_set_page_title', (state, cmd) => {
    state.gs.setPageTitle(num(cmd.payload['page']), str(cmd.payload['title']));
  });

  registerCommand('gs_set_page_date', (state, cmd) => {
    state.gs.setPageDate(num(cmd.payload['page']), num(cmd.payload['date']));
  });

  // gs_add_element {page, type, reference, text}
  registerCommand('gs_add_element', (state, cmd) => {
    state.gs.addElement(
      num(cmd.payload['page']),
      num(cmd.payload['type']) as StoryElementType,
      num(cmd.payload['reference']),
      str(cmd.payload['text']),
    );
  });

  registerCommand('gs_update_element', (state, cmd) => {
    state.gs.updateElement(
      num(cmd.payload['element']), num(cmd.payload['reference']), str(cmd.payload['text']),
    );
  });

  registerCommand('gs_remove_element', (state, cmd) => {
    state.gs.removeElement(num(cmd.payload['element']));
  });

  /**
   * `CmdStoryPageButton` (story.cpp:438-460). Upstream routes the press to the
   * script as an event; with no script host language yet (spec 63 §6) the
   * command validates the press and is otherwise inert — but it is a command,
   * so a scripted game still replays the player's clicks.
   */
  registerCommand('gs_story_button', (state, cmd) => {
    const el = state.gs.elements.get(num(cmd.payload['element']));
    if (!el) return;
    if (el.type !== StoryElementType.ButtonPush
      && el.type !== StoryElementType.ButtonTile
      && el.type !== StoryElementType.ButtonVehicle) return;
    state.gs.lastButtonPress = { element: el.id, reference: num(cmd.payload['reference'], el.reference) };
  });

  // ---- P4: the built-in tutorial ----

  /**
   * `tutorial {on}` — start or stop the built-in tutorial (spec 64 §6).
   * Starting posts step 1's goal and the story page; stopping removes both,
   * leaving no residue.
   */
  registerCommand('tutorial', (state, cmd) => {
    const on = num(cmd.payload['on'], 1) === 1;
    if (on === state.tutorialEnabled) return;
    if (on) {
      state.tutorial = startTutorial(state.gs, tutorialWorld(state));
      state.tutorialEnabled = true;
    } else {
      stopTutorial(state.gs, state.tutorial);
      state.tutorialEnabled = false;
    }
  });

  // ---- league tables ----

  // gs_create_table {title, header, footer}
  registerCommand('gs_create_table', (state, cmd) => {
    state.gs.createTable(
      str(cmd.payload['title']), str(cmd.payload['header']), str(cmd.payload['footer']),
    );
  });

  registerCommand('gs_remove_table', (state, cmd) => {
    state.gs.removeTable(num(cmd.payload['table']));
  });

  /** A link is optional; a type of None means "no link". */
  const linkOf = (p: Record<string, unknown>): LeagueLink | null => {
    const type = num(p['linkType']) as GoalType;
    if (type === GoalType.None) return null;
    return { type, target: num(p['linkTarget']) };
  };

  // gs_add_league_element {table, rating, company, text, score, linkType, linkTarget}
  registerCommand('gs_add_league_element', (state, cmd) => {
    state.gs.addLeagueElement(
      num(cmd.payload['table']),
      num(cmd.payload['rating']),
      num(cmd.payload['company'], GLOBAL_COMPANY),
      str(cmd.payload['text']),
      str(cmd.payload['score']),
      linkOf(cmd.payload),
    );
  });

  registerCommand('gs_update_league_data', (state, cmd) => {
    state.gs.updateLeagueElementData(
      num(cmd.payload['element']),
      num(cmd.payload['company'], GLOBAL_COMPANY),
      str(cmd.payload['text']),
      linkOf(cmd.payload),
    );
  });

  registerCommand('gs_update_league_score', (state, cmd) => {
    state.gs.updateLeagueElementScore(
      num(cmd.payload['element']), num(cmd.payload['rating']), str(cmd.payload['score']),
    );
  });

  registerCommand('gs_remove_league_element', (state, cmd) => {
    state.gs.removeLeagueElement(num(cmd.payload['element']));
  });
}
