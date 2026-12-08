import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/ui/AppShell';
import { PageSkeleton } from '../components/ui/Skeleton';

// Code-split every route screen for crisp initial bundle size and fast Lighthouse loads.
const LandingPage = lazy(() =>
  import('./LandingPage').then((m) => ({ default: m.LandingPage })),
);
const CitizenMapPage = lazy(() =>
  import('../features/map/CitizenMapPage').then((m) => ({ default: m.CitizenMapPage })),
);
const AdminMapPage = lazy(() =>
  import('../features/map/AdminMapPage').then((m) => ({ default: m.AdminMapPage })),
);
const AlertsPage = lazy(() =>
  import('../features/alerts/AlertsPage').then((m) => ({ default: m.AlertsPage })),
);
const ReportPage = lazy(() =>
  import('../features/report/ReportPage').then((m) => ({ default: m.ReportPage })),
);
const CalculatorPage = lazy(() =>
  import('../features/calculator/CalculatorPage').then((m) => ({
    default: m.CalculatorPage,
  })),
);
const SimulatorPage = lazy(() =>
  import('../features/simulator/SimulatorPage').then((m) => ({
    default: m.SimulatorPage,
  })),
);
const AllocationPage = lazy(() =>
  import('../features/allocation/AllocationPage').then((m) => ({
    default: m.AllocationPage,
  })),
);
const AnalyticsPage = lazy(() =>
  import('../features/analytics/AnalyticsPage').then((m) => ({
    default: m.AnalyticsPage,
  })),
);

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppShell>
        <Routes>
          <Route
            path="/"
            element={
              <Suspense
                fallback={
                  <div className="mx-auto max-w-6xl px-5 py-16">
                    <PageSkeleton />
                  </div>
                }
              >
                <LandingPage />
              </Suspense>
            }
          />

          <Route
            path="/citizen/map"
            element={
              <Suspense fallback={<PageSkeleton variant="map" />}>
                <CitizenMapPage />
              </Suspense>
            }
          />
          <Route
            path="/citizen/alerts"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <AlertsPage />
              </Suspense>
            }
          />
          <Route
            path="/citizen/report"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <ReportPage />
              </Suspense>
            }
          />
          <Route
            path="/citizen/calculator"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <CalculatorPage />
              </Suspense>
            }
          />

          <Route
            path="/admin/map"
            element={
              <Suspense fallback={<PageSkeleton variant="map" />}>
                <AdminMapPage />
              </Suspense>
            }
          />
          <Route
            path="/admin/simulator"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <SimulatorPage />
              </Suspense>
            }
          />
          <Route
            path="/admin/allocation"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <AllocationPage />
              </Suspense>
            }
          />
          <Route
            path="/admin/analytics"
            element={
              <Suspense fallback={<PageSkeleton variant="analytics" />}>
                <AnalyticsPage />
              </Suspense>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}
