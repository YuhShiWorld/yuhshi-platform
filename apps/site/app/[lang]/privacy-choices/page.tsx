import type { Metadata } from 'next';
import { href, storage, type StorageItem } from '@yuhshi/registers';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';
import { Breakable } from '../../../components/Breakable';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('privacy-choices', lang);
}

/**
 * Privacy choices (Cookies Framework section 6): one page on the web; in the apps the same choices sit in Profile,
 * Settings, Storage, so there is one place, not two. The public site keeps nothing, so the choices act in the app.
 */
export default async function PrivacyChoices({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const items = storage.items as StorageItem[];
  const choice = items.filter((i) => i.kind === 'your_choice');
  const settings = items.filter((i) => (i.clearedWhen as string[]).includes('clear-my-settings'));
  const purpose = (i: StorageItem) => (i.purpose as Record<string, string>)[lang] ?? i.purpose.en;
  // The only host that keeps anything (storage register: cookie hosts).
  const app = `https://${storage.cookieHosts[0]}/settings/storage`;
  return (
    <PublicPage pageId="privacy-choices" lang={lang} title="Your privacy choices">
      <p className="lead">
        This website keeps nothing on your device, so there is nothing to switch off here. In the YuhShi app you decide what stays on your
        phone or browser, at any time, in Profile, then Settings, then Storage and privacy choices.
      </p>
      <p>
        <a className="secondary" href={app}>
          Open in the app
        </a>
      </p>

      <h2>What you can do there</h2>
      <ul className="fact-list">
        <li>
          <strong>See what is kept</strong>: every part, how much space it takes and its limit. Phones with little memory use smaller limits.
        </li>
        <li>
          <strong>Clear space</strong>: removes photos, voice notes and video that have already been sent. Anything still waiting to be sent is never removed.
        </li>
        <li>
          <strong>Clear my settings</strong>: forgets your chosen language and country, your display settings and which way you signed in last (
          {settings.map((i) => i.name).join(', ')}). It never clears work waiting to be sent or your drafts.
        </li>
        <li>
          <strong>Remove downloaded packs</strong>: offline language packs and offline answers, once you have downloaded any.
        </li>
      </ul>

      <h2>Things that are your choice</h2>
      <ul className="fact-list">
        {choice.map((i) => (
          <li key={i.name}>
            <strong>
              <code><Breakable text={i.name} /></code>
            </strong>
            : {purpose(i)}
          </li>
        ))}
      </ul>
      <p>
        Nothing YuhShi keeps is used to track you or show ads, so there is no consent switch today. If YuhShi ever adds something optional, it
        stays off until you switch it on, and Global Privacy Control counts as No. The full list is on the{' '}
        <a href={href('cookies', lang)}>Cookies</a> page.
      </p>
    </PublicPage>
  );
}
