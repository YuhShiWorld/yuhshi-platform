/** Seconds as a player's clock says them: 4:07, or 1:02:09. */
export const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  return `${h ? `${h}:` : ''}${h ? String(Math.floor((t % 3600) / 60)).padStart(2, '0') : Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
