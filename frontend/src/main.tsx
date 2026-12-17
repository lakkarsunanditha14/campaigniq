import "@fontsource-variable/inter";
import "./index.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider, useParams } from "react-router-dom";
import AppShell from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { queryClient } from "@/lib/queries";

const Overview = lazy(() => import("@/pages/Overview"));
const Campaigns = lazy(() => import("@/pages/Campaigns"));
const CampaignWorkspace = lazy(() => import("@/pages/CampaignWorkspace"));
const BudgetOptimizer = lazy(() => import("@/pages/BudgetOptimizer"));
const Experiments = lazy(() => import("@/pages/Experiments"));
const Compliance = lazy(() => import("@/pages/Compliance"));
const DecisionAudit = lazy(() => import("@/pages/DecisionAudit"));
const SystemAnalytics = lazy(() => import("@/pages/SystemAnalytics"));
const NotFound = lazy(() => import("@/pages/NotFound"));

/** Links to the earlier "Evidence" page keep working. */
function EvidenceRedirect() {
  const { id } = useParams();
  return <Navigate replace to={id ? `/audit/${id}` : "/audit"} />;
}

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: "/", element: <Overview /> },
      { path: "/campaigns", element: <Campaigns /> },
      { path: "/campaigns/:id", element: <CampaignWorkspace /> },
      { path: "/budget", element: <BudgetOptimizer /> },
      { path: "/experiments", element: <Experiments /> },
      { path: "/compliance", element: <Compliance /> },
      { path: "/audit", element: <DecisionAudit /> },
      { path: "/audit/:id", element: <DecisionAudit /> },
      { path: "/evidence/:id?", element: <EvidenceRedirect /> },
      { path: "/system", element: <SystemAnalytics /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={250}>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
