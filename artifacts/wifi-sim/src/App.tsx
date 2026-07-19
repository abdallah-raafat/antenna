import { Route, Switch, Router as WouterRouter } from 'wouter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';

import Layout from '@/components/layout';
import Home from '@/pages/home';
import Guide from '@/pages/guide';
import About from '@/pages/about';
import Reports from '@/pages/reports';
import SimulatorWorkflow from '@/pages/simulator/workflow';
import Stage0 from '@/pages/simulator/stage0';
import Stage1 from '@/pages/simulator/stage1';
import Stage2 from '@/pages/simulator/stage2';
import Stage3 from '@/pages/simulator/stage3';
import NotFound from '@/pages/not-found';
import { AuthProvider } from '@/auth/AuthProvider';
import AuthGate from '@/auth/AuthGate';
import AccountPage from '@/pages/platform/profile';
import WorkspacePage from '@/pages/platform/workspace';
import PlatformHubPage from '@/pages/platform/hub';
import CommunityPage from '@/pages/platform/community';
import SupportPage from '@/pages/platform/support';
import AdminPage from '@/pages/platform/admin';
import LoginStatisticsPage from '@/pages/platform/login-statistics';
import SessionsPage from '@/pages/platform/sessions';
import { PrivacyPage, TermsPage } from '@/pages/platform/legal';
import { useAuth } from '@/auth/AuthProvider';
import type { ReactNode } from 'react';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function PlanGate({ minimum, children }: { minimum: "basic" | "pro"; children: ReactNode }) {
  const { session } = useAuth();
  const rank = { free: 0, basic: 1, pro: 2 };
  if (rank[session?.plan ?? "free"] < rank[minimum]) return <div className="rounded-xl border border-primary/20 bg-card/70 p-8"><h1 className="text-xl font-bold text-white">{minimum === "pro" ? "Pro" : "Basic"} access required</h1><p className="my-3 text-sm text-muted-foreground">This capability is protected by your plan on both the interface and server.</p><a className="text-primary underline" href="/account">View plans and redeem an invitation</a></div>;
  return <>{children}</>;
}

const ProtectedReports = () => <PlanGate minimum="pro"><Reports /></PlanGate>;
const ProtectedStage2 = () => <PlanGate minimum="basic"><Stage2 /></PlanGate>;
const ProtectedStage3 = () => <PlanGate minimum="pro"><Stage3 /></PlanGate>;

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/guide" component={Guide} />
        <Route path="/about" component={About} />
        <Route path="/reports" component={ProtectedReports} />
        <Route path="/platform" component={PlatformHubPage} />
        <Route path="/workspace" component={WorkspacePage} />
        <Route path="/community" component={CommunityPage} />
        <Route path="/support" component={SupportPage} />
        <Route path="/account" component={AccountPage} />
        <Route path="/sessions" component={SessionsPage} />
        <Route path="/admin" component={AdminPage} />
        <Route path="/admin/login-statistics" component={LoginStatisticsPage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/simulator/start" component={SimulatorWorkflow} />
        <Route path="/simulator/stage-0" component={Stage0} />
        <Route path="/simulator" component={Stage1} />
        <Route path="/simulator/stage-1" component={Stage1} />
        <Route path="/simulator/stage-2" component={ProtectedStage2} />
        <Route path="/simulator/stage-3" component={ProtectedStage3} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <AuthProvider>
            <AuthGate><Router /></AuthGate>
          </AuthProvider>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
