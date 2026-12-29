'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { iconSvg } from '@yuhshi/icons';
import { dayKey, monthOpen, monthsOn, monthWeeks, nearestMonth, YEARS_SHOWN, yearsWith } from '@yuhshi/registers/day-grid';

/**
 * The Console's calendar (rule "day-pick"; owner, 2026-12-29): the same as the app's. Back and Forward go a month at a time;
 * the month and the year at the top open the twelve months and the years to choose from. Never the browser's own date box,
 * which looks and works differently in every browser. `kind`: a day, a day and a time, or a month alone.
 */
type Shown = 'days' | 'months' | 'years';
const icon = (name: 'back' | 'forward' | 'expand' | 'collapse') => ({ __html: iconSvg(name).replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true"').replace(/<title>.*?<\/title>/, '') });
const say = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const pad = (n: number) => String(n).padStart(2, '0');
export const dayHere = (d = new Date()): string => dayKey(d.getFullYear(), d.getMonth(), d.getDate());
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** A chosen day with no time yet: nine in the morning, or the next full hour today. */
const firstTime = (day: string): string => (day === dayHere() ? `${pad(Math.min(new Date().getHours() + 1, 23))}:00` : '09:00');
export const monthWords = (month: string): string => say(`${month}-01`, { month: 'long', year: 'numeric' });

export function DayBox({ id, label, value, onChange, kind = 'day', min = '1900-01-01', max = '2199-12-31', optional = false, invalid, describedBy }: { id: string; label: string; /** YYYY-MM-DD, YYYY-MM-DDTHH:MM or YYYY-MM; empty while nothing is chosen. */ value: string; onChange: (value: string) => void; kind?: 'day' | 'time' | 'month'; min?: string; max?: string; optional?: boolean; invalid?: boolean | undefined; describedBy?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [[y, m], setAt] = useState<[number, number]>([2026, 0]);
  const [view, setView] = useState<Shown>('days');
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const base: Shown = kind === 'month' ? 'months' : 'days';
  const day = kind === 'month' ? (value ? `${value}-01` : '') : value.slice(0, 10);
  const today = dayHere();
  // The keyboard goes on from the chosen one when the calendar opens or turns.
  useEffect(() => {
    if (open) (box.current?.querySelector<HTMLElement>('[data-cell][aria-pressed="true"]') ?? box.current?.querySelector<HTMLElement>('[data-cell]:not(:disabled)'))?.focus();
  }, [open, view]);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const show = () => {
    if (open) return close();
    const [a, b] = (day || (today >= min && today <= max ? today : min)).split('-').map(Number) as [number, number];
    setAt([a, b - 1]);
    setView(base);
    setOpen(true);
  };
  const pick = (d: string) => {
    onChange(kind === 'month' ? d.slice(0, 7) : kind === 'time' ? `${d}T${value.slice(11, 16) || firstTime(d)}` : d);
    close();
  };
  const step = view === 'days' ? 1 : view === 'months' ? 12 : YEARS_SHOWN * 12;
  const goes = (by: number): [number, number] | null => {
    const at = monthsOn(y, m, by * step);
    const can = view === 'years' ? yearsWith(at[0], min, max).length > 0 : view === 'months' ? at[0] >= Number(min.slice(0, 4)) && at[0] <= Number(max.slice(0, 4)) : monthOpen(at[0], at[1], min, max);
    return can ? at : null;
  };
  const go = (by: number) => {
    const at = goes(by);
    if (at) setAt(at);
  };
  const across = view === 'days' ? 7 : view === 'months' ? 3 : 5;
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') return e.preventDefault(), close();
    if (e.key === 'PageUp' || e.key === 'PageDown') return e.preventDefault(), go(e.key === 'PageUp' ? -1 : 1);
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key];
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>('[data-cell]:not(:disabled)') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (!by || at < 0) return;
    e.preventDefault();
    // By its place in the grid, so days that can't be chosen are stepped over without sliding sideways.
    const place = (b: HTMLButtonElement) => Number(b.dataset.cell);
    const want = place(all[at]!) + by;
    (all.find((b) => place(b) === want) ?? all[by > 0 ? at + 1 : at - 1])?.focus();
  };
  const years = yearsWith(y, min, max);
  const cell = (n: number, words: string, said: string, on: boolean, now: boolean, off: boolean, onPick: () => void) => (
    <button key={n} type="button" data-cell={n} aria-label={said} aria-pressed={on} aria-current={now ? 'date' : undefined} disabled={off} onClick={onPick}>{words}</button>
  );
  const names = { days: ['Previous month', 'Next month'], months: ['Previous year', 'Next year'], years: ['Earlier years', 'Later years'] }[view];
  const turn = (to: Shown, words: string, said: string) => (
    <button type="button" className="turn" aria-expanded={view === to} aria-label={said} onClick={() => setView(view === to ? base : to)}>{words}<span dangerouslySetInnerHTML={icon(view === to ? 'collapse' : 'expand')} /></button>
  );
  const words = !day ? (optional ? 'Not chosen' : 'Choose') : kind === 'month' ? monthWords(value) : say(day, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div className="day-box" ref={box} data-open={open}>
      <span className="day-label" id={`${id}-label`}>{label}</span>
      <div className="day-line">
        <button ref={button} id={id} type="button" className="day-field" aria-expanded={open} aria-labelledby={`${id}-label ${id}-words`} aria-invalid={invalid ? true : undefined} aria-describedby={describedBy} onClick={show}>
          <span id={`${id}-words`} data-none={!day}>{words}</span><span dangerouslySetInnerHTML={icon(open ? 'collapse' : 'expand')} />
        </button>
        {kind === 'time' && day ? <input type="time" aria-label={`${label}, time`} value={value.slice(11, 16)} onChange={(e) => e.target.value && onChange(`${day}T${e.target.value}`)} /> : null}
      </div>
      {open ? (
        <div className="day-grid" role="group" aria-label={label} onKeyDown={keys}>
          <div className="day-head">
            <button type="button" className="step" aria-label={names[0]} disabled={!goes(-1)} onClick={() => go(-1)} dangerouslySetInnerHTML={icon('back')} />
            <div aria-live="polite">
              {view === 'days' ? turn('months', say(dayKey(y, m, 1), { month: 'long' }), `Choose a month: ${say(dayKey(y, m, 1), { month: 'long' })}`) : null}
              {turn('years', view === 'years' ? `${years[0]} – ${years.at(-1)}` : String(y), view === 'years' ? 'Choose a year' : `Choose a year: ${y}`)}
            </div>
            <button type="button" className="step" aria-label={names[1]} disabled={!goes(1)} onClick={() => go(1)} dangerouslySetInnerHTML={icon('forward')} />
          </div>
          <div className={`day-cells ${view}`}>
            {view === 'days' ? (
              <>
                {WEEK.map((d) => <span key={d} className="day-name"><abbr title={d}>{d.slice(0, 1)}</abbr></span>)}
                {monthWeeks(y, m, 1).flat().map((d, i) => (d ? cell(i, String(Number(d.slice(8))), say(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), d === day, d === today, d < min || d > max, () => pick(d)) : <span key={i} />))}
              </>
            ) : view === 'months' ? (
              Array.from({ length: 12 }, (_, i) => {
                const first = dayKey(y, i, 1);
                return cell(i, say(first, { month: 'short' }), say(first, { month: 'long', year: 'numeric' }), kind === 'month' ? first === day : i === m, first.slice(0, 7) === today.slice(0, 7), !monthOpen(y, i, min, max), () => {
                  if (kind === 'month') return pick(first);
                  setAt([y, i]);
                  setView('days');
                });
              })
            ) : years.map((n, i) => cell(i, String(n), String(n), n === y, n === Number(today.slice(0, 4)), false, () => { setAt(nearestMonth(n, m, min, max)); setView(base); }))}
          </div>
          {optional && day ? <button type="button" className="button quiet" onClick={() => { onChange(''); close(); }}>Clear</button> : null}
        </div>
      ) : null}
    </div>
  );
}
