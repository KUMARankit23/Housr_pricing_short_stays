import { useStayDate } from '../../hooks/stayDateContext';
import { relativeDayLabel } from '../../lib/stayDate';
import { CheckedStatus, CityList, NightStepper } from './Sidebar';

/**
 * Embed mode (inside the founder dashboard's frame): the sidebar's three working parts in one slim
 * row above the page: the night, the city filter and when prices were last checked. The logo, Home,
 * "More", Refresh, theme and sign out are the host page's business there.
 */
export const EmbedBar: React.FC = () => {
  const stay = useStayDate();
  const tag = relativeDayLabel(stay.night, stay.today);

  return (
    <header className="hb-embedbar" aria-label="Night, city and last check">
      <div className="hb-eb-night">
        <NightStepper />
        {tag && <span className="hb-pill hb-pill-full">{tag}</span>}
      </div>
      <span className="hb-eb-sep" aria-hidden="true" />
      <CityList />
      <CheckedStatus />
    </header>
  );
};
