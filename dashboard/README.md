# Housr Pricing Intelligence Dashboard

A professional React dashboard for monitoring hotel pricing across multiple OTA channels (Housr Direct, MakeMyTrip, Goibibo).

## Features

- **Overview Dashboard** - KPI cards, price comparison charts, and pricing insights
- **Property Pricing** - Searchable, filterable table with cross-OTA price comparison
- **Property Management** - CRUD interface for managing properties and OTA URLs
- **Historical Analytics** - Trend charts and price movement analysis
- **Pricing Intelligence** - Advanced insights including:
  - Lowest OTA pricing analysis
  - Housr vs OTA price differences
  - Missing price detection
  - Sold-out channel tracking
  - Unusual price movement detection
- **Collection Logs** - Full audit trail with validation warnings
- **Settings** - Property configuration and system status

## Tech Stack

- **React 19** - UI framework
- **TypeScript** - Type safety
- **Vite** - Build tool and dev server
- **Tailwind CSS** - Styling
- **Recharts** - Charts and visualizations
- **Lucide React** - Icons
- **Google Sheets** - Data source (Phase 2)

## Installation

### Prerequisites
- Node.js 16+ and npm

### Setup

```bash
# Navigate to dashboard directory
cd dashboard

# Install dependencies
npm install

# Start development server
npm run dev
```

The dashboard will open at `http://localhost:5177`

## Project Structure

```
src/
├── components/
│   ├── cards/
│   │   └── KPICard.tsx          # Reusable KPI card component
│   ├── charts/
│   │   ├── PriceComparisonChart.tsx
│   │   └── TrendChart.tsx
│   ├── layout/
│   │   ├── Header.tsx           # Top navigation bar
│   │   └── Sidebar.tsx          # Main navigation
│   └── tables/
│       └── PricingTable.tsx      # Pricing data table
├── pages/
│   ├── Overview.tsx             # Dashboard overview
│   ├── PropertyPricing.tsx      # Pricing comparison table
│   ├── PropertyManagement.tsx   # Property CRUD
│   ├── HistoricalAnalytics.tsx  # Trend analysis
│   ├── PricingIntelligence.tsx  # Advanced insights
│   ├── CollectionLogs.tsx       # Audit trail
│   └── Settings.tsx             # Configuration
├── services/
│   ├── sheetsApi.ts             # Google Sheets API (Phase 2)
│   ├── pricingService.ts        # Business logic
│   └── propertyService.ts       # Property management
├── types/
│   ├── property.ts              # Property interfaces
│   └── pricing.ts               # Pricing interfaces
├── App.jsx                      # Main app with routing
├── main.jsx                     # React entry point
└── index.css                    # Tailwind imports
```

## Commands

```bash
# Development server (auto-reload)
npm run dev

# Production build
npm run build

# Preview production build
npm run preview

# Lint code
npm run lint
```

## Data Structure

### PricingRecord
```typescript
{
  capturedAt: string;        // Timestamp
  checkin: string;           // Check-in date
  checkout?: string;        // Check-out date
  property: string;         // Property name
  city: string;            // City
  site: string;            // OTA: 'housr' | 'makemytrip' | 'goibibo'
  listed: number | null;   // Listed price
  after_discount?: number; // After discount
  coupon_name?: string;    // Coupon code
  coupon_amount?: number;  // Coupon discount
  taxes?: number;          // Tax amount
  final: number | null;    // Final price
  sold_out: 'YES' | 'NO'; // Availability
  mismatch: 'YES' | 'NO'; // Price validation flag
}
```

## Demo Data

The dashboard currently uses mock data sourced from the Chrome extension configuration:
- 13 properties configured
- Sample pricing records for all OTA channels
- Demonstration data clearly labeled with orange warning banners

## Important Notes

### Phase 1 (Current)
- UI design and component structure complete
- All 7 pages implemented
- Mock data for demonstration
- Local functionality only

### Phase 2 (Next)
- Google Sheets API integration
- Real data aggregation from Raw/Summary sheets
- Property CRUD operations persistence
- Real-time data refresh
- Chart interactivity and drill-down

### Data Rules
- Null prices stay null (never convert to 0)
- Sold-out status tracked separately from pricing
- Validation warnings shown instead of silent fixes
- Original captured data kept separate from derived metrics

## Chrome Extension Integration

This dashboard works with the companion Chrome extension that:
- Captures prices from OTA websites
- Saves data to Google Sheets via Apps Script
- Tracks sold-out properties
- Provides local backup storage

## Browser Support

- Chrome/Chromium 90+
- Firefox 88+
- Safari 14+
- Edge 90+

## Performance

- Lazy component loading
- Responsive data tables with sorting
- Optimized Recharts visualizations
- Minimal re-renders with React hooks

## Accessibility

- Semantic HTML structure
- ARIA labels for interactive elements
- Keyboard navigation support
- Color contrast compliance

## Development Notes

- All components are TypeScript-typed
- No prop drilling - isolated component concerns
- API services have clear boundaries for Phase 2
- CSS uses Tailwind utilities (no custom CSS)
- Icons from Lucide React for consistency

## Troubleshooting

**Port 3000 already in use:**
```bash
# Change port in vite.config.ts or use:
npm run dev -- --port 3001
```

**TypeScript errors after installation:**
```bash
# Reinstall dependencies
rm -rf node_modules package-lock.json
npm install
```

**Tailwind CSS not loading:**
- Ensure `npm install` completed successfully
- Check that all CSS files are imported in `src/index.css`
- Restart dev server

## License

Internal use only - Housr Pricing Intelligence Platform

## API and deployment

The dashboard calls the backend at `/api` on its own origin and needs no environment variables.

- **Local:** start the backend (`cd ../backend && npm run dev`). Vite proxies `/api` to `http://localhost:3001`.
- **Vercel:** `vercel.json` rewrites `/api/*` to the backend project, so the session cookie stays first-party.

All requests go through `apiFetch()` in `src/services/api.ts`, which adds the `X-Requested-With` header
the backend requires on writes. See [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md).
