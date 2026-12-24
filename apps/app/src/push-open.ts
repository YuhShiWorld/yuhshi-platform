/** The notice an alert was about, kept until the Notifications screen is there to open it. */
let note: string | null = null;
const heard = new Set<() => void>();
export function openNote(id: string): void {
  note = id;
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
/** The notice whose Keep up news is on the screen. */
let news: string | null = null;
export const chosenNews = () => news;
export const chooseNews = (id: string) => void (news = id);
