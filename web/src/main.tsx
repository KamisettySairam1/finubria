import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./app/App";
import { tryAutoReloadOnce } from "./components/ui/AppErrorBoundary";
import "./styles/global.css";
import "./styles/layout.css";
import "./styles/dashboard.css";
import "./styles/features.css";
import "./styles/fuse-layout.css";
import "./styles/notes.css";
import "./styles/mobile-nav.css";
import "./styles/calm-polish.css";
import "./styles/release-v2.css";

// Recover automatically (once) when an open tab requests a lazy JS/CSS chunk
// replaced by a newer deployment — prevents blank pages on old tabs/devices.
window.addEventListener("vite:preloadError", (event) => {
  if (tryAutoReloadOnce()) {
    event.preventDefault();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
