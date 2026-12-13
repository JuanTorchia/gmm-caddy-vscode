import { commands, env, ExtensionContext, QuickPickItem, Uri, window, workspace } from 'vscode';
import {
  applyAnswer,
  DISCUSSIONS_URL,
  INITIAL_RATING_PROMPT_STATE,
  NEW_ISSUE_URL,
  RatingPromptAnswer,
  RatingPromptState,
  recordUse,
  REPOSITORY_URL,
  reviewUrl,
  shouldPrompt,
} from './ratingPrompt';

export const STAR_OR_REPORT_COMMAND = 'caddy.starOrReportIssue';

const STATE_KEY = 'caddy.ratingPrompt';
const RATE_ACTION = 'Rate';
const STAR_ACTION = 'Star on GitHub';
const LATER_ACTION = 'Later';
const NEVER_ACTION = "Don't ask again";

const ANSWERS: Readonly<Record<string, RatingPromptAnswer>> = {
  [RATE_ACTION]: 'rate',
  [STAR_ACTION]: 'star',
  [LATER_ACTION]: 'later',
  [NEVER_ACTION]: 'never',
};

/** Called after the language server validated a Caddyfile. */
export type SuccessfulUseListener = () => void;

/**
 * Count days with a validated Caddyfile and, rarely, ask for a rating or a
 * GitHub star. Nothing is sent anywhere: the browser opens only on a click.
 * @param context Extension context whose global state stores the policy.
 * @returns Listener to call after each successful validation.
 */
export function createRatingPrompt(context: ExtensionContext): SuccessfulUseListener {
  const isFirstSession = readState(context).firstUseAt === undefined;
  let promptedThisSession = false;

  const onSuccessfulUse = async (): Promise<void> => {
    const now = new Date();
    const previous = readState(context);
    const state = recordUse(previous, now);
    if (state !== previous) await context.globalState.update(STATE_KEY, state);

    if (!isEnabled() || !shouldPrompt(state, { isFirstSession, promptedThisSession }, now)) return;
    promptedThisSession = true;
    await showPrompt(context);
  };

  return () => {
    onSuccessfulUse().catch(() => undefined);
  };
}

/**
 * Register the command palette entry that leads to the GitHub repository.
 * @param context Extension context that owns the command.
 */
export function registerStarOrReportCommand(context: ExtensionContext): void {
  const items: (QuickPickItem & { url: string })[] = [
    { label: '$(star) Star on GitHub', detail: 'A star helps other Caddy users find the extension.', url: REPOSITORY_URL },
    { label: '$(bug) Report an issue', detail: 'Bug reports, false positives and feature requests.', url: NEW_ISSUE_URL },
    { label: '$(comment-discussion) Ask a question', detail: 'GitHub Discussions.', url: DISCUSSIONS_URL },
  ];
  context.subscriptions.push(
    commands.registerCommand(STAR_OR_REPORT_COMMAND, async () => {
      const picked = await window.showQuickPick(items, { placeHolder: 'Caddyfile (GMM) on GitHub' });
      if (picked) await env.openExternal(Uri.parse(picked.url));
    })
  );
}

async function showPrompt(context: ExtensionContext): Promise<void> {
  const selected = await window.showInformationMessage(
    'Is Caddyfile (GMM) useful to you? A rating or a GitHub star helps other Caddy users find it.',
    RATE_ACTION,
    STAR_ACTION,
    LATER_ACTION,
    NEVER_ACTION
  );
  const answer = selected === undefined ? undefined : ANSWERS[selected];
  await context.globalState.update(STATE_KEY, applyAnswer(readState(context), answer, new Date()));

  if (answer === 'rate') {
    const { publisher, name } = context.extension.packageJSON as { publisher: string; name: string };
    await env.openExternal(Uri.parse(reviewUrl(env.appName, publisher, name)));
  } else if (answer === 'star') {
    await env.openExternal(Uri.parse(REPOSITORY_URL));
  }
}

function readState(context: ExtensionContext): RatingPromptState {
  return context.globalState.get<RatingPromptState>(STATE_KEY, INITIAL_RATING_PROMPT_STATE);
}

function isEnabled(): boolean {
  return workspace.getConfiguration('caddy').get<boolean>('ratingPrompt.enabled', true);
}
