/**
 * The one "Meet someone now" row for YuhHop's places across YuhShi (open build list B9): the Keep ups row (anywhere)
 * and each country page ("Meet someone from Ghana now", which starts YuhHop with that country chosen). One part, so
 * every place says the same and opens YuhHop the same way; the YuhWorld card and YuhHome's card keep their own look.
 * Never on your own country's page, since YuhHop is always across borders, and never for teen accounts' YuhHop,
 * which YuhHop itself refuses with the age check.
 */
import { Row } from '@yuhshi/ui';
import { useApp } from '../context';
import { canMeetFrom, meetFrom } from './meet-now';

export function MeetSomeoneNow({ open, country = null, testID = 'meet-now' }: { open: () => void; country?: string | null; testID?: string }) {
  const { w, snap } = useApp();
  const own = snap.me?.country;
  if (country !== null && !canMeetFrom(country, own)) return null;
  return (
    <Row
      icon="video"
      title={country ? w.t('now.meetFromNow', { country: w.country(country) }) : w.t('now.meetNowRow')}
      detail={w.t('now.meetNowDetail')}
      onPress={() => {
        meetFrom(country);
        open();
      }}
      testID={testID}
    />
  );
}
