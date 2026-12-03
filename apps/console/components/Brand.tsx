import { svg as logoLight } from '@yuhshi/brand/svg/logo-light';
import { svg as logoDark } from '@yuhshi/brand/svg/logo-dark';
import { svg as emblemLight } from '@yuhshi/brand/svg/emblem-light';
import { svg as emblemDark } from '@yuhshi/brand/svg/emblem-dark';

/** The drawing only: the official file with its own title removed, because the lockup carries the name. */
const plain = (xml: string) => xml.replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true" focusable="false"').replace(/<title>[^<]*<\/title>/, '');

/**
 * The staff console's header lockup: the official YuhShi logo (Master Blueprint 16.15), the light or dark file by
 * the screen's theme, and the emblem alone where the full logo would be narrower than 96 px. Never redrawn,
 * never mirrored. A thin divider separates it from the area name, so the area never reads as part of the logo. The
 * pieces are children of the top bar itself, so the compact layout can give the area name a row of its own.
 */
export function Brand({ area }: { area: string }) {
  return (
    <>
      <a className="brand" href="/staff" aria-label="YuhShi staff, start">
        <span className="logo logo-full logo-light" dangerouslySetInnerHTML={{ __html: plain(logoLight) }} />
        <span className="logo logo-full logo-dark" dangerouslySetInnerHTML={{ __html: plain(logoDark) }} />
        <span className="logo logo-emblem logo-light" dangerouslySetInnerHTML={{ __html: plain(emblemLight) }} />
        <span className="logo logo-emblem logo-dark" dangerouslySetInnerHTML={{ __html: plain(emblemDark) }} />
      </a>
      <span className="brand-divider" aria-hidden="true" />
      {/* Beside the logo, not inside its link: in the compact layout it takes the full width below the controls. */}
      <span className="brand-area" data-part="top-bar-title">
        <span className="brand-staff">Staff</span>
        <span className="brand-name">{area}</span>
      </span>
    </>
  );
}

/** The full official logo on its own (sign-in and "nothing here" screens), light or dark by the screen's theme. */
export function Logo({ label = 'YuhShi' }: { label?: string }) {
  return (
    <span className="logo-solo" role="img" aria-label={label}>
      <span className="logo logo-full logo-light" dangerouslySetInnerHTML={{ __html: plain(logoLight) }} />
      <span className="logo logo-full logo-dark" dangerouslySetInnerHTML={{ __html: plain(logoDark) }} />
    </span>
  );
}
