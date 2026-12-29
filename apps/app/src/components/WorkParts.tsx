/** YuhWork's own parts: a service as a card (approved layout, 2026-12-08), a file that opens on the phone, and a message. */
import { PersonDoor } from './PersonDoor';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Avatar, Button, Card, IconButton, Text, threadHue, useTheme } from '@yuhshi/ui';
import { FileCheckLine } from './MarketFileCheck';
import type { ShopWords } from './ShopWords';
import { useApp } from '../context';
import { isolate } from '../market';
import { saveFile } from '../save/save-file';
import { personName, underName, type WorkCard, type WorkFile, type WorkNote, type WorkPerson } from '../work';
import { useMediaHeaders } from './MarketItemSheet';

export function PersonLine({ person, detail, size = parts.work.avatar }: { person: WorkPerson | null; detail: string; size?: number }) {
  const { w } = useApp();
  const name = personName(w, person);
  return (
    <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <PersonDoor person={person} inside><Avatar name={person?.displayName ?? person?.username ?? '?'} size={size as never} hue={threadHue(person?.userId)} /></PersonDoor>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="body.primary" style={{ fontWeight: '700' }}>{name}</Text>
        <Text variant="body.secondary" tone="secondary">{detail}</Text>
      </View>
    </View>
  );
}

export function WorkCardView({ card, width, stacked = false, onAsk, onView }: { card: WorkCard; width?: number; /** Three across: the two buttons one above the other, each as wide as the card. */ stacked?: boolean; onAsk: () => void; onView: () => void }) {
  const { w } = useApp();
  const name = personName(w, card.person);
  return (
    <View style={width ? { width } : { alignSelf: 'stretch' }} testID={`work-card-${card.id}`}>
      <Card style={{ flexGrow: 1 }}>
        <View style={{ gap: space.md, flexGrow: 1 }}>
          <PersonLine person={card.person} detail={underName(w, card)} />
          {/* Two lines, as approved; View beside it opens the whole text. */}
          <View style={{ flexGrow: 1 }} {...({ dataSet: { part: 'read-more' } } as object)}>
            <Text variant="body.primary" numberOfLines={2} {...({ dir: 'auto' } as object)}>{`${isolate(card.title)}. ${isolate(card.line)}`}</Text>
          </View>
          <View style={{ flexDirection: stacked ? 'column' : 'row', flexWrap: stacked ? 'nowrap' : 'wrap', gap: space.sm }}>
            {card.mine ? null : <Button size="sm" fullWidth={stacked} label={w.t('work.askQuote')} accessibilityLabel={w.t('work.askQuoteFrom', { name })} onPress={onAsk} testID={`work-ask-${card.id}`} />}
            <Button size="sm" fullWidth={stacked} variant="secondary" label={w.t('work.view')} accessibilityLabel={w.t('work.viewName', { title: isolate(card.title), name })} onPress={onView} testID={`work-view-${card.id}`} />
          </View>
        </View>
      </Card>
    </View>
  );
}

/** A file inside the work: its name and size, and Download; the one who added it can take it out before it is handed over. */
export function FileLine({ jobId, file, onRemove, onProblem }: { jobId: string; file: WorkFile; onRemove?: () => void; onProblem: (words: string) => void }) {
  const { w, platform } = useApp();
  const headers = useMediaHeaders();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID={`work-file-${file.id}`}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(file.name)}</Text>
        <Text variant="meta.footnote" tone="secondary">{w.size(file.bytes)}</Text>
        <FileCheckLine check={file.check} who={onRemove ? 'mine' : 'work'} id={file.id} />
      </View>
      {file.check === 'harmful' || file.check === 'checking' ? null : <IconButton icon="download" accessibilityLabel={w.t('work.download', { name: file.name })} onPress={() => void saveFile({ url: `${platform.apiBase}/v1/work/jobs/${jobId}/files/${file.id}`, name: file.name, ...(headers ? { headers } : {}) }).then((r) => r === 'failed' && onProblem(w.t('work.downloadFailed')))} testID={`work-file-get-${file.id}`} />}
      {onRemove ? <IconButton icon="delete" accessibilityLabel={w.t('work.takeOut', { name: file.name })} onPress={onRemove} testID={`work-file-remove-${file.id}`} /> : null}
    </View>
  );
}

/** One message, or one thing that happened, in the work's own line of time. */
export function NoteView({ note, other, words }: { note: WorkNote; other: WorkPerson | null; words?: ShopWords }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const who = note.by === null ? null : note.mine ? w.t('work.you') : personName(w, other);
  const when = w.ago(note.at).short;
  if (note.event) {
    const said = w.t(`work.event.${note.event}` as WordKey);
    return (
      <Text variant="meta.footnote" tone="secondary" align="center" testID={`work-event-${note.event}`}>
        {[who, said, note.words ? isolate(note.words) : null, when].filter(Boolean).join(' · ')}
      </Text>
    );
  }
  const text = words?.say(note.id, 'words', note.words) ?? note.words;
  const line = words?.line(note.id);
  const message = (
    <View accessible accessibilityLabel={`${who}. ${text}. ${w.ago(note.at).spoken}`} style={{ alignItems: note.mine ? 'flex-end' : 'flex-start', gap: space.xxs }} testID={`work-message-${note.id}`}>
      <View style={{ maxWidth: `${parts.work.message * 100}%` as `${number}%`, borderRadius: parts.chat.bubbleRadius, paddingHorizontal: parts.chat.bubbleInline, paddingVertical: parts.chat.bubbleBlock, backgroundColor: note.mine ? colors.selected.fill : colors.background.card, ...(note.mine ? {} : { borderWidth: borderWidth.hairline, borderColor: colors.border.subtle }) }}>
        <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(text)}</Text>
      </View>
      <Text variant="meta.footnote" tone="secondary">{`${who} · ${when}`}</Text>
    </View>
  );
  return line ? <View style={{ gap: space.xxs }}>{message}{line}</View> : message;
}
