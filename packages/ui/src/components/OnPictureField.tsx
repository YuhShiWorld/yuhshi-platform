/**
 * Typing straight onto a picture or a video (open build list B11): the words appear where they will be, in their own
 * look and size, with no box or label around them, and the field keeps itself above the keyboard like every other
 * field in YuhShi (rule "keyboard"). The screen reader hears its label. Done, Enter on a computer or leaving the field
 * finishes; an empty field is taken away by the screen that made it.
 */
import { useRef, type ComponentRef } from 'react';
import { TextInput, type TextStyle } from 'react-native';
import { fontFamilyFor } from '../fonts';
import { useFieldGroup, useFieldReveal } from '../keyboard';

export function OnPictureField({
  value,
  onChangeText,
  onDone,
  label,
  fontSize,
  color,
  stroke,
  maxLength = 120,
  testID,
}: {
  value: string;
  onChangeText: (v: string) => void;
  onDone: () => void;
  label: string;
  fontSize: number;
  color: string;
  /** The outline's colour for the outline look (drawn as a soft shadow on the web while typing). */
  stroke?: string | null;
  maxLength?: number;
  testID?: string;
}) {
  const reveal = useFieldReveal();
  const group = useFieldGroup();
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const style: TextStyle = {
    fontSize,
    lineHeight: fontSize * 1.25,
    fontFamily: fontFamilyFor(700),
    fontWeight: '700',
    color,
    textAlign: 'center',
    minWidth: fontSize * 2,
    padding: 0,
    ...(stroke ? { textShadowColor: stroke, textShadowRadius: Math.max(2, fontSize * 0.12) } : null),
  };
  return (
    <TextInput
      ref={box}
      accessibilityLabel={label}
      value={value}
      onChangeText={onChangeText}
      multiline
      autoFocus
      maxLength={maxLength}
      // The words never grow with the reader's text size: they are part of the picture, at the picture's size.
      allowFontScaling={false}
      onFocus={() => reveal.focus(box, group)}
      onBlur={() => {
        reveal.blur(box);
        onDone();
      }}
      onKeyPress={(e) => {
        const k = (e.nativeEvent as { key?: string; shiftKey?: boolean }).key;
        if (k === 'Escape') box.current?.blur();
      }}
      style={[style, { outlineStyle: 'none' } as unknown as TextStyle]}
      testID={testID}
    />
  );
}
