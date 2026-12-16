import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "./index.css";
import Layout from "@/components/Layout";
const BudgetStudio = lazy(() => import("@/pages/BudgetStudio"));
const CampaignDetail = lazy(() => import("@/pages/CampaignDetail"));
const Campaigns = lazy(() => import("@/pages/Campaigns"));
const Compliance = lazy(() => import("@/pages/Compliance"));
const Evidence = lazy(() => import("@/pages/Evidence"));
const Experiments = lazy(() => import("@/pages/Experiments"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const Overview = lazy(() => import("@/pages/Overview"));
const System = lazy(() => import("@/pages/System"));

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Overview /> },
      { path: "/campaigns", element: <Campaigns /> },
      { path: "/campaigns/:id", element: <CampaignDetail /> },
      { path: "/budget", element: <BudgetStudio /> },
      { path: "/experiments", element: <Experiments /> },
      { path: "/compliance", element: <Compliance /> },
      { path: "/evidence", element: <Evidence /> },
      { path: "/evidence/:id", element: <Evidence /> },
      { path: "/system", element: <System /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
