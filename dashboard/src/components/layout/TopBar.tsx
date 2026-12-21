import { useStayDate } from '../../hooks/stayDateContext';
import { relativeDayLabel } from '../../lib/stayDate';
import { CheckedStatus, CityList, NightStepper } from './Sidebar';

/**
 * The slim bar above every page: the night, the city filter and when prices were last checked.
 * The same bar the Housr founder dashboard shows in its "Short-stay pricing" tab (which frames
 * this site with ?embed=1), so the site and that tab look the same. On phones the sidebar turns
 * into the top bar and carries these three itself, so this bar is not shown there.
 * `hideNight`: the page shows many nights at once (Forecast), so choosing one would do nothing.
 */
export const TopBar: React.FC<{ hideNight?: boolean }> = ({ hideNight = false }) => {
  const stay = useStayDate();
  const tag = relativeDayLabel(stay.night, stay.today);

  return (
    <header className="hb-topbar" aria-label="Night, city and last check">
      {!hideNight && (
        <>
          <div className="hb-tb-night">
            <NightStepper />
            {tag && <span className="hb-pill hb-pill-full">{tag}</span>}
          </div>
          <span className="hb-tb-sep" aria-hidden="true" />
        </>
      )}
      <CityList />
      <CheckedStatus />
    </header>
  );
};
