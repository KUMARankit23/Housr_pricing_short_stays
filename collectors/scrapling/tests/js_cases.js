// Prints booking-page cases as JSON with the extension's own answer for each (extension/parse.js),
// so the Python reader can be checked against it: node tests/js_cases.js
const path = require('path');
const ext = path.join(__dirname, '..', '..', '..', 'extension');
const Parse = require(path.join(ext, 'parse.js'));
const { LIVE } = require(path.join(ext, 'test', 'fixtures', 'letsbook-2026-12-10.js'));

const plan = (strike, price, tax, total, status) =>
  `${strike ? '₹' + strike + '\n' : ''}₹${price}\nTotal for 1 Night\n+ ₹${tax} Taxes & fees\nTotal for stay ₹${total} incl. taxes & fees\n${status}\n`;
const incl = (amount, tax, status, unit = 'Total for 1 Night') => `₹${amount}\n${unit}\n₹${tax} Taxes & fees included\n${status}\n`;

const cases = LIVE.map((L) => ({ name: 'live 10 Dec: ' + L.name, text: L.name + '\n' + L.text }));
cases.push(
  // Live 11 Dec 2026 HSR-1: "taxes included" layout, every plan sold out
  { name: 'HSR-1 sold out (taxes included layout)', text: 'HSR-1\nRooms available from\n12 Dec\nUpdate your check-in to view available rooms.\n' +
    incl('1,785.00', '85.00', 'Sold Out') + incl('1,890.00', '90.00', 'Sold Out') + incl('2,100.00', '100.00', 'Sold Out') },
  { name: 'HSR-1 half loaded (no labels yet)', text: 'HSR-1\n' + incl('1,785.00', '85.00', '') + incl('1,890.00', '90.00', '') },
  { name: 'taxes included, open', text: 'Benson\n' + incl('4,828.96', '229.96', 'Select Room') },
  { name: 'Best Deal box (Total for 1 Room)', text: 'Deal\n' + incl('2,623.96', '124.96', 'Select Room', 'Total for 1 Room\n•\n1 Night') },
  { name: 'only the Suite sold out', text: plan(null, '1,500.00', '75.00', '1,575.00', 'Select Room') + plan(null, '3,000.00', '150.00', '3,150.00', 'Sold Out') },
  { name: 'cheapest sold out, dearer open', text: plan(null, '1,200.00', '60.00', '1,260.00', 'Sold Out') + plan(null, '1,400.00', '70.00', '1,470.00', 'Select Room') },
  { name: 'struck price kept as listed', text: plan('1,714.29', '1,414.29', '70.72', '1,485.01', 'Select Room') },
  { name: 'total does not add up', text: '₹1,414.29\nTotal for 1 Night\n+ ₹70.72 Taxes & fees\nTotal for stay ₹9,999.00 incl. taxes & fees\nSelect Room\n' },
  { name: 'rooms available from, no plans', text: 'Housr Wakad\nRooms available from\n14 Dec\nUpdate your check-in to view available rooms.\n' },
  { name: 'nothing loaded', text: 'Housr Wakad\nLoading...\n' },
  { name: 'older one-line layout', text: 'Accommodation Only\n₹1,100.00\nTotal for 1 Room\n•\n1 Night\n+ ₹55.00 Taxes & fees\nTotal for stay\n₹1,155.00\nincl. taxes\nSelect Room\n' },
);

const out = cases.map((c) => {
  const soldOut = Parse.isNotAvailable(c.text, 'housr');
  const offer = soldOut ? null : Parse.extractOffer(c.text, 'housr');
  return { ...c, js: soldOut ? { status: 'sold_out' } : offer ? { status: 'price', ...offer } : { status: 'no_price' } };
});
process.stdout.write(JSON.stringify(out));
