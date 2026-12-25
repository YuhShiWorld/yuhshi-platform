/**
 * Discreet mode in a browser (registers/notice.v1.json discreet): the tab, its icon and a new install show nothing of
 * YuhShi. What a browser does by itself (its history, the address on an alert) no page can change; the screen says so.
 */
export const PLAIN_TITLE = 'New tab';
const PLAIN = { icon: '/alerts/plain-192.png', manifest: '/plain.webmanifest' };
const REAL = { icon: '/alerts/icon-192.png', manifest: '/app.webmanifest' };
let on = false;
let real = 'YuhShi';

export const isDiscreet = (): boolean => on;
/** The words the tab may show now. */
export function tabTitle(title: string): string {
  if (title !== PLAIN_TITLE) real = title;
  return on ? PLAIN_TITLE : title;
}
export function setDiscreet(next: boolean): void {
  if (typeof document === 'undefined') return;
  const was = on;
  on = next;
  if (!on && !was) return;
  const now = on ? PLAIN : REAL;
  document.title = tabTitle(real);
  const link = (rel: string, href: string) => {
    let l = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!l) document.head.appendChild(Object.assign((l = document.createElement('link')), { rel }));
    l.setAttribute('href', href);
  };
  link('icon', now.icon);
  link('apple-touch-icon', now.icon);
  link('manifest', now.manifest);
}
