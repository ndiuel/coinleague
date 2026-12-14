import { lazy, Suspense, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
import { LoadingPage } from "./components/ui";
import { PhantomProvider } from "./lib/phantom";
import { SessionProvider } from "./lib/session";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";

const Landing = lazy(() => import("./pages/Landing").then((module) => ({ default: module.Landing })));
const Leagues = lazy(() => import("./pages/Leagues").then((module) => ({ default: module.Leagues })));
const LeagueDetail = lazy(() => import("./pages/LeagueDetail").then((module) => ({ default: module.LeagueDetail })));
const PortfolioBuilder = lazy(() => import("./pages/PortfolioBuilder").then((module) => ({ default: module.PortfolioBuilder })));
const CreateLeague = lazy(() => import("./pages/CreateLeague").then((module) => ({ default: module.CreateLeague })));
const JoinPage = lazy(() => import("./pages/JoinPage").then((module) => ({ default: module.JoinPage })));
const Dashboard = lazy(() => import("./pages/Dashboard").then((module) => ({ default: module.Dashboard })));
const GlobalLeaderboard = lazy(() => import("./pages/GlobalLeaderboard").then((module) => ({ default: module.GlobalLeaderboard })));
const Demo = lazy(() => import("./pages/Demo").then((module) => ({ default: module.Demo })));
const WalletPage = lazy(() => import("./pages/WalletPage").then((module) => ({ default: module.WalletPage })));
const Rules = lazy(() => import("./pages/Rules").then((module) => ({ default: module.Rules })));
const Admin = lazy(() => import("./pages/Admin").then((module) => ({ default: module.Admin })));
const NotFound = lazy(() => import("./pages/NotFound").then((module) => ({ default: module.NotFound })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 15_000,
    },
    mutations: {
      retry: 0,
    },
  },
});

function withPage(node: ReactNode) {
  return <Suspense fallback={<LoadingPage label="Loading" />}>{node}</Suspense>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <PhantomProvider>
            <SessionProvider>
              <BrowserRouter>
                <ErrorBoundary>
                  <Routes>
                    <Route element={<Layout />}>
                      <Route index element={withPage(<Landing />)} />
                      <Route path="leagues" element={withPage(<Leagues />)} />
                      <Route path="leagues/:id" element={withPage(<LeagueDetail />)} />
                      <Route path="leagues/:id/portfolio" element={withPage(<PortfolioBuilder />)} />
                      <Route path="create" element={withPage(<CreateLeague />)} />
                      <Route path="join/:code" element={withPage(<JoinPage />)} />
                      <Route path="dashboard" element={withPage(<Dashboard />)} />
                      <Route path="leaderboard" element={withPage(<GlobalLeaderboard />)} />
                      <Route path="demo" element={withPage(<Demo />)} />
                      <Route path="wallet" element={withPage(<WalletPage />)} />
                      <Route path="rules" element={withPage(<Rules />)} />
                      <Route path="admin" element={withPage(<Admin />)} />
                      <Route path="*" element={withPage(<NotFound />)} />
                    </Route>
                  </Routes>
                </ErrorBoundary>
              </BrowserRouter>
            </SessionProvider>
          </PhantomProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
