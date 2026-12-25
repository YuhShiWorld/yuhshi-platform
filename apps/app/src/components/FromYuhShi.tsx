import { useEffect, useState } from 'react';
import { Linking, Platform as RNPlatform, View } from 'react-native';
import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { blog } from '@yuhshi/registers/blog';
import { space, touchTarget } from '@yuhshi/tokens';
import { GlassButton, PassThroughPill, Row, Text, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded } from './Chrome';

type Brief = { slug: string; title: string; summary: string };
const DAY = 86_400_000;
const open = (lang: string, slug: string) => {
  const url = `${ORIGIN}${siteFolder(lang)}/blog/${slug}`;
  if (RNPlatform.OS === 'web' && typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
  else void Linking.openURL(url).catch(() => undefined);
};

/**
 * "From YuhShi" (YuhBlog, registers/blog.v1.json fromYuhShiCard): in Discover, before a set plays and never between its
 * videos, at most once every 7 days, a quiet glass line with the newest post in a topic the person follows or an
 * important Safety or Product post. A tap opens it; Close puts it away. What was shown is kept on this device only.
 */
export function FromYuhShi() {
  const { w, session, prefs, setPrefs } = useApp();
  const { edge } = useSpacing();
  const [post, setPost] = useState<Brief | null>(null);
  useEffect(() => {
    const last = prefs.blogCard?.at ?? 0;
    if (Date.now() - last < blog.fromYuhShiCard.atMostEveryDays * DAY) return;
    let alive = true;
    void session.api.get<{ post: Brief | null }>(`/v1/blog/card?lang=${w.lang}`).then((r) => {
      if (!alive || !r.ok || !r.data.post) return;
      if (prefs.blogCard?.slug === r.data.post.slug) return;
      setPost(r.data.post);
    });
    return () => {
      alive = false;
    };
    // Read once when Discover opens; a new choice is not a reason to ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, w.lang]);
  if (!post) return null;
  const done = () => {
    setPrefs({ blogCard: { at: Date.now(), slug: post.slug } });
    setPost(null);
  };
  return (
    <View style={{ paddingHorizontal: edge, flexDirection: 'row', alignItems: 'center', gap: space.xs }} testID="from-yuhshi">
      <View style={{ flexShrink: 1, minWidth: 0 }}>
        <PassThroughPill
          icon="yuhshi"
          label={w.t('blog.fromYuhShi')}
          detail={post.title}
          accessibilityLabel={`${w.t('blog.fromYuhShi')}: ${post.title}`}
          onPress={() => {
            open(w.lang, post.slug);
            done();
          }}
          testID="from-yuhshi-open"
        />
      </View>
      <GlassButton icon="close" size={touchTarget.min} accessibilityLabel={w.t('blog.fromYuhShiClose')} onPress={done} testID="from-yuhshi-close" />
    </View>
  );
}

/** "From YuhBlog" on a page (Help, a YuhAtlas place): the newest posts on its subject, each opening the post. */
export function FromYuhBlog({ query, testID }: { query: string; testID: string }) {
  const { w, session } = useApp();
  const [posts, setPosts] = useState<Brief[] | null>(null);
  useEffect(() => {
    let alive = true;
    void session.api.get<{ posts: Brief[] }>(`/v1/public/blog?${query}&lang=${w.lang}`).then((r) => alive && setPosts(r.ok ? r.data.posts.slice(0, 3) : []));
    return () => {
      alive = false;
    };
  }, [session, query, w.lang]);
  if (!posts?.length) return null;
  return (
    <View testID={testID}>
      <Padded>
        <Text variant="label.control" tone="secondary" accessibilityRole="header">{w.t('blog.fromYuhBlog')}</Text>
      </Padded>
      {posts.map((p) => (
        <Row key={p.slug} icon="yuhshi" title={p.title} detail={p.summary} onPress={() => open(w.lang, p.slug)} testID={`${testID}-${p.slug}`} />
      ))}
    </View>
  );
}
