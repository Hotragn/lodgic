import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import * as Sentry from "@sentry/react";
import "@fontsource-variable/public-sans";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./tokens.css";
import "./app.css";
import { Landing } from "./pages/Landing";
import { Board } from "./pages/Board";
import { NotFound } from "./pages/NotFound";
import { boardPathFromSearch } from "./lib/links";

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
if (dsn) {
  Sentry.init({
    dsn,
    integrations: [Sentry.browserTracingIntegration(), Sentry.replayIntegration({ maskAllText: false, blockAllMedia: true })],
    tracesSampleRate: 0.5,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1,
    environment: import.meta.env.MODE,
  });
}

// A shared link (/?b=<slug>) opens the board it names.
const shared = boardPathFromSearch(window.location.search, import.meta.env.BASE_URL);
if (shared) window.history.replaceState(null, "", shared);

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Sentry.ErrorBoundary fallback={<p className="fatal">Lodgic hit an error and reported it. Reload the page to try again.</p>}>
      <ConvexProvider client={convex}>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/b/:slug" element={<Board />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </ConvexProvider>
    </Sentry.ErrorBoundary>
  </StrictMode>,
);
