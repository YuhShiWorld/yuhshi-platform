import { href } from '@yuhshi/registers';
import { services, type ServiceId } from '../lib/services';
import { PAGE } from './Learn';
import page from './learn.module.css';
import styles from './partners.module.css';
import { PublicPage } from './PublicPage';

/** One service for businesses or for people who earn: what it is, the way in, how it goes and what never happens (lib/services.ts). */
export function ServicePage({ id, lang }: { id: ServiceId; lang: string }) {
  const s = services[id];
  return (
    <PublicPage pageId={id} className={`${PAGE} ${styles.service}`} lang={lang} title={s.title}>
      <div className={page.page}>
        <p className="lead">{s.lead}</p>
        <ul className={styles.ways}>
          {s.cards.map((c) => (
            <li key={c.title} className="blog-card" data-part="card">
              <h2>{c.title}</h2>
              {c.big ? <p className={styles.share}>{c.big}</p> : null}
              <p>{c.words}</p>
              <ul>{c.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </li>
          ))}
        </ul>
        {s.door ? (
          <div className={page.group}>
            <a className="button primary" href={s.door.to}>{s.door.label}</a>
            <p className="blog-meta">{s.door.note}</p>
          </div>
        ) : null}
        {s.parts.map((x) => (
          <section key={x.title}>
            <h2>{x.title}</h2>
            <ul>{x.points.map((p) => <li key={p}>{p}</li>)}</ul>
          </section>
        ))}
        <section>
          <h2>See also</h2>
          <ul>{s.beside.map((b) => <li key={b.page}><a href={href(b.page, lang)}>{b.label}</a></li>)}</ul>
        </section>
      </div>
    </PublicPage>
  );
}
