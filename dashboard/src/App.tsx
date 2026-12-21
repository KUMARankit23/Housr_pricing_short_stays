import { useEffect, useState, FC } from 'react'
import { Sidebar } from './components/layout/Sidebar'
import { TopBar } from './components/layout/TopBar'
import { Header } from './components/layout/Header'
import { PageIntro } from './components/layout/PageIntro'
import { Overview } from './pages/Overview'
import { PropertyPricing } from './pages/PropertyPricing'
import { PropertyManagement } from './pages/PropertyManagement'
import { HistoricalAnalytics } from './pages/HistoricalAnalytics'
import { PricingIntelligence } from './pages/PricingIntelligence'
import { CollectionLogs } from './pages/CollectionLogs'
import { Settings } from './pages/Settings'
import { Ratings } from './pages/Ratings'
import { CompSets } from './pages/CompSets'
import { Loader } from './components/auth/Loader'
import { SignIn } from './components/auth/SignIn'
import { useAuth, setOn401Handler } from './hooks/useAuth'
import { useEmbedSignIn } from './hooks/useEmbedSignIn'
import { useEmbed } from './hooks/useEmbed'
import { usePhone } from './hooks/usePhone'
import { StayDateProvider } from './hooks/useStayDate'
import { PropertyFilterProvider } from './hooks/usePropertyFilter'
import { PropertyFilterBar } from './components/layout/PropertyFilterBar'
import type { PriceGapRow } from './lib/metrics'
import { FORECAST_PAGE, HOME_PAGE, MAIN_TABS, PAGES, isPageId, pageFromHash, type PageId } from './lib/pageMeta'
import { SimplePrices } from './pages/SimplePrices'
import { SimpleCompetitors } from './pages/SimpleCompetitors'
import { SimpleReviews } from './pages/SimpleReviews'
import { Home } from './pages/Home'
import { Forecast } from './pages/Forecast'
import './styles/home.css'
import { useNavHistory } from './hooks/useNavHistory'
import './App.css'

function readPageId(): PageId {
  return pageFromHash(window.location.hash)
}

const App: FC = () => {
  const { state: authState, error: authError, checkSession } = useAuth()
  const [currentPage, setCurrentPage] = useState<PageId>(readPageId)
  const back = useNavHistory()
  // Inside the founder dashboard's frame (?embed=1): no sidebar, that page is the navigation.
  const embed = useEmbed()
  // Phones: the sidebar turns into the bar on top and carries the night and the city itself.
  const phone = usePhone()

  // Set up 401 handler to redirect to sign-in
  useEffect(() => {
    setOn401Handler(() => {
      checkSession();
    });
  }, [checkSession]);

  useEffect(() => {
    const syncPage = () => setCurrentPage(readPageId())
    window.addEventListener('hashchange', syncPage)
    if (!window.location.hash) window.location.hash = HOME_PAGE
    return () => window.removeEventListener('hashchange', syncPage)
  }, [])

  const handlePageChange = (pageId: string) => {
    if (!isPageId(pageId)) return
    setCurrentPage(pageId)
    if (window.location.hash !== `#${pageId}`) {
      window.location.hash = pageId
    }
  }

  const openPropertyDetail = (property: PriceGapRow) => {
    const params = new URLSearchParams({
      property: property.property,
      city: property.city,
      checkin: property.checkin
    })
    window.location.hash = `overview?${params.toString()}`
  }

  const closePropertyDetail = () => {
    window.location.hash = 'overview'
  }

  const renderPage = () => {
    switch (currentPage) {
      case 'home':
        return <Home onOpenPage={handlePageChange} />
      case 'forecast':
        return <Forecast />
      case 'prices':
        return <SimplePrices />
      case 'comps':
        return <SimpleCompetitors />
      case 'reviews':
        return <SimpleReviews />
      case 'overview':
        return (
          <Overview
            onViewAll={() => handlePageChange('logs')}
            onOpenProperty={openPropertyDetail}
            onCloseProperty={closePropertyDetail}
          />
        )
      case 'pricing':
        return <PropertyPricing />
      case 'management':
        return <PropertyManagement />
      case 'analytics':
        return <HistoricalAnalytics />
      case 'intelligence':
        return <PricingIntelligence />
      case 'compsets':
        return <CompSets />
      case 'ratings':
        return <Ratings />
      case 'logs':
        return <CollectionLogs />
      case 'settings':
        return <Settings />
      default:
        return <Home onOpenPage={handlePageChange} />
    }
  }

  const page = PAGES[currentPage]

  const handleRefresh = () => {
    window.location.reload()
  }

  const handleSignInSuccess = () => {
    checkSession();
  }

  // Inside the Housr founder dashboard's frame the sign-in is handed over by that page.
  useEmbedSignIn(authState === 'anon', checkSession)

  const handleSignOut = () => {
    checkSession();
  }

  // Loading state
  if (authState === 'loading') {
    return <Loader isLoading={true} />
  }

  // Error state
  if (authState === 'error') {
    return (
      <Loader
        isLoading={false}
        error={authError}
        onRetry={checkSession}
      />
    )
  }

  // Not authenticated - show sign-in
  if (authState === 'anon') {
    return <SignIn onSuccess={handleSignInSuccess} />
  }

  // Authenticated - show dashboard
  return (
    <StayDateProvider>
    <PropertyFilterProvider>
    <div className="hb-app" data-embed={embed || undefined}>
      {/* The same look as the founder dashboard's "Short-stay pricing" tab: the pages on the left
          (in the frame, the founder page's own sidebar does that), one slim bar on top with the
          night, the city and the last check, the page under it. */}
      {!embed && <Sidebar currentPage={currentPage} onPageChange={handlePageChange} onRefresh={handleRefresh} onSignOut={handleSignOut} />}
      {(embed || !phone) && <TopBar hideNight={currentPage === FORECAST_PAGE} />}
      {currentPage === HOME_PAGE ? (
        <main className="hb-body">
          <PropertyFilterBar currentPage={currentPage} onPageChange={handlePageChange} />
          {renderPage()}
        </main>
      ) : (
        <div className="hb-body hb-body-page">
          <Header title={page.title} beta={page.beta} back={back} showSearch compact />
          <PropertyFilterBar currentPage={currentPage} onPageChange={handlePageChange} />
          <main className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {/* The simple tables skip the banner: just the page itself. */}
            {page.id !== FORECAST_PAGE && !MAIN_TABS.includes(page.id) && <PageIntro key={page.id} page={page} />}
            {renderPage()}
          </main>
        </div>
      )}
    </div>
    </PropertyFilterProvider>
    </StayDateProvider>
  )
}

export default App
