import { configure, getConfig } from '@testing-library/react';

// Screens load in parts, and a test file that opens one first waits while its code is prepared. On a busy machine, with
// every package's tests at once, that alone took more than 5 seconds: the screen said it was loading and the test gave up
// (measured 2026-12-25: always the first opening, never a later one). A wait ends the moment the thing is there, so a long
// limit costs nothing and keeps the checks about behaviour, not load.
configure({ asyncUtilTimeout: 20000 });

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
