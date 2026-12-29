/** Rule "yuhlearn" (registers/learn.v1.json): YuhSteps, courses, what counts as finished and when stars show. */
import { describe, expect, it } from 'vitest';
import { addWatched, cleanChapters, clockOf, courseReady, learn, secondsFrom, shownAverage, stepAt, stepProblem, stepsFinished, stepsFor, stepsMost } from '../src/learn';

describe('YuhLearn', () => {
  it('keeps under 10 minutes as one YuhLesson and splits longer ones into YuhSteps of at least 5 minutes', () => {
    expect(stepsFor(599)).toEqual([{ title: null, from: 0, to: 599 }]);
    expect(stepsFor(600).map((s) => s.to)).toEqual([300, 600]);
    expect(stepsFor(899)).toHaveLength(2);
    expect(stepsFor(900)).toHaveLength(3);
    expect(stepsMost(1800)).toBe(6);
    for (const n of [600, 777, 1000, 1234, 1799.6]) {
      const steps = stepsFor(n);
      expect(stepProblem(steps, n), String(n)).toBeNull();
    }
  });
  it('lets a teacher move the cuts, never under 5 minutes, never leaving a gap', () => {
    expect(stepProblem([{ from: 0, to: 420 }, { from: 420, to: 800 }], 800)).toBeNull();
    expect(stepProblem([{ from: 0, to: 200 }, { from: 200, to: 800 }], 800)).toBe('short');
    expect(stepProblem([{ from: 0, to: 400 }, { from: 410, to: 800 }], 800)).toBe('order');
    expect(stepProblem([{ from: 0, to: 400 }], 800)).toBe('ends');
    expect(stepProblem([{ from: 0, to: 800 }], 800)).toBe('one');
    expect(stepProblem([{ from: 0, to: 250 }, { from: 250, to: 500 }], 500)).toBe('one');
    expect([0, 419, 420, 900].map((s) => stepAt([{ from: 0, to: 420 }, { from: 420, to: 800 }], s))).toEqual([0, 0, 1, 1]);
  });
  it('finishes a YuhStep only when 90% of it was really watched', () => {
    const steps = stepsFor(600);
    let w = addWatched([], 0, 100);
    w = addWatched(w, 100.5, 250);
    expect(w).toEqual([[0, 250]]);
    expect(stepsFinished(w, steps)).toEqual([]);
    // Skipping to the end finishes nothing.
    expect(stepsFinished(addWatched([], 590, 600), steps)).toEqual([]);
    w = addWatched(w, 240, 275);
    expect(stepsFinished(w, steps)).toEqual([0]);
    expect(stepsFinished(addWatched(w, 275, 600), steps)).toEqual([0, 1]);
  });
  it('shows the average once 5 people have rated', () => {
    expect(shownAverage([5, 5, 5, 5])).toBeNull();
    expect(shownAverage([5, 4, 4, 5, 4])).toBe(4.4);
  });
  it('makes a YuhShi Course from 3 or more YuhLessons of 5 minutes or more', () => {
    expect(courseReady([400, 400])).toBe('few');
    expect(courseReady([400, 400, 299])).toBe('short');
    expect(courseReady([300, 400, 500])).toBeNull();
  });
  it('reads chapter times and keeps chapters in order', () => {
    expect(secondsFrom('4:05')).toBe(245);
    expect(secondsFrom('1:00:00')).toBe(3600);
    expect(secondsFrom('4:5')).toBeNull();
    expect(clockOf(245)).toBe('4:05');
    expect(cleanChapters([{ title: 'Later', at: 90 }, { title: ' First ', at: 0 }], 200)).toEqual([{ title: 'First', at: 0 }, { title: 'Later', at: 90 }]);
    expect(cleanChapters([{ title: 'A', at: 0 }, { title: 'B', at: 5 }], 200)).toBeNull();
    expect(cleanChapters([{ title: 'A', at: 200 }], 200)).toBeNull();
  });
  it('has no streaks, counts or leaderboards', () => {
    expect(learn.never).toEqual(expect.arrayContaining(['streaks', 'leaderboards', 'public learner counts']));
    expect(learn.course.paid.approvals).toBe(2);
  });
});
