import { TAGLINE } from '@yuhshi/contracts';
import { footerModel, href } from '@yuhshi/registers';
import { CopyrightLine } from './CopyrightLine';

/**
 * The one footer model (Placeholder and Footer Framework, Part 2), built from the placements,
 * names and address registers. Only live pages appear; empty columns are left out.
 */
export function Footer({ lang }: { lang: string }) {
  const { columns, legal } = footerModel(lang);
  return (
    <footer className="foot" aria-label="Footer">
      <a href={href('home', lang)} className="foot-logo">
        <picture>
          <source srcSet="/brand/yuhshi-logo-dark.svg" media="(prefers-color-scheme: dark)" />
          <img src="/brand/yuhshi-logo-light.svg" alt="YuhShi" height={32} />
        </picture>
      </a>
      <p className="tagline">{TAGLINE}</p>
      {columns.length > 0 && (
        <nav className="foot-columns" aria-label="Footer links">
          {columns.map((c) => (
            <section key={c.id}>
              <h2>{c.label}</h2>
              <ul>
                {c.links.map((l) => (
                  <li key={l.id}>
                    <a href={l.href}>{l.label}</a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      )}
      <div className="legal">
        <CopyrightLine />
        {legal.length > 0 && (
          <ul>
            {legal.map((l) => (
              <li key={l.id}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </footer>
  );
}
