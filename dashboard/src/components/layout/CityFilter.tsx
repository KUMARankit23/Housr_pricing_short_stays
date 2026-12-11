import { MapPin } from 'lucide-react';
import { usePropertyFilter } from '../../hooks/propertyFilterContext';
import { CITIES, TRACKED_PROPERTIES, cityOfProperty } from '../../lib/portfolio';

/** How many of our properties are in each city. */
const COUNT = new Map(CITIES.map(city => [city, TRACKED_PROPERTIES.filter(name => cityOfProperty(name) === city).length]));

/**
 * The global city filter, under the tabs on every page: "All cities · Bangalore 2 · Gurugram 7 …".
 * Choosing a city narrows every page (prices, competitors, reviews, charts) to that city.
 */
export const CityFilter: React.FC = () => {
  const { city, setCity } = usePropertyFilter();
  return (
    <nav aria-label="City" className="city-filter">
      <div className="city-filter-inner">
        <span className="city-filter-label"><MapPin aria-hidden="true" size={16} /> City</span>
        <div className="city-filter-chips" role="group" aria-label="Choose a city">
          <button type="button" className="chip" aria-pressed={!city} onClick={() => setCity(null)}>
            All cities <span className="city-filter-count">{TRACKED_PROPERTIES.length}</span>
          </button>
          {CITIES.map(name => (
            <button key={name} type="button" className="chip" aria-pressed={city === name} onClick={() => setCity(city === name ? null : name)}>
              {name} <span className="city-filter-count">{COUNT.get(name)}</span>
            </button>
          ))}
        </div>
      </div>
    </nav>
  );
};
