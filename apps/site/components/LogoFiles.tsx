import { darkTheme, lightTheme } from '@yuhshi/tokens';
import styles from './company.module.css';

const LOGOS = [
  { file: 'yuhshi-logo-light', name: 'Full logo, for light backgrounds', on: lightTheme, width: 260, ratio: 1222 / 315 },
  { file: 'yuhshi-logo-dark', name: 'Full logo, for dark backgrounds', on: darkTheme, width: 260, ratio: 1222 / 315 },
  { file: 'yuhshi-emblem-light', name: 'Emblem, for light backgrounds', on: lightTheme, width: 120, ratio: 362 / 267 },
  { file: 'yuhshi-emblem-dark', name: 'Emblem, for dark backgrounds', on: darkTheme, width: 120, ratio: 362 / 267 },
] as const;

/** The official logos to download, each on the background it is made for, and how to use them (claude/logo-files.md). */
export function LogoFiles() {
  return (
    <>
        <p>Use them to write about YuhShi. SVG stays sharp at every size; PNG works everywhere.</p>
        <ul className={styles.logos}>
          {LOGOS.map((l) => (
            <li key={l.file}>
              <div className={styles.stage} style={{ background: l.on.background.main }}>
                <img src={`/brand/${l.file}.svg`} alt={`YuhShi: ${l.name.toLowerCase()}`} width={l.width} height={Math.round(l.width / l.ratio)} loading="lazy" decoding="async" />
              </div>
              <h3>{l.name}</h3>
              <div className={styles.links}>
                <a href={`/brand/${l.file}.svg`} download aria-label={`${l.name}: SVG`}>SVG</a>
                <a href={`/brand/${l.file}.png`} download aria-label={`${l.name}: PNG`}>PNG</a>
              </div>
            </li>
          ))}
        </ul>
        <h3>Please</h3>
        <ul>
          <li>Keep the logo’s shape, colours and spacing. Don’t redraw, stretch, turn or mirror it.</li>
          <li>Use the full logo from 96 pixels wide. Smaller than that, use the emblem.</li>
          <li>Leave clear space around it, and choose the file made for your background.</li>
          <li>Don’t use it in a way that looks as if YuhShi made or approved your product.</li>
        </ul>
    </>
  );
}
