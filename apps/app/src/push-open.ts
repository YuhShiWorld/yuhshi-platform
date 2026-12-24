/** The notice an alert was about, kept until the Notifications screen is there to open it. */
let note: string | null = null;
/** A button on the alert that couldn't be done there: the notice shows its More, with the same buttons. */
let more = false;
const heard = new Set<() => void>();
export function openNote(id: string, withMore = false): void {
  note = id;
  more = withMore;
  heard.forEach((f) => f());
}
export function takeNote(): string | null {
  const n = note;
  note = null;
  return n;
}
export function onNote(f: () => void): () => void {
  heard.add(f);
  return () => void heard.delete(f);
}
export function takeMore(): boolean {
  const m = more;
  more = false;
  return m;
}
/** The notice whose Keep up news is on the screen. */
let news: string | null = null;
/** Not a notice: the round-up kept on this device, opened without a connection. */
export const KEPT = 'kept';
export const chosenNews = () => news;
export const chooseNews = (id: string) => void (news = id);
