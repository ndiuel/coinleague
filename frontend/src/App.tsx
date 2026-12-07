import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { WalletProviders } from "./components/WalletProviders";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
import { SessionProvider } from "./lib/session";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import { Admin } from "./pages/Admin";
import { CreateLeague } from "./pages/CreateLeague";
import { Dashboard } from "./pages/Dashboard";
import { Demo } from "./pages/Demo";
import { GlobalLeaderboard } from "./pages/GlobalLeaderboard";
import { JoinPage } from "./pages/JoinPage";
import { Landing } from "./pages/Landing";
import { LeagueDetail } from "./pages/LeagueDetail";
import { Leagues } from "./pages/Leagues";
import { NotFound } from "./pages/NotFound";
import { PortfolioBuilder } from "./pages/PortfolioBuilder";
import { Rules } from "./pages/Rules";
import { WalletPage } from "./pages/WalletPage";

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

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <WalletProviders>
            <SessionProvider>
              <BrowserRouter>
                <ErrorBoundary>
                <Routes>
                  <Route element={<Layout />}>
                    <Route index element={<Landing />} />
                    <Route path="leagues" element={<Leagues />} />
                    <Route path="leagues/:id" element={<LeagueDetail />} />
                    <Route path="leagues/:id/portfolio" element={<PortfolioBuilder />} />
                    <Route path="create" element={<CreateLeague />} />
                    <Route path="join/:code" element={<JoinPage />} />
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="leaderboard" element={<GlobalLeaderboard />} />
                    <Route path="demo" element={<Demo />} />
                    <Route path="wallet" element={<WalletPage />} />
                    <Route path="rules" element={<Rules />} />
                    <Route path="admin" element={<Admin />} />
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Routes>
                </ErrorBoundary>
              </BrowserRouter>
            </SessionProvider>
          </WalletProviders>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
