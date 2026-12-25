import { configure, getConfig } from '@testing-library/react';

// Screens load in parts (lazy chunks, the outbox, the sample server). On a busy machine running every package's tests at
// once, a screen could take more than Testing Library's 1 second to appear (seen 2026-12-18: YuhEvents and YuhWallet
// found nothing in a full run, then passed alone). Waiting up to 5 seconds keeps the checks about behaviour, not load.
configure({ asyncUtilTimeout: 5000 });

// A tap comes after the screen has settled, as a person's does. React attaches a button's newest action just after it is
// drawn (setImmediate in Node), while Testing Library lets go after a timer of 0, and on a busy machine the timer can win:
// the tap then met the button as it was before and was lost (seen 2026-12-25: a notice's Pause, a new username).
const drawn = getConfig().asyncWrapper;
const settled = () => new Promise<void>((done) => setImmediate(() => setImmediate(done)));
configure({
  asyncWrapper: async (wait) => {
    const answer = await drawn(wait);
    await settled();
    return answer;
  },
});
