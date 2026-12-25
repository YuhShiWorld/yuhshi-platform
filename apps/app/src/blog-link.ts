/** YuhBlog's pages and YuhMarket's shops live on the public site: opened there, in the reader's language (build session M1). */
import { Linking, Platform } from 'react-native';
import { ORIGIN, siteFolder } from '@yuhshi/registers';

export function openSite(lang: string, path: string): void {
  const url = `${ORIGIN}${siteFolder(lang)}${path}`;
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
  else void Linking.openURL(url).catch(() => undefined);
}
export const openBlog = (lang: string, topic: string) => openSite(lang, `/blog/topics/${encodeURIComponent(topic)}`);
