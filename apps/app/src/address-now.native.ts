/** The phone's one address (phone-address.ts), from the link that opened YuhShi or came while it was open. */
import * as Linking from 'expo-linking';
import { phoneAddress } from './phone-address';

export const phone = phoneAddress(Linking.getLinkingURL(), (cb) => void Linking.addEventListener('url', (e) => cb(e.url)));
export const addressNow = (): { pathname: string; search: string } | null => ({ pathname: phone.path(), search: phone.search() });
