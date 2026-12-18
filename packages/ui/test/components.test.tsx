import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Avatar, Button, Card, Icon, IconButton, SyncStatus, Text, TextField, ThemeProvider } from '../src';

afterEach(cleanup);
const wrap = (ui: React.ReactNode, preference: 'light' | 'dark' = 'light') =>
  render(<ThemeProvider preference={preference}>{ui}</ThemeProvider>);

describe('Button', () => {
  it('is an accessible button that fires once per tap', () => {
    const onPress = vi.fn();
    wrap(<Button label="Start exchange" onPress={onPress} />);
    const b = screen.getByRole('button', { name: 'Start exchange' });
    fireEvent.click(b);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  it('blocks taps while loading and reports busy', () => {
    const onPress = vi.fn();
    wrap(<Button label="Send" onPress={onPress} loading />);
    const b = screen.getByRole('button', { name: 'Send' });
    fireEvent.click(b);
    expect(onPress).not.toHaveBeenCalled();
    expect(b.getAttribute('aria-busy')).toBe('true');
  });
  it('blocks taps when disabled', () => {
    const onPress = vi.fn();
    wrap(<Button label="Send" onPress={onPress} disabled />);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('IconButton', () => {
  it('requires and exposes a label', () => {
    wrap(<IconButton icon="close" accessibilityLabel="Close" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });
});

describe('Icon', () => {
  it('is hidden from screen readers when decorative', () => {
    wrap(<Icon name="world" />);
    expect(screen.queryByRole('img')).toBeNull();
  });
  it('is announced when labelled', () => {
    wrap(<Icon name="passport" label="Passport" />);
    expect(screen.getByRole('img', { name: 'Passport' })).toBeTruthy();
  });
  it('uses the tinted version when selected', () => {
    wrap(<Icon name="world" selected />);
    expect(screen.getByTestId('svg').innerHTML).toContain('fill-opacity="0.16"');
  });
  it('takes the theme text colour by default (dark theme)', () => {
    wrap(<Icon name="world" />, 'dark');
    expect(screen.getByTestId('svg').getAttribute('data-color')).toBe('#F7F8FC');
  });
});

describe('Text', () => {
  it('marks headings as headings', () => {
    wrap(<Text variant="heading.screen">Your passport</Text>);
    expect(screen.getByRole('heading', { name: 'Your passport' })).toBeTruthy();
  });
  it('renders body text as plain text', () => {
    wrap(<Text>Hello from Douala</Text>);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByText('Hello from Douala')).toBeTruthy();
  });
});

describe('TextField', () => {
  it('shows a visible label and an error in words', () => {
    wrap(<TextField label="Display name" error="Please add a name" value="" onChangeText={() => {}} />);
    expect(screen.getByText('Display name')).toBeTruthy();
    expect(screen.getByText('Please add a name')).toBeTruthy();
    expect(screen.getByLabelText('Display name')).toBeTruthy();
  });
});

describe('SyncStatus', () => {
  it('says the status in words with an icon', () => {
    wrap(<SyncStatus state="on-its-way" />);
    const s = screen.getByTestId('sync-on-its-way');
    expect(s.textContent).toContain('Your postcard is on its way');
    expect(s.querySelector('[data-testid="icon-on-its-way"]')).toBeTruthy();
  });
  it('accepts a localised label', () => {
    wrap(<SyncStatus state="delivered" label="Livrée" />);
    expect(screen.getByText('Livrée')).toBeTruthy();
  });
});

describe('Avatar', () => {
  it('shows initials and is named for screen readers', () => {
    wrap(<Avatar name="Amara Nwosu" hue="#20C6B2" />);
    expect(screen.getByRole('img', { name: 'Amara Nwosu' })).toBeTruthy();
    expect(screen.getByText('AN')).toBeTruthy();
  });
});

describe('Card', () => {
  it('renders its children', () => {
    wrap(<Card><Text>Inside</Text></Card>);
    expect(screen.getByText('Inside')).toBeTruthy();
  });
});

describe('shared screen parts (W3)', () => {
  it('EmptyState shows a register kind with words and an optional next step', async () => {
    const { EmptyState } = await import('../src');
    const onPress = vi.fn();
    wrap(<EmptyState kind="first-use" icon="passport" title="Your passport" body="Stamps appear here." action={{ label: 'Start', onPress }} />);
    expect(screen.getByTestId('empty-first-use')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your passport' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('Waiting stays blank for 300 ms, then words, then "taking longer" after 8 s', async () => {
    vi.useFakeTimers();
    const { Waiting } = await import('../src');
    const { act } = await import('@testing-library/react');
    wrap(<Waiting label="Loading" longerLabel="Taking longer than usual" />);
    expect(screen.queryByText('Loading')).toBeNull();
    await act(async () => vi.advanceTimersByTime(300));
    expect(screen.getByText('Loading')).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(8000));
    expect(screen.getByText('Taking longer than usual')).toBeTruthy();
    vi.useRealTimers();
  });

  it('Choice is a radio group that says which one is chosen', async () => {
    const { Choice } = await import('../src');
    const onChange = vi.fn();
    wrap(<Choice label="Theme" value="light" onChange={onChange} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />);
    expect(screen.getByRole('radio', { name: 'Light' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
  });

  it('a long drop-down opens with search above 20 options, shows readiness and keeps not-ready items listed but not chooseable', async () => {
    const { Choice, foldForSearch } = await import('../src');
    const onChange = vi.fn();
    const options = Array.from({ length: 24 }, (_, i) => ({ value: `p${i}`, label: i === 3 ? "Côte d'Ivoire" : `Place ${i}`, status: i % 2 ? 'Not open yet' : undefined, disabled: i === 5 }));
    wrap(<Choice label="Country" value="p0" onChange={onChange} options={options} search={{ label: 'Search', empty: (q) => `None for ${q}` }} testID="c" />);
    fireEvent.click(screen.getByTestId('c-menu'));
    expect(screen.getAllByRole('radio')).toHaveLength(24);
    expect(screen.getByTestId('c-p1-status').textContent).toBe('Not open yet');
    expect(screen.getByRole('radio', { name: 'Place 1. Not open yet' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('c-p5'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('c-search'), { target: { value: 'cote' } });
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('data-testid'))).toEqual(['c-p3']);
    fireEvent.change(screen.getByTestId('c-search'), { target: { value: 'nowhere' } });
    expect(screen.getByTestId('c-none').textContent).toBe('None for nowhere');
    expect(foldForSearch('Türkiye')).toBe('turkiye');
  });

  it('a drop-down search finds names that start with what was typed, never letters inside a word (rule "search")', async () => {
    const { Choice } = await import('../src');
    const labels = ['Comorian, Ndzwani (Shindzuani)', 'Comorian, Ngazidja (Shingazidja)', 'Danish', 'Dari', 'Dutch', 'German', ...Array.from({ length: 18 }, (_, i) => `Other ${i}`)];
    const options = labels.map((label, i) => ({ value: `l${i}`, label, keywords: i === 5 ? 'Deutsch' : undefined }));
    wrap(<Choice label="Language" value={null} onChange={vi.fn()} options={options} search={{ label: 'Search languages', empty: (q) => `None for ${q}` }} testID="c" />);
    fireEvent.click(screen.getByTestId('c-menu'));
    const shown = () => screen.getAllByRole('radio').map((r) => r.getAttribute('data-testid'));
    fireEvent.change(screen.getByTestId('c-search'), { target: { value: 'd' } });
    expect(shown()).toEqual(['c-l2', 'c-l3', 'c-l4']);
    fireEvent.change(screen.getByTestId('c-search'), { target: { value: 'de' } });
    expect(shown()).toEqual(['c-l5']);
    fireEvent.change(screen.getByTestId('c-search'), { target: { value: 'ndz' } });
    expect(shown()).toEqual(['c-l0']);
  });

  it('an open drop-down keeps its field on top with a fold-back chevron, and folds without choosing (owner, 2026-12-10)', async () => {
    const { Choice } = await import('../src');
    const onChange = vi.fn();
    const options = ['Anyone', 'Women', 'Men', 'Non-binary people'].map((label) => ({ value: label.toLowerCase(), label }));
    wrap(<Choice label="Who" value="anyone" onChange={onChange} options={options} layout="menu" testID="c" />);
    const field = () => screen.getByTestId('c-menu');
    expect(field().getAttribute('aria-expanded')).toBe('false');
    expect(within(field()).getByTestId('icon-expand')).toBeTruthy();
    fireEvent.click(field());
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(field().getAttribute('aria-expanded')).toBe('true');
    expect(within(field()).getByTestId('icon-collapse')).toBeTruthy();
    fireEvent.click(field());
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a drop-down of 10 or fewer has no search box (menu-order: search from 11)', async () => {
    const { Choice } = await import('../src');
    const options = Array.from({ length: 10 }, (_, i) => ({ value: `p${i}`, label: `Place ${i}` }));
    wrap(<Choice label="Country" value="p0" onChange={() => undefined} options={options} search={{ label: 'Search', empty: () => '' }} testID="c" />);
    fireEvent.click(screen.getByTestId('c-menu'));
    expect(screen.queryByTestId('c-search')).toBeNull();
  });

  it('Row opens with the whole row and mirrors its arrow right to left', async () => {
    const { Row } = await import('../src');
    const onPress = vi.fn();
    render(<ThemeProvider preference="light" direction="rtl"><Row title="Security" detail="Devices" onPress={onPress} /></ThemeProvider>);
    fireEvent.click(screen.getByRole('link', { name: 'Security. Devices' }));
    expect(onPress).toHaveBeenCalled();
    expect((screen.getByTestId('icon-forward') as HTMLElement).style.transform).toContain('scaleX(-1)');
  });

  it('Banner announces its message', async () => {
    const { Banner } = await import('../src');
    wrap(<Banner tone="warning" icon="offline" message="You're offline." testID="b" />);
    expect(screen.getByTestId('b').getAttribute('aria-live')).toBe('polite');
  });
});

describe('names and handles (W3)', () => {
  it('HandleField keeps a fixed @, types small letters and offers up to three suggestions', async () => {
    const { HandleField } = await import('../src');
    const onChange = vi.fn();
    wrap(
      <HandleField
        label="Username"
        value="ama"
        onChangeText={onChange}
        status={{ state: 'problem', message: 'That username is taken. Try one of these.', suggestions: ['ama.k', 'ama_ng', 'ama2026', 'extra'] }}
        suggestionsLabel="Try one of these"
      />,
    );
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: '@Ama Mensah' } });
    expect(onChange).toHaveBeenLastCalledWith('amamensah');
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['@ama.k', '@ama_ng', '@ama2026']);
    fireEvent.click(screen.getByRole('button', { name: '@ama_ng' }));
    expect(onChange).toHaveBeenLastCalledWith('ama_ng');
    expect(screen.getByLabelText('Username').getAttribute('aria-invalid')).toBe('true');
  });

  it('NameLabel shows the plain word on first mention and gives voices the spoken form', async () => {
    const { NameLabel, spokenLabel } = await import('../src');
    wrap(<NameLabel name="YuhWork" />);
    const el = screen.getByText('YuhWork (Services)');
    expect(el.getAttribute('aria-label')).toBe('You-Work, Services');
    expect(spokenLabel('YuhWork', 'Servicios')).toBe('You-Work, Servicios');
    expect(() => spokenLabel('YuhNothing')).toThrow(/not in the names register/);
  });

  it('PersonName shows the chosen name with @username, never a real name', async () => {
    const { PersonName } = await import('../src');
    wrap(<PersonName displayName="Ama" username="ama.mensah" fallback="Add a name" />);
    expect(screen.getByRole('heading', { name: 'Ama' })).toBeTruthy();
    // Shown with break chances after full stops (never mid-word), read and copied as the plain handle.
    const handle = screen.getByText((t) => t.replace(/\u200B/g, '') === '@ama.mensah');
    expect(handle.textContent).toBe('@ama.\u200Bmensah');
  });

  it('Skeleton draws only shapes from the placeholders register', async () => {
    const { placeholders } = await import('@yuhshi/registers');
    for (const shape of ['list', 'record', 'form', 'text']) expect(placeholders.skeletonShapes).toContain(shape);
  });

  it('Skeleton is hidden from screen readers', async () => {
    const { Skeleton } = await import('../src');
    wrap(<Skeleton shape="list" />);
    expect(screen.getByTestId('skeleton-list').getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Logo (Master Blueprint 16.15)', () => {
  it('shows the full logo where it is at least 96 px wide, the emblem otherwise, and the right file for the theme', async () => {
    const { Logo } = await import('../src');
    const { logoAt } = await import('@yuhshi/brand');
    render(<ThemeProvider preference="dark" direction="rtl"><Logo surface="splash" height={40} /></ThemeProvider>);
    const logo = screen.getByTestId('yuhshi-logo');
    expect(logo.getAttribute('aria-label')).toBe('YuhShi');
    expect(logo.style.transform).toBe('');
    expect(logoAt('splash', 'dark', 40)).toMatchObject({ name: 'logo-dark' });
    expect(logoAt('app-header', 'light', 22).kind).toBe('emblem-small');
    // The YuhShi logo is 1222 wide for 315 high: from 25 px high it is at least 96 px wide (97 px), so the full logo.
    expect(logoAt('app-header', 'light', 25).kind).toBe('logo');
    expect(logoAt('app-header', 'light', 25).width).toBeGreaterThanOrEqual(96);
  });
});
