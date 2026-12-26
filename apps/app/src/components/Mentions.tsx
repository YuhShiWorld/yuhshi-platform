/**
 * Tappable @mentions (owner, 2026-12-09): every @username that finds someone shows in YuhShi indigo and opens that
 * person; anyone who no longer exists or has blocked you stays plain words. An old handle from a recent rename opens
 * the right person. Words are isolated so a mention in another direction never jumps across them.
 */
import { openYarns } from '../yarns';
import { YarnCollections } from './YarnCollections';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { linksIn } from '@yuhshi/registers/link-previews';
import { LinkPreviewFor } from './LinkPreview';
import { commentTimes, mentionsIn } from '@yuhshi/registers/video';
import { space } from '@yuhshi/tokens';
import { Avatar, Button, handleText, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { requestWatch } from '../viewer-bus';
import { ListsSection } from './Lists';
import { KeepUpUndo, useKeepUpToggle } from './KeepUp';
import { isolate } from '../text-breaks';
import { openOutside } from '../outside';
import { PortfolioButton } from './PortfolioParts';
import { AppSheet } from './AppSheet';

type Person = { userId: string; displayName: string | null; username: string | null; nameScript?: string | null; previousUsername?: string | null; changedName?: boolean };

/**
 * While a video's own words are written (post screen, ＋, editing, translations): the reason an @name in them can't be
 * used, or null. Checked with YuhShi's server as they are typed, by the same rule as sending (a keep-up either way,
 * never across a block, and a block is never revealed). Names that find nobody stay plain words; offline, nothing is
 * shown and the server still decides when the post is sent.
 */
export function useMentionProblem(text: string | null | undefined): string | null {
  const { w, session } = useApp();
  const key = text ? [...new Set(mentionsIn(text))].sort().join(' ') : '';
  const [cannot, setCannot] = useState<string[]>([]);
  useEffect(() => {
    if (!key) return setCannot([]);
    let live = true;
    const t = setTimeout(() => {
      void session.api.post<{ cannot?: string[] }>('/v1/me/mentions', { names: key.split(' ') }).then((r) => live && setCannot(r.ok ? (r.data.cannot ?? []) : []));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key, session]);
  const first = key ? key.split(' ').find((n) => cannot.includes(n)) : undefined;
  // The handle keeps its own direction inside right-to-left words ("@name", never "name@").
  return first ? w.t('mentions.cannot', { handle: isolate(`@${first}`) }) : null;
}

/** Splits words into plain parts and the @mentions that open someone (`links`: handle → current username). */
export function mentionParts(text: string, links: Record<string, string>): Array<{ text: string; username?: string }> {
  const known = new Set(mentionsIn(text).filter((h) => links[h]));
  if (!known.size) return [{ text }];
  const out: Array<{ text: string; username?: string }> = [];
  const re = /(^|[^\p{L}\p{N}_.@])@([a-z0-9._]{2,30})/giu;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const handle = m[2]!.toLowerCase().replace(/\.+$/, '');
    if (!known.has(handle)) continue;
    const start = m.index! + m[1]!.length;
    const end = start + 1 + handle.length;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: text.slice(start, end), username: links[handle]! });
    last = end;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Words split round their web addresses, so each address can be tapped. */
export function webParts(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = [];
  let last = 0;
  for (const link of linksIn(text)) {
    const at = text.indexOf(link, last);
    if (at < 0) continue;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: link, url: /^https?:\/\//i.test(link) ? link : `https://${link}` });
    last = at + link.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function MentionText({ text, links, variant = 'body.primary', color, tone, after, testID, lines, times, plain, card = true }: { text: string; links?: Record<string, string> | null; variant?: 'body.primary' | 'body.secondary'; color?: string; tone?: 'secondary'; after?: ReactNode; testID?: string; lines?: number; plain?: boolean; card?: boolean; times?: { seconds: number; onSeek: (at: number) => void; spoken: (time: string) => string } | null }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  // `plain`: a hidden copy that only measures the words (Read more): no links, no test ids.
  const parts = plain ? [{ text: text.replace(/@[a-z0-9._]{2,30}/gi, (h) => handleText(h.slice(1))) }] : mentionParts(text, links ?? {});
  return (
    <>
      <Text variant={variant} {...(color ? { color } : {})} {...(tone ? { tone } : {})} {...(lines ? { numberOfLines: lines } : {})} testID={testID}>
        {'⁨'}
        {parts.map((p, i) =>
          p.username ? (
            <Text
              key={i}
              variant={variant}
              color={colors.brand.text}
              accessibilityRole="link"
              accessibilityHint={w.t('mentions.opens')}
              onPress={() => setOpen(p.username!)}
              style={{ fontWeight: '600' }}
              testID={`mention-${p.username}`}
            >
              {/* A long handle breaks only after a full stop or an underscore, never inside a name (rule 13). */}
              {handleText(p.text.slice(1))}
            </Text>
          ) : (
            // Web addresses in the words open in the browser (owner, 2026-12-18: link pasting), in YuhShi indigo; times in
            // the other words ("0:42") jump the video there (owner, 2026-12-17, improvement 4).
            webParts(p.text).map((q, k) =>
              q.url && !plain ? (
                <Text key={`${i}-${k}`} variant={variant} color={colors.brand.text} accessibilityRole="link" accessibilityLabel={q.text} onPress={() => openOutside(q.url!, 'person')} testID="words-link">
                  {/* A long address breaks only after a slash, a full stop or a hyphen, never inside a word (rule 13). */}
                  {q.text.replace(/([/.?&=-])/g, '$1\u200b')}
                </Text>
              ) : times && !plain ? (
                withTimes(q.text, times.seconds).map((t, n) =>
                  t.at === null ? (
                    // Plain words stay plain text inside the one isolated paragraph, so their direction follows the words.
                    <Fragment key={`${i}-${k}-${n}`}>{t.text}</Fragment>
                  ) : (
                    <Text key={`${i}-${k}-${n}`} variant={variant} color={colors.brand.text} accessibilityRole="link" accessibilityLabel={times.spoken(t.text)} onPress={() => times.onSeek(t.at!)} style={{ fontWeight: '600' }} testID={`time-link-${t.at}`}>
                      {t.text}
                    </Text>
                  ),
                )
              ) : (
                <Fragment key={`${i}-${k}`}>{q.text}</Fragment>
              ),
            )
          ),
        )}
        {'⁩'}
        {after}
      </Text>
      {/* The first web address gets Facebook's preview card under the words (registers/link-previews.v1.json). */}
      {card && !plain ? <LinkPreviewFor words={text} testID={testID ? `${testID}-link` : 'link-preview'} /> : null}
      {open ? <PersonSheet username={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** A person opened from an @mention: their names, Keep up, and their videos. Never their real name. */
export function PersonSheet({ username, onClose }: { username: string; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const [data, setData] = useState<{ person: Person; keepingUp: boolean; self: boolean } | null | false>(null);
  const [keeping, setKeeping] = useState(false);
  const keeper = useKeepUpToggle();
  useEffect(() => {
    void session.api.get<{ person: Person; keepingUp: boolean; self: boolean }>(`/v1/people/by-username/${encodeURIComponent(username)}`).then((r) => {
      if (r.ok) {
        setData(r.data);
        setKeeping(r.data.keepingUp);
      } else setData(false);
    });
  }, [session, username]);
  const p = data ? data.person : null;
  const name = p?.displayName ?? `@${username}`;
  return (
    <AppSheet open title={name} onClose={onClose} testID="person-sheet">
      {data === false ? (
        <Text variant="body.secondary" tone="secondary" testID="person-missing">{w.t('mentions.missing')}</Text>
      ) : !p ? null : (
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Avatar name={name} size={56} />
            <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
              <Text variant="heading.card">{name}{p.nameScript ? ` · ⁨${p.nameScript}⁩` : ''}</Text>
              {p.username ? <Text variant="body.secondary" tone="secondary">{handleText(p.username)}{p.previousUsername ? ` · ${w.t('edits.wasUsername', { name: handleText(p.previousUsername) })}` : ''}</Text> : null}
              {p.changedName ? <Text variant="meta.footnote" tone="secondary">{w.t('edits.changedName')}</Text> : null}
            </View>
          </View>
          {data && !data.self ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button
                size="sm"
                variant="primary"
                icon={keeping ? 'check' : 'add'}
                selected={keeping}
                label={keeping ? w.t('video.rail.keeping') : w.t('video.rail.keepUp')}
                accessibilityLabel={keeping ? w.t('video.keepingUpName', { name }) : w.t('video.keepUpWith', { name })}
                onPress={() => keeper.toggle(p.userId, name, !keeping, setKeeping)}
                testID="person-keep-up"
              />
              {/* Their videos in Discover's two sections (NEW UPDATE, owner 2026-12-18): Glints and Videos, like YouTube's
                  Shorts and Videos tabs. */}
              <Button
                size="sm"
                variant="secondary"
                icon="video"
                label={w.t('mentions.videos')}
                onPress={() => {
                  openYarns({ from: p.userId });
                  onClose();
                }}
                testID="person-videos"
              />
              <Button
                size="sm"
                variant="secondary"
                icon="video"
                label={w.t('discover.glints')}
                onPress={() => {
                  requestWatch({ kind: 'from', userId: p.userId, shape: 'vertical' });
                  onClose();
                }}
                testID="person-glints"
              />
              <Button
                size="sm"
                variant="secondary"
                icon="full-screen"
                label={w.t('profile.wideVideos')}
                onPress={() => {
                  requestWatch({ kind: 'from', userId: p.userId, shape: 'wide' });
                  onClose();
                }}
                testID="person-wide-videos"
              />
              {/* Their best work, when they let this person see it (registers/portfolios.v1.json). */}
              <PortfolioButton userId={p.userId} onOpen={onClose} />
            </View>
          ) : null}
          <KeepUpUndo state={keeper} testID="person-keep-up-undo" />
          {/* Their public lists (owner, 2026-12-17); never across a block, only videos you may see. */}
          {/* Their YuhYarn collections (owner, 2026-12-23): pinned YuhYarns kept past 24 hours. */}
          {data && !data.self ? <YarnCollections userId={p.userId} mine={false} onPlay={onClose} testID="person-yarn-collections" /> : null}
          {data && !data.self ? <ListsSection userId={p.userId} mine={false} onPlay={onClose} testID="person-lists" /> : null}
          <Text variant="meta.footnote" tone="secondary">{w.t('mentions.address', { address: `yuhshi.com/@${p.username ?? username}` })}</Text>
        </View>
      )}
    </AppSheet>
  );
}

/** Splits words into plain pieces and times inside the video (`commentTimes`). */
function withTimes(text: string, seconds: number): { text: string; at: number | null }[] {
  const out: { text: string; at: number | null }[] = [];
  let last = 0;
  for (const t of commentTimes(text, seconds)) {
    if (t.start > last) out.push({ text: text.slice(last, t.start), at: null });
    out.push({ text: text.slice(t.start, t.end), at: t.at });
    last = t.end;
  }
  if (last < text.length || !out.length) out.push({ text: text.slice(last), at: null });
  return out;
}
