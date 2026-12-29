/** Copying in the app (rule "show-hide"): the words and the device's own copying for the one copy icon of `@yuhshi/ui`. */
import { CopyLine, Text, type CopyAction } from '@yuhshi/ui';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { LinkWords } from './MarketLink';

/** `what` is what is copied, read aloud with the icon. */
export function useCopyOf(): (what: string, value: string, testID: string, words?: { copied?: string; cant?: string }) => CopyAction {
  const { w } = useApp();
  return (what, value, testID, words) => ({
    label: `${w.t('continueDev.copy')}: ${what}`,
    run: () => copyText(value),
    copied: words?.copied ?? w.t('continueDev.copied'),
    cant: words?.cant ?? w.t('dev.cantCopy'),
    testID,
  });
}

/** Everything someone needs to get back in, with its labels, as one text. */
export function useCopyCodes(): (codes: { recoveryCode: string; backupCodes: string[] }) => CopyAction {
  const { w } = useApp();
  const of = useCopyOf();
  return (codes) => of(w.t('codes.title'), [`${w.t('codes.recovery')}: ${codes.recoveryCode}`, `${w.t('codes.backup')}:`, ...codes.backupCodes].join('\n'), 'codes-copy', { cant: w.t('codes.cantCopy') });
}

/** A link in full with the copy icon at its end. */
export function CopyLink({ link, linkID, testID }: { link: string; linkID: string; testID: string }) {
  const { w } = useApp();
  const of = useCopyOf();
  return (
    <CopyLine copy={{ ...of('', link, testID, { copied: w.t('video.more.copied'), cant: w.t('links.cantCopy') }), label: w.t('links.copy') }}>
      <Text variant="meta.footnote" tone="secondary" selectable testID={linkID}><LinkWords link={link} /></Text>
    </CopyLine>
  );
}
