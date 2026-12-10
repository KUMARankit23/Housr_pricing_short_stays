// Rate-plan text of all 22 Housr letsbook.me pages for the night 10-11 Dec 2026, read live
// on 10 Dec ~11:00 IST. Six properties were sold out that night (every plan "Sold Out").
const P = (name, noRooms, plans) => ({ name, text: (noRooms ? 'Rooms available from\n' + noRooms + '\nUpdate your check-in to view available rooms.\n' : '') + plans.map(([s, p, t, f, st]) => `${s ? '₹' + s + '\n' : ''}₹${p}\nTotal for 1 Night\n+ ₹${t} Taxes & fees\nTotal for stay ₹${f} incl. taxes & fees\n${st}\n`).join('') });
const O = 'Select Room', X = 'Sold Out';
const LIVE = [
  P('Housr Q City', '', [['1,100.00','950.00','47.50','997.50',O],['1,200.00','1,050.00','52.50','1,102.50',O]]),
  P('Housr Wakad', '13 Dec', [['1,714.29','1,414.29','70.72','1,485.01',X],['1,857.14','1,557.14','77.86','1,635.00',X],['3,400.00','3,100.00','155.00','3,255.00',X],['3,600.00','3,300.00','165.00','3,465.00',X]]),
  P('Housr 78 Madhapur', '', [[null,'1,700.00','85.00','1,785.00',O],[null,'1,900.00','95.00','1,995.00',O]]),
  P('Housr Sector 42', '', [['2,499.00','2,309.00','115.46','2,424.46',O],[null,'2,499.00','124.96','2,623.96',O]]),
  P('Housr 38 Kondapur', '', [[null,'2,350.00','117.50','2,467.50',O],[null,'2,500.00','125.00','2,625.00',O]]),
  P('Housr 50 Sia Life', '11 Dec', [[null,'1,700.00','85.00','1,785.00',X],[null,'1,800.00','90.00','1,890.00',X]]),
  P('Housr Coliving South City-I', '', [[null,'1,700.00','85.00','1,785.00',O]]),
  P('Vizag', '', [[null,'1,100.00','55.00','1,155.00',O],[null,'1,250.00','62.50','1,312.50',O]]),
  P('Housr 49 Spaze IT', '', [[null,'1,900.00','95.00','1,995.00',O],[null,'2,000.00','100.00','2,100.00',O],[null,'1,900.00','95.00','1,995.00',X],[null,'2,000.00','100.00','2,100.00',X]]),
  P('HSR-1', '', [[null,'1,700.00','85.00','1,785.00',O],[null,'1,800.00','90.00','1,890.00',O]]),
  P('Housr 38 Medanta', '', [[null,'1,300.00','65.00','1,365.00',O],[null,'1,450.00','72.50','1,522.50',O],[null,'1,400.00','70.00','1,470.00',X],[null,'1,550.00','77.50','1,627.50',X]]),
  P('Housr Phase 1', '11 Dec', [[null,'2,450.00','122.50','2,572.50',X],[null,'2,700.00','135.00','2,835.00',X],[null,'2,999.00','149.96','3,148.96',X]]),
  P('Housr 36 Coliving', '12 Dec', [[null,'1,999.00','99.96','2,098.96',X],[null,'2,399.00','119.96','2,518.96',X]]),
  P('Housr 45 Veriezon', '', [[null,'2,000.00','100.00','2,100.00',O],[null,'2,499.00','124.96','2,623.96',O],[null,'2,000.00','100.00','2,100.00',X],[null,'2,200.00','110.00','2,310.00',X]]),
  P('Housr 47 SS Plaza', '', [[null,'1,999.00','99.96','2,098.96',O],[null,'2,399.00','119.96','2,518.96',O]]),
  P('Housr Malibu Town', '', [[null,'2,000.00','100.00','2,100.00',O],[null,'2,399.00','119.96','2,518.96',O]]),
  P('Housr Homes 28 Mega Mall', '11 Dec', [[null,'2,200.00','110.00','2,310.00',X]]),
  P('Housr 24 Koramangala', '11 Dec', [[null,'2,000.00','100.00','2,100.00',X],[null,'2,200.00','110.00','2,310.00',X]]),
  P('Housr Benson', '', [[null,'4,599.00','229.96','4,828.96',O]]),
  P('Housr Garrett', '', [[null,'2,499.00','124.96','2,623.96',O]]),
  P('Housr Karen', '', [[null,'2,500.00','125.00','2,625.00',O],[null,'2,999.00','149.96','3,148.96',O]]),
  P('Housr 43 DLF Gachibowli', '', [[null,'1,700.00','85.00','1,785.00',O],[null,'1,800.00','90.00','1,890.00',O]])
];
const EXPECTED_SOLD = new Set(['Housr Wakad','Housr 50 Sia Life','Housr Phase 1','Housr 36 Coliving','Housr Homes 28 Mega Mall','Housr 24 Koramangala']);
module.exports = { LIVE, EXPECTED_SOLD };
