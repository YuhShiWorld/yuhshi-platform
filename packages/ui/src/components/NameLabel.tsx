import { names } from '@yuhshi/registers';
import { Text, type TextProps } from './Text';

type NameEntry = { name: string; plainWord: string; kind: string; spoken?: { respelling: string } };
const byName = new Map((names.names as NameEntry[]).map((n) => [n.name, n]));

export interface NameLabelProps extends Omit<TextProps, 'children'> {
  /** A name from the names register (YuhLearn, Yuhshi Plus…). Anything else is refused. */
  name: string;
  /** First mention shows the plain word in brackets: "YuhLearn (Learning)". Later mentions may drop it. */
  withPlainWord?: boolean;
  /** The plain word in the person's language, from their language pack; English from the register otherwise. */
  plainWord?: string;
}

/** What a screen reader and voices say: the spoken form ("You-learn"), then the plain word; never replaces the visible name. */
export function spokenLabel(name: string, plainWord?: string): string {
  const n = byName.get(name);
  if (!n) throw new Error(`"${name}" is not in the names register`);
  const said = n.spoken?.respelling ?? n.name;
  return `${said}, ${plainWord ?? n.plainWord}`;
}

/**
 * A Yuh name as people see it (Names, Plain Words and Descriptions; L1): the name, its plain word in brackets on first
 * mention, and a spoken-form hint so screen readers say "You-learn", not "Yuh-learn".
 */
export function NameLabel({ name, withPlainWord = true, plainWord, ...rest }: NameLabelProps) {
  const n = byName.get(name);
  if (!n) throw new Error(`"${name}" is not in the names register`);
  const word = plainWord ?? n.plainWord;
  const visible = withPlainWord && n.kind !== 'plan' ? `${n.name} (${word})` : n.name;
  return (
    <Text accessibilityLabel={spokenLabel(name, word)} {...rest}>
      {visible}
    </Text>
  );
}
