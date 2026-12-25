/** Tells YuhShi what this device rings with, so an alert that comes while YuhShi is closed is quiet, only shakes or has the right sound: one word for each group, never a sound. */
import type { AppSession } from '../session';
import type { Choices } from './store';

export const tellTones = (session: AppSession, c: Choices) => session.api.post('/v1/me/push/tones', { tones: Object.fromEntries(Object.entries(c).map(([g, x]) => [g, x?.tone])) });
