import { trail } from '@yuhshi/registers';

/** The breadcrumb trail from the breadcrumb register (search visibility framework, section 2). */
export function Breadcrumbs({ pageId, lang }: { pageId: string; lang: string }) {
  const crumbs = trail(pageId, lang);
  return (
    <nav aria-label="Breadcrumb" className="crumbs">
      <ol>
        {crumbs.map((c, i) => (
          <li key={c.id}>{i < crumbs.length - 1 ? <a href={c.href}>{c.label}</a> : <span aria-current="page">{c.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}
