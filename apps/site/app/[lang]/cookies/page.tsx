import type { Metadata } from 'next';
import { href, storage, storageChanges, storageItemChanged, type StorageItem } from '@yuhshi/registers';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';
import { Breakable } from '../../../components/Breakable';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('cookies', lang);
}

const WHERE: Record<string, string> = {
  cookie: 'Cookie',
  'local-storage': 'Browser or app storage',
  'secure-store': "The phone's secure store",
  'offline-database': 'Offline database on the device',
  cache: 'Saved copy of YuhShi itself',
  'app-files': 'Files on the device',
};
const KIND: Record<string, string> = { essential: 'Needed for YuhShi to work', your_choice: 'Your choice' };
const PLATFORM: Record<string, string> = { web: 'Web', android: 'Android', ios: 'iPhone', lite: 'YuhShi Lite' };
const CLEARED: Record<string, string> = {
  'sign-out': 'you sign out',
  'sign-out-all-devices': 'you sign out of all devices',
  expiry: 'it expires',
  'clear-my-settings': 'you choose Clear my settings',
  'clear-space': 'you choose Clear space',
  'one-kind': 'you remove it in Settings › This device',
  'remove-packs': 'you remove downloaded packs',
  'new-version': 'a new version of YuhShi arrives',
  'account-deletion': 'you delete your account',
  sent: 'YuhShi has accepted it',
};

function Item({ item, lang }: { item: StorageItem; lang: string }) {
  const when = storageItemChanged(item.name);
  return (
    <li className="store-item">
      <h3>
        <code><Breakable text={item.name} /></code>
      </h3>
      <p>{(item.purpose as Record<string, string>)[lang] ?? item.purpose.en}</p>
      <dl>
        <dt>Kind</dt>
        <dd>{KIND[item.kind] ?? item.kind}</dd>
        <dt>Kept in</dt>
        <dd>{WHERE[item.where] ?? item.where}</dd>
        <dt>On</dt>
        <dd>{new Intl.ListFormat(lang).format(item.platforms.map((p) => PLATFORM[p] ?? p))}</dd>
        <dt>Kept for</dt>
        <dd>{item.keepsFor}</dd>
        <dt>Removed when</dt>
        <dd>{new Intl.ListFormat(lang, { type: 'disjunction' }).format(item.clearedWhen.map((c) => CLEARED[c] ?? c))}</dd>
        <dt>On a shared device</dt>
        <dd>{item.sharedDevice}</dd>
        {when ? (
          <>
            <dt>Last changed</dt>
            <dd>
              <time dateTime={when}>{new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(new Date(when))}</time>
            </dd>
          </>
        ) : null}
      </dl>
    </li>
  );
}

/**
 * The Cookies page (Cookies Framework section 6), built only from registers/storage.v1.json: every item, why it is
 * kept, for how long, when it last changed, and the history of changes. Never typed by hand.
 */
export default async function Cookies({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const items = storage.items as StorageItem[];
  const essential = items.filter((i) => i.kind === 'essential');
  const choice = items.filter((i) => i.kind === 'your_choice');
  const date = (d: string) => new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(new Date(d));
  return (
    <PublicPage pageId="cookies" lang={lang} title="Cookies and device storage">
      <p className="lead">
        YuhShi does not track you. There are no advertising or analytics cookies and no cookie banner. The public pages on yuhshi.com keep
        nothing on your device. Only the YuhShi app, on app.yuhshi.com and on phones, keeps what is listed here, and only so it works, also
        without a connection.
      </p>
      <p>
        Nothing on this page is optional for YuhShi to work except what is marked <strong>Your choice</strong>, which you can clear at any time
        on <a href={href('privacy-choices', lang)}>Privacy choices</a>. If your browser sends Global Privacy Control, YuhShi treats it as No to
        anything optional.
      </p>

      <h2>Needed for YuhShi to work</h2>
      <ul className="store-list">
        {essential.map((i) => (
          <Item key={i.name} item={i} lang={lang} />
        ))}
      </ul>

      <h2>Your choice</h2>
      <ul className="store-list">
        {choice.map((i) => (
          <Item key={i.name} item={i} lang={lang} />
        ))}
      </ul>

      <h2>Changes to this list</h2>
      <ul className="fact-list">
        {storageChanges().map((c, n) => (
          <li key={n}>
            <strong>
              <time dateTime={c.date}>{date(c.date)}</time>
            </strong>
            : {c.change[lang] ?? c.change.en}
          </li>
        ))}
      </ul>
      <p className="note">This list is checked by our build: anything kept on a device that is not on it stops YuhShi from being released. Our lawyers review it country by country before YuhShi opens there.</p>
    </PublicPage>
  );
}
