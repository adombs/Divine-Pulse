import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { CompanionGate } from "./components/CompanionPair";
import { applyAppearance, loadAppearance } from "./appearance";
import "./styles.css";
import "./safe-area.css";
import { blockFileNavigation } from "./fileDrop";
import { markSidewaysScroll } from "./tableScroll";

blockFileNavigation();

// Apply the saved theme and font before the first paint (the hook keeps it in sync after).
applyAppearance(loadAppearance());

markSidewaysScroll(document);
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary><CompanionGate><App /></CompanionGate></ErrorBoundary>
  </StrictMode>,
);
