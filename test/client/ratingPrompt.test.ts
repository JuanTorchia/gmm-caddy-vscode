import {
  applyAnswer,
  INITIAL_RATING_PROMPT_STATE,
  isMicrosoftVsCode,
  MAX_PROMPTS,
  RatingPromptSession,
  RatingPromptState,
  recordUse,
  reviewUrl,
  shouldPrompt,
} from '../../client/src/ratingPrompt';

const START = new Date(2026, 0, 1, 10, 0, 0);
const LATER_SESSION: RatingPromptSession = { isFirstSession: false, promptedThisSession: false };

function daysAfter(days: number, hours = 0): Date {
  const date = new Date(START);
  date.setDate(date.getDate() + days);
  date.setHours(date.getHours() + hours);
  return date;
}

function stateWithUseDays(days: readonly number[]): RatingPromptState {
  return days.reduce((state, day) => recordUse(state, daysAfter(day)), INITIAL_RATING_PROMPT_STATE);
}

const ELIGIBLE = stateWithUseDays([0, 1, 2, 3, 4]);

describe('rating prompt use recording', () => {
  it('records the first use time and counts the first day', () => {
    const state = recordUse(INITIAL_RATING_PROMPT_STATE, START);
    expect(state.firstUseAt).toBe(START.getTime());
    expect(state.useDays).toBe(1);
  });

  it('counts each calendar day once and returns the same state on a repeat', () => {
    const first = recordUse(INITIAL_RATING_PROMPT_STATE, START);
    expect(recordUse(first, daysAfter(0, 5))).toBe(first);
    expect(recordUse(first, daysAfter(1)).useDays).toBe(2);
  });

  it('keeps the original first use time', () => {
    expect(stateWithUseDays([0, 3]).firstUseAt).toBe(START.getTime());
  });
});

describe('rating prompt policy', () => {
  it('prompts after 5 use days and 14 days since the first use', () => {
    expect(shouldPrompt(ELIGIBLE, LATER_SESSION, daysAfter(14))).toBe(true);
  });

  it('waits for 14 days since the first use', () => {
    expect(shouldPrompt(ELIGIBLE, LATER_SESSION, daysAfter(13))).toBe(false);
  });

  it('waits for 5 distinct use days', () => {
    expect(shouldPrompt(stateWithUseDays([0, 1, 2, 3]), LATER_SESSION, daysAfter(30))).toBe(false);
  });

  it('never prompts without a recorded use', () => {
    expect(shouldPrompt(INITIAL_RATING_PROMPT_STATE, LATER_SESSION, daysAfter(30))).toBe(false);
  });

  it('never prompts in the first session', () => {
    expect(shouldPrompt(ELIGIBLE, { isFirstSession: true, promptedThisSession: false }, daysAfter(14))).toBe(false);
  });

  it('prompts at most once per session', () => {
    expect(shouldPrompt(ELIGIBLE, { isFirstSession: false, promptedThisSession: true }, daysAfter(14))).toBe(false);
  });

  it('postpones for 30 days after "Later" or a dismissal', () => {
    for (const answer of ['later', undefined] as const) {
      const snoozed = applyAnswer(ELIGIBLE, answer, daysAfter(14));
      expect(shouldPrompt(snoozed, LATER_SESSION, daysAfter(43))).toBe(false);
      expect(shouldPrompt(snoozed, LATER_SESSION, daysAfter(44))).toBe(true);
    }
  });

  it.each(['rate', 'star', 'never'] as const)('stops for good after "%s"', (answer) => {
    const state = applyAnswer(ELIGIBLE, answer, daysAfter(14));
    expect(state.done).toBe(true);
    expect(shouldPrompt(state, LATER_SESSION, daysAfter(400))).toBe(false);
  });

  it(`shows the prompt at most ${MAX_PROMPTS} times`, () => {
    let state = ELIGIBLE;
    for (let i = 0; i < MAX_PROMPTS; i++) state = applyAnswer(state, 'later', daysAfter(14));
    expect(shouldPrompt(state, LATER_SESSION, daysAfter(400))).toBe(false);
  });
});

describe('rating prompt review link', () => {
  it('detects Microsoft VS Code builds', () => {
    expect(isMicrosoftVsCode('Visual Studio Code')).toBe(true);
    expect(isMicrosoftVsCode('Visual Studio Code - Insiders')).toBe(true);
    expect(isMicrosoftVsCode('VSCodium')).toBe(false);
    expect(isMicrosoftVsCode('Cursor')).toBe(false);
  });

  it('rates on the VS Code Marketplace in VS Code and on Open VSX elsewhere', () => {
    expect(reviewUrl('Visual Studio Code', 'gmm', 'gmm-caddy-vscode')).toBe(
      'https://marketplace.visualstudio.com/items?itemName=gmm.gmm-caddy-vscode&ssr=false#review-details'
    );
    expect(reviewUrl('VSCodium', 'gmm', 'gmm-caddy-vscode')).toBe('https://open-vsx.org/extension/gmm/gmm-caddy-vscode/reviews');
  });
});
