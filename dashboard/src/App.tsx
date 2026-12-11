import { useEffect, useState, FC } from 'react'
import { TabBar } from './components/layout/TabBar'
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
import { StayDateProvider } from './hooks/useStayDate'
import { PropertyFilterProvider } from './hooks/usePropertyFilter'
import { PropertyFilterBar } from './components/layout/PropertyFilterBar'
import { CityFilter } from './components/layout/CityFilter'
import { LastFetched } from './components/layout/LastFetched'
import type { PriceGapRow } from './lib/metrics'
import { HOME_PAGE, MAIN_TABS, PAGES, isPageId, pageFromHash, type PageId } from './lib/pageMeta'
import { SimplePrices } from './pages/SimplePrices'
import { SimpleCompetitors } from './pages/SimpleCompetitors'
import { SimpleReviews } from './pages/SimpleReviews'
import { useNavHistory } from './hooks/useNavHistory'
import './App.css'

function readPageId(): PageId {
  return pageFromHash(window.location.hash)
}

const App: FC = () => {
  const { state: authState, error: authError, checkSession } = useAuth()
  const [currentPage, setCurrentPage] = useState<PageId>(readPageId)
  const back = useNavHistory()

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
        return <SimplePrices />
    }
  }

  const page = PAGES[currentPage]

  const handleRefresh = () => {
    window.location.reload()
  }

  const handleSignInSuccess = () => {
    checkSession();
  }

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
    <div className="flex h-screen flex-col overflow-hidden bg-canvas">
      <Header
        title={page.title}
        beta={page.beta}
        status={<LastFetched />}
        back={back}
        showSearch
        onRefresh={handleRefresh}
        onSignOut={handleSignOut}
        onHome={() => handlePageChange(HOME_PAGE)}
      />
      <TabBar currentPage={currentPage} onPageChange={handlePageChange} />
      <CityFilter />
      <PropertyFilterBar currentPage={currentPage} onPageChange={handlePageChange} />
      <main className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* The simple tabs skip the banner: just the page itself. */}
        {!MAIN_TABS.includes(page.id) && <PageIntro key={page.id} page={page} />}
        {renderPage()}
      </main>
    </div>
    </PropertyFilterProvider>
    </StayDateProvider>
  )
}

export default App
