// T261 (FR-219): the chat's text size: the design's until one is chosen, kept on the phone, applied at once.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { tokens } from '../../../design/tokens';

const mockKept = new Map<string, string>();
let mockBroken = false;
const mockBreak = () => {
  if (mockBroken) throw new Error('no store');
};
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  getItem: (key: string) => {
    mockBreak();
    return mockKept.get(key) ?? null;
  },
  setItem: (key: string, value: string) => {
    mockBreak();
    mockKept.set(key, value);
  },
}));

/** The module as the app loads it at its start. */
function start() {
  let loaded: typeof import('./text-size') | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<typeof import('./text-size')>('./text-size');
  });
  if (loaded === undefined) throw new Error('not loaded');
  return loaded;
}

beforeEach(() => {
  mockKept.clear();
  mockBroken = false;
});

describe("the chat's text size", () => {
  it('is medium at first, and the choice is there at the next start', () => {
    const first = start();
    expect(first.getChatTextSize()).toBe('medium');
    first.chooseChatTextSize('large');
    expect(first.getChatTextSize()).toBe('large');
    expect(start().getChatTextSize()).toBe('large');
  });

  it('is medium when what is kept is unknown or the store cannot be read', () => {
    mockKept.set('ijazah.choice.chat-text-size', 'huge');
    expect(start().getChatTextSize()).toBe('medium');
    mockBroken = true;
    expect(start().getChatTextSize()).toBe('medium');
  });

  it('still applies a choice that cannot be kept', () => {
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loaded = start();
    mockBroken = true;
    loaded.chooseChatTextSize('small');
    expect(loaded.getChatTextSize()).toBe('small');
    expect(warned).toHaveBeenCalledTimes(1);
    warned.mockRestore();
  });

  it("draws small under the design's size and large over it", () => {
    const { CHAT_TEXT_STEP } = start();
    const size = (step: keyof typeof tokens.text) => tokens.text[step].size;
    expect(size(CHAT_TEXT_STEP.small)).toBeLessThan(size(CHAT_TEXT_STEP.medium));
    expect(size(CHAT_TEXT_STEP.large)).toBeGreaterThan(size(CHAT_TEXT_STEP.medium));
  });
});
