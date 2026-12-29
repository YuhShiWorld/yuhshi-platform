import { iconSvg } from '@yuhshi/icons';
import { brand, fusion, lightTheme, neutral } from '@yuhshi/tokens';
import { licensing as R, type LicenceKind } from '@yuhshi/registers/market';
import styles from './licensing.module.css';

const sign = (name: 'check' | 'close') => ({ __html: iconSvg(name).replace(/role="img" aria-label="[^"]*"/, 'aria-hidden="true"').replace(/<title>.*?<\/title>/, '') });
/** What a licence allows and what it doesn't (registers/market.v1.json licensing.says), said in words as well as signs. */
export function LicenceSays({ kind }: { kind: Exclude<LicenceKind, 'own'> }) {
  const line = (yes: boolean) => (what: string) => (
    <li key={what} className={yes ? styles.yes : styles.no}>
      <span dangerouslySetInnerHTML={sign(yes ? 'check' : 'close')} />
      <span><span className={styles.said}>{yes ? 'Allowed: ' : 'Not allowed: '}</span>{what}</span>
    </li>
  );
  return <ul className={styles.says}>{R.says[kind].yes.map(line(true))}{R.says[kind].no.map(line(false))}</ul>;
}

/** The brand's own colours, dark enough to stand beside each other. */
const C = { sun: brand.horizon, clay: lightTheme.pulse.text, leaf: lightTheme.connection.text, night: brand.universe, coral: brand.pulse, earth: lightTheme.horizon.text, spirit: brand.spirit, violet: fusion.violet, white: neutral.white, paper: neutral.cloudGrey };
/** Five things makers sell, drawn here: a weave, a song, a photo, drawings and a typeface. Decoration only. */
export function LicenceArt() {
  const weave = Array.from({ length: 48 }, (_, i) => {
    const [x, y] = [i % 8, Math.floor(i / 8)];
    const fill = [C.sun, C.clay, C.leaf, C.night][(x * 3 + y * 5) % 4];
    return (x + y) % 2 ? <rect key={i} x={x * 20} y={y * 20} width={20} height={20} fill={fill} /> : [0, 5, 10, 15].map((k) => <rect key={`${i}-${k}`} x={x * 20} y={y * 20 + k} width={20} height={2.6} fill={fill} />);
  });
  const tile = (key: string, children: React.ReactNode) => <svg key={key} viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice">{children}</svg>;
  return (
    <div className={styles.art} aria-hidden="true">
      {tile('weave', <><rect width={160} height={120} fill={C.paper} />{weave}</>)}
      {tile('song', <><rect width={160} height={120} fill={C.night} /><circle cx={108} cy={36} r={22} fill={C.coral} /><path d="M0 92q40-34 80-14t80-10v52H0z" fill={C.leaf} />{Array.from({ length: 22 }, (_, i) => { const h = Math.round(8 + Math.abs(Math.sin(i * 1.7) * 34)); return <rect key={i} x={8 + i * 6.6} y={74 - h / 2} width={3} height={h} rx={1.5} fill={C.white} />; })}</>)}
      {tile('photo', <><rect width={160} height={120} fill={C.sun} /><circle cx={58} cy={50} r={17} fill={C.white} /><path d="M0 78l34-18 30 16 36-30 60 34v40H0z" fill={C.clay} /><path d="M0 96q80-22 160 0v24H0z" fill={C.night} /></>)}
      {tile('birds', <><rect width={160} height={120} fill={C.paper} />{[0, 1, 2, 3, 4, 5].map((i) => <g key={i} transform={`translate(${12 + (i % 3) * 50} ${14 + Math.floor(i / 3) * 52})`}><path d="M0 24q14-28 34-16-4 24-24 22z" fill={[C.clay, C.spirit, C.earth][i % 3]} /><path d="M34 9l7 1-6 4z" fill={C.sun} /></g>)}</>)}
      {tile('font', <><rect width={160} height={120} fill={C.violet} /><text x={80} y={88} textAnchor="middle" fontWeight={700} fontSize={82} fill={C.white}>Aß</text></>)}
    </div>
  );
}
