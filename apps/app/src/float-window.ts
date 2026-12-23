/**
 * The floating player's own window on computers (owner, 2026-12-23; registers/video.v1.json floating.overOtherApps):
 * Chrome and Edge can open a small always-on-top window that a page draws itself (Document Picture-in-Picture). YuhShi
 * puts the video there with its own buttons: the title, Captions, Back to YuhShi, Close, back 10, previous, play or
 * pause, next, forward 10, the line and the time. Where the browser has no such window, or refuses it, this returns
 * false and the in-app window is used instead (rule "every-device": never one engine only).
 */
import { cinemaDark, fusion, neutral, parts, typeScale } from '@yuhshi/tokens';
import { sparkSvg } from '@yuhshi/ui';
import { captionTrackFor, cueAt } from '@yuhshi/registers/video';
import type { Mini } from './mini-player';

type Words = { back: string; close: string; previous: string; next: string; play: string; pause: string; back10: string; fwd10: string; captions: string };
type PipHost = { documentPictureInPicture?: { requestWindow: (o: { width: number; height: number }) => Promise<Window> } };

export const hasFloatWindow = (): boolean => typeof window !== 'undefined' && Boolean((window as unknown as PipHost).documentPictureInPicture);
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

export async function openFloatWindow(m: Mini, o: { apiBase: string; words: Words; rtl: boolean; /** Captions as the person has them: their language, or the video's own words; null when they are off. */ captions: { lang: string; original: boolean } | null; onBack: (at: number) => void; onClosed: (at: number) => void }): Promise<boolean> {
  const host = (window as unknown as PipHost).documentPictureInPicture;
  if (!host) return false;
  let win: Window;
  try {
    const width = m.aspect >= 1 ? 480 : 300;
    win = await host.requestWindow({ width, height: Math.round(width / m.aspect) + 96 });
  } catch {
    return false;
  }
  const d = win.document;
  d.documentElement.dir = o.rtl ? 'rtl' : 'ltr';
  d.title = `YuhShi · ${m.by || m.title}`;
  const font = typeScale.body.fontSize;
  d.body.style.cssText = `margin:0;background:${cinemaDark.background};color:${neutral.white};font:${font}px Figtree,system-ui,sans-serif;display:flex;flex-direction:column;height:100vh`;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, parent: HTMLElement = d.body) => {
    const e = d.createElement(tag);
    e.style.cssText = css;
    parent.appendChild(e);
    return e;
  };
  const button = (label: string, text: string, parent: HTMLElement, act: () => void) => {
    const b = el('button', `min-width:44px;min-height:44px;border:0;border-radius:22px;background:${cinemaDark.glassStrong};color:${neutral.white};font:inherit;cursor:pointer`, parent);
    b.textContent = text;
    b.setAttribute('aria-label', label);
    b.title = label;
    b.addEventListener('click', act);
    return b;
  };
  let index = m.index;
  const top = el('div', 'display:flex;align-items:center;gap:8px;padding:6px 8px');
  const title = el('div', 'flex:1;min-width:0;overflow-wrap:anywhere', top);
  const video = el('video', `flex:1;min-height:0;width:100%;object-fit:contain;background:${cinemaDark.background}`);
  video.autoplay = true;
  video.playsInline = true;
  const load = (at: number) => {
    const it = m.items[index]!;
    title.textContent = `YuhShi · ${it.by || it.title}`;
    video.src = `${o.apiBase}/v1/videos/${it.id}/file?copy=${it.copy}`;
    video.currentTime = at;
    void video.play().catch(() => undefined);
    prev.disabled = index <= 0;
    next.disabled = index >= m.items.length - 1;
  };
  // Captions stay on in the window when they are on; the button turns them off and on here.
  let captionsOn = o.captions !== null;
  const captions = button(o.words.captions, 'CC', top, () => {
    captionsOn = !captionsOn;
    captions.setAttribute('aria-pressed', String(captionsOn));
    words.style.display = captionsOn ? '' : 'none';
  });
  captions.setAttribute('aria-pressed', String(captionsOn));
  button(o.words.back, '⤢', top, () => {
    o.onBack(video.currentTime);
    win.close();
  });
  button(o.words.close, '✕', top, () => win.close());
  const words = el('div', `min-height:1.5em;padding:0 8px;text-align:center;overflow-wrap:anywhere;display:${captionsOn ? '' : 'none'}`);
  words.setAttribute('aria-live', 'off');
  const line = el('input', `width:100%;margin:0;accent-color:${fusion.teal}`);
  line.type = 'range';
  // The one playhead of every player: YuhShi's Orbit spark as the line's thumb, in place of the browser's own dot.
  const spark = `url("data:image/svg+xml,${encodeURIComponent(sparkSvg(parts.scrub.knob))}")`;
  const sparkRule = `appearance:none;-webkit-appearance:none;width:${parts.scrub.knobDragging}px;height:${parts.scrub.knobDragging}px;border:0;border-radius:0;background:${spark} center / ${parts.scrub.knob}px no-repeat;filter:drop-shadow(0 0 ${parts.scrub.sparkGlow}px ${fusion.teal});cursor:pointer`;
  const thumb = d.createElement('style');
  thumb.textContent = `input[type=range]{appearance:none;-webkit-appearance:none;height:${parts.scrub.knobDragging}px;background:transparent}input[type=range]::-webkit-slider-runnable-track{height:${parts.scrub.line}px;border-radius:${parts.scrub.line}px;background:${cinemaDark.glassBorder}}input[type=range]::-webkit-slider-thumb{${sparkRule};margin-top:${-(parts.scrub.knobDragging - parts.scrub.line) / 2}px}input[type=range]::-moz-range-track{height:${parts.scrub.line}px;border-radius:${parts.scrub.line}px;background:${cinemaDark.glassBorder}}input[type=range]::-moz-range-thumb{${sparkRule}}`;
  d.head.appendChild(thumb);
  line.dataset.playhead = 'spark';
  line.min = '0';
  line.max = '1000';
  line.setAttribute('aria-label', m.title);
  line.addEventListener('input', () => {
    if (video.duration) video.currentTime = (Number(line.value) / 1000) * video.duration;
  });
  // The timeline keeps its direction in every language.
  const row = el('div', 'display:flex;align-items:center;justify-content:center;gap:8px;padding:6px 8px;direction:ltr');
  button(o.words.back10, '−10', row, () => (video.currentTime = Math.max(0, video.currentTime - 10)));
  const prev = button(o.words.previous, '‹', row, () => { index -= 1; load(0); });
  const play = button(o.words.pause, '❚❚', row, () => (video.paused ? void video.play() : video.pause()));
  const next = button(o.words.next, '›', row, () => { index += 1; load(0); });
  button(o.words.fwd10, '+10', row, () => (video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10)));
  const time = el('span', 'min-width:84px;text-align:end;font-variant-numeric:tabular-nums', row);
  const shown = () => {
    play.textContent = video.paused ? '▶' : '❚❚';
    play.setAttribute('aria-label', video.paused ? o.words.play : o.words.pause);
    play.title = video.paused ? o.words.play : o.words.pause;
  };
  video.addEventListener('play', shown);
  video.addEventListener('pause', shown);
  video.addEventListener('timeupdate', () => {
    if (video.duration) line.value = String(Math.round((video.currentTime / video.duration) * 1000));
    time.textContent = `${clock(video.currentTime)} / ${clock(video.duration || 0)}`;
    const cue = cueAt(captionTrackFor(m.items[index]?.captions, o.captions?.lang ?? d.documentElement.lang ?? 'en', o.captions?.original ?? false), video.currentTime);
    words.textContent = cue?.t ?? '';
  });
  // The set plays on, and ends where it ends.
  video.addEventListener('ended', () => {
    if (index < m.items.length - 1) { index += 1; load(0); }
  });
  win.addEventListener('pagehide', () => o.onClosed(video.currentTime));
  load(m.at);
  return true;
}
