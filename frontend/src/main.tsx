import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { applyAppearance, loadAppearance } from "./appearance";
import "./styles.css";
import { blockFileNavigation } from "./fileDrop";
import { isMiniWindow } from "./miniBattle";

const MiniBattle = lazy(() => import("./components/battle/MiniBattle").then((module) => ({ default: module.MiniBattle })));

blockFileNavigation();

// Apply the saved theme and font before the first paint (the hook keeps it in sync after).
applyAppearance(loadAppearance());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>{isMiniWindow(location.search) ? <Suspense fallback={null}><MiniBattle /></Suspense> : <App />}</ErrorBoundary>
  </StrictMode>,
);
