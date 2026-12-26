/** Speaking instead of typing (rule "speak"; registers/speak.v1.json): on the device only, one at a time, off by itself. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import universal from '../../../registers/universal.v1.json';

vi.mock('../src/permissions', () => ({ mayStart: vi.fn(async () => true) }));
import { mayStart } from '../src/permissions';
import { speak as S } from '@yuhshi/registers/speak';
import { speakState, startSpeaking, stopSpeaking } from '../src/speak';

const made: Fake[] = [];
let state = 'available';
class Fake {
  static available = vi.fn(async () => state);
  static install = vi.fn(async () => true);
  processLocally?: boolean;
  lang = '';
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  constructor() { made.push(this); }
  say(...words: string[]) { this.onresult?.({ resultIndex: 0, results: words.map((t) => ({ isFinal: true, 0: { transcript: t } })) }); }
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const ear = () => ({ onOn: vi.fn(), onWords: vi.fn(), onEnd: vi.fn() });

beforeEach(() => { vi.useFakeTimers(); made.length = 0; state = 'available'; vi.stubGlobal('SpeechRecognition', Fake); (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = Fake; vi.mocked(mayStart).mockResolvedValue(true); });
afterEach(() => { stopSpeaking(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('rule "speak"', () => {
  it('is in the shared rules', () => expect(universal.rules.map((r) => r.id)).toContain('speak'));
  it('is offered only where the device does it itself', async () => {
    expect(await speakState('en')).toBe('ready');
    state = 'downloadable';
    expect(await speakState('en')).toBe('fetch');
    expect(Fake.install).not.toHaveBeenCalled();
    state = 'unavailable';
    expect(await speakState('en')).toBe('no');
  });
  it('listens on the device, gives everything heard so far, and stops after a pause', async () => {
    const e = ear();
    startSpeaking('fr', e);
    await settle();
    expect(made[0]).toMatchObject({ lang: 'fr', processLocally: true });
    expect(e.onOn).toHaveBeenCalledOnce();
    made[0]!.say('bonjour', ' tout le monde');
    expect(e.onWords).toHaveBeenLastCalledWith('bonjour tout le monde');
    vi.advanceTimersByTime(S.quietSeconds * 1000 + 1);
    expect(e.onEnd).toHaveBeenCalledWith('done');
    expect(made[0]!.stop).toHaveBeenCalled();
    made[0]!.say('late');
    expect(e.onWords).toHaveBeenCalledOnce();
  });
  it('one box at a time, and Quick hide turns it off', async () => {
    const a = ear(), b = ear();
    startSpeaking('en', a);
    await settle();
    startSpeaking('en', b);
    expect(a.onEnd).toHaveBeenCalledWith('done');
    await settle();
    stopSpeaking();
    expect(b.onEnd).toHaveBeenCalledWith('done');
  });
  it('never opens the microphone after a no', async () => {
    vi.mocked(mayStart).mockResolvedValue(false);
    const e = ear();
    startSpeaking('en', e);
    await settle();
    expect(made).toHaveLength(0);
    expect(e.onEnd).toHaveBeenCalledWith('no');
  });
});
