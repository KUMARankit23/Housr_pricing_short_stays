import { useEffect, useState, FC } from 'react'
import { Sidebar } from './components/layout/Sidebar'
import { Header } from './components/layout/Header'
import { Overview } from './pages/Overview'
import { PropertyPricing } from './pages/PropertyPricing'
import { PropertyManagement } from './pages/PropertyManagement'
import { HistoricalAnalytics } from './pages/HistoricalAnalytics'
import { PricingIntelligence } from './pages/PricingIntelligence'
import { CollectionLogs } from './pages/CollectionLogs'
import { Settings } from './pages/Settings'
import { Ratings } from './pages/Ratings'
import { Loader } from './components/auth/Loader'
import { SignIn } from './components/auth/SignIn'
import { useAuth, setOn401Handler } from './hooks/useAuth'
import { StayDateProvider } from './hooks/useStayDate'
import type { PriceGapRow } from './lib/metrics'
import './App.css'

const pageIds = [
  'overview',
  'pricing',
  'management',
  'analytics',
  'intelligence',
  'ratings',
  'logs',
  'settings'
] as const

type PageId = typeof pageIds[number]

function readPageId(): PageId {
  const pageId = window.location.hash.slice(1).split('?')[0]
  return pageIds.includes(pageId as PageId) ? pageId as PageId : 'overview'
}

const App: FC = () => {
  const { state: authState, user, error: authError, checkSession } = useAuth()
  const [currentPage, setCurrentPage] = useState<PageId>(readPageId)

  // Set up 401 handler to redirect to sign-in
  useEffect(() => {
    setOn401Handler(() => {
      checkSession();
    });
  }, [checkSession]);

  useEffect(() => {
    const syncPage = () => setCurrentPage(readPageId())
    window.addEventListener('hashchange', syncPage)
    if (!window.location.hash) window.location.hash = 'overview'
    return () => window.removeEventListener('hashchange', syncPage)
  }, [])

  const handlePageChange = (pageId: string) => {
    if (!pageIds.includes(pageId as PageId)) return
    setCurrentPage(pageId as PageId)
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
      case 'ratings':
        return <Ratings />
      case 'logs':
        return <CollectionLogs />
      case 'settings':
        return <Settings />
      default:
        return <Overview />
    }
  }

  const getPageTitle = () => {
    const titles: Record<string, string> = {
      overview: 'Dashboard Overview',
      pricing: 'Property Pricing',
      management: 'Property Management',
      analytics: 'Historical Analytics',
      intelligence: 'Pricing Intelligence',
      ratings: 'Ratings & Reviews',
      logs: 'Collection Logs',
      settings: 'Settings & Configuration'
    }
    return titles[currentPage] || 'Dashboard'
  }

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
    <div className="flex h-screen bg-canvas">
      <Sidebar currentPage={currentPage} onPageChange={handlePageChange} />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header
          title={getPageTitle()}
          onRefresh={handleRefresh}
          userRole={user?.role || 'user'}
          onSignOut={handleSignOut}
        />
        <main className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {renderPage()}
        </main>
      </div>
    </div>
    </StayDateProvider>
  )
}

export default App
