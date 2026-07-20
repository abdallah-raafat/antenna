import { Route, Switch, Router as WouterRouter } from "wouter";
import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

import Layout from "@/components/layout";
import { AuthProvider } from "@/auth/AuthProvider";
import AuthGate from "@/auth/AuthGate";
import BootScreen from "@/components/BootScreen";

const Home = lazy(() => import("@/pages/home"));
const Guide = lazy(() => import("@/pages/guide"));
const About = lazy(() => import("@/pages/about"));
const Reports = lazy(() => import("@/pages/reports"));
const SimulatorWorkflow = lazy(() => import("@/pages/simulator/workflow"));
const Stage0 = lazy(() => import("@/pages/simulator/stage0"));
const Stage1 = lazy(() => import("@/pages/simulator/stage1"));
const Stage2 = lazy(() => import("@/pages/simulator/stage2"));
const Stage3 = lazy(() => import("@/pages/simulator/stage3"));
const NotFound = lazy(() => import("@/pages/not-found"));
const AccountPage = lazy(() => import("@/pages/platform/profile"));
const WorkspacePage = lazy(() => import("@/pages/platform/workspace"));
const PlatformHubPage = lazy(() => import("@/pages/platform/hub"));
const CommunityPage = lazy(() => import("@/pages/platform/community"));
const SupportPage = lazy(() => import("@/pages/platform/support"));
const AdminPage = lazy(() => import("@/pages/platform/admin"));
const LoginStatisticsPage = lazy(
  () => import("@/pages/platform/login-statistics"),
);
const SessionsPage = lazy(() => import("@/pages/platform/sessions"));
const PrivacyPage = lazy(() =>
  import("@/pages/platform/legal").then((module) => ({
    default: module.PrivacyPage,
  })),
);
const TermsPage = lazy(() =>
  import("@/pages/platform/legal").then((module) => ({
    default: module.TermsPage,
  })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function Router() {
  return (
    <Layout>
      <Suspense fallback={<BootScreen />}>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/guide" component={Guide} />
          <Route path="/about" component={About} />
          <Route path="/reports" component={Reports} />
          <Route path="/platform" component={PlatformHubPage} />
          <Route path="/workspace" component={WorkspacePage} />
          <Route path="/community" component={CommunityPage} />
          <Route path="/support" component={SupportPage} />
          <Route path="/account" component={AccountPage} />
          <Route path="/sessions" component={SessionsPage} />
          <Route path="/admin" component={AdminPage} />
          <Route
            path="/admin/login-statistics"
            component={LoginStatisticsPage}
          />
          <Route path="/privacy" component={PrivacyPage} />
          <Route path="/terms" component={TermsPage} />
          <Route path="/simulator/start" component={SimulatorWorkflow} />
          <Route path="/simulator/stage-0" component={Stage0} />
          <Route path="/simulator" component={Stage1} />
          <Route path="/simulator/stage-1" component={Stage1} />
          <Route path="/simulator/stage-2" component={Stage2} />
          <Route path="/simulator/stage-3" component={Stage3} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </Layout>
  );
}

function App() {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      storageKey="spark_squad_theme"
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <AuthProvider>
              <AuthGate>
                <Router />
              </AuthGate>
            </AuthProvider>
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
