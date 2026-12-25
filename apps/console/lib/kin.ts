/** The same for an answer under a post. */
export function kinReplyIdFrom(text: string): string | null {
  return /krp_[0-9A-HJKMNP-TV-Z]{26}/.exec(text.trim())?.[0] ?? null;
}
/** A YuhKin post id typed or pasted on its own, or inside a longer text (YuhKin, MVP2). */
export function kinPostIdFrom(text: string): string | null {
  return /kpo_[0-9A-HJKMNP-TV-Z]{26}/.exec(text.trim())?.[0] ?? null;
}
/** The interests every YuhKin core group stands for, in the plain words staff read. */
export const interestWords: Record<string, string> = {
  languages: 'Languages',
  music: 'Music',
  food: 'Food',
  education: 'Education',
  technology: 'Technology',
  arts: 'Arts',
  culture: 'Culture',
  sports: 'Sports',
  hobbies: 'Hobbies',
  learning: 'Learning',
  collaboration: 'Collaboration',
};
