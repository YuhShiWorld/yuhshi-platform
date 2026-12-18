/** Link previews (owner, 2026-12-18: "preview size same as that of Facebook"; registers/link-previews.v1.json). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { linksIn, previewShape, previewUrl, type LinkPreview } from '@yuhshi/registers/link-previews';
import { parts } from '@yuhshi/tokens';
import { Composer, LinkCard, ThemeProvider } from '../src';

afterEach(cleanup);
const wrap = (ui: React.ReactNode) => render(<ThemeProvider preference="light">{ui}</ThemeProvider>);
const base: LinkPreview = { url: 'https://news.example.org/jollof', host: 'news.example.org', site: 'Example News', title: 'Jollof wars', description: 'A taste test in Accra.', image: { id: 'a'.repeat(32), width: 1200, height: 630 } };

describe('the link card (Facebook\'s)', () => {
  it('is a wide picture across the top for a wide picture, a compact row for a small or square one, and words alone without', () => {
    expect(previewShape(base)).toBe('wide');
    expect(previewShape({ image: { id: 'x', width: 600, height: 600 } })).toBe('compact');
    expect(previewShape({ image: { id: 'x', width: 300, height: 157 } })).toBe('compact');
    expect(previewShape({ image: null })).toBe('words');
    expect(parts.linkPreview.maxWidth).toBe(500);
    expect(parts.linkPreview.wideAspect).toBe(1.91);
  });

  it('says the site and title, shows the site in capitals and opens the link on a tap', () => {
    const onOpen = vi.fn();
    wrap(<LinkCard preview={base} imageUri="https://img" onOpen={onOpen} testID="card" />);
    const card = screen.getByTestId('card');
    expect(card.getAttribute('aria-label')).toBe('Example News, Jollof wars');
    expect(screen.getByText('EXAMPLE NEWS')).toBeTruthy();
    expect(card.getAttribute('data-part')).toBe('link-preview');
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalled();
  });

  it('finds the first web address in words, with or without https, and leaves trailing full stops out', () => {
    expect(linksIn('Look at www.example.com/a, and example.org/b.')).toEqual(['www.example.com/a', 'example.org/b']);
    expect(previewUrl('see example.org/b.')).toBe('https://example.org/b');
    expect(previewUrl('no link here, just example words')).toBeNull();
    expect(previewUrl('@ama.mensah thanks')).toBeNull();
  });

  it('shows the card over the box while writing, only when there is one', () => {
    const { rerender } = wrap(<Composer label="Comment" value="hi" onChangeText={() => {}} onSend={() => {}} sendLabel="Send" testID="box" />);
    expect(screen.queryByTestId('writing-card')).toBeNull();
    rerender(<ThemeProvider preference="light"><Composer label="Comment" value="example.org/b" onChangeText={() => {}} onSend={() => {}} sendLabel="Send" link={<LinkCard preview={base} imageUri={null} onOpen={() => {}} testID="writing-card" />} testID="box" /></ThemeProvider>);
    expect(screen.getByTestId('writing-card')).toBeTruthy();
  });
});
