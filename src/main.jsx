import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import AppErrorBoundary from "./AppErrorBoundary.jsx";
import WindowBar from "./ui/WindowBar.jsx";
import { installRuntimeDiagnosticHandlers, captureRuntimeDiagnostic, reportInterfaceReady } from "./runtimeDiagnostics.js";
import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow/latin-700.css";
import "@fontsource/anton/latin-400.css";
import "@fontsource/caveat/latin-700.css";
import "@fontsource/dm-serif-display/latin-400.css";
import "./ui/ui.css";
import "./ui/hubs.css";
import "./ui/motion.css";
import { openWithAnimation } from "./ui/opening.js";
import { bundledFonts } from "./engine/fonts.js";

bundledFonts();

installRuntimeDiagnosticHandlers();

// Sits beside <App />, so the effect only runs when the whole interface rendered without an error.
function ReadySignal() {
  useEffect(() => {
    // Two frames later the first drawing is on the screen.
    const frame = requestAnimationFrame(() => requestAnimationFrame(reportInterfaceReady));
    return () => cancelAnimationFrame(frame);
  }, []);
  return null;
}

const mountNode = document.getElementById("root");
if (!mountNode) {
  const error = new Error("O elemento raiz #root não existe em index.html.");
  captureRuntimeDiagnostic(error, { source: "application-entry" });
  const fallback = document.createElement("main");
  fallback.style.cssText = "min-height:100vh;display:grid;place-items:center;background:#101010;color:#f4f4f4;font:14px Segoe UI,Arial;padding:24px";
  fallback.textContent = "O Edit Master não encontrou a área de inicialização da interface. Verifique a instalação e tente reinstalar o aplicativo.";
  document.body.replaceChildren(fallback);
} else {
  createRoot(mountNode).render(
    <React.StrictMode>
      <AppErrorBoundary><App /><ReadySignal /></AppErrorBoundary>
      <WindowBar />
    </React.StrictMode>
  );
  // It is only decoration: whatever goes wrong with it, the program is already open.
  openWithAnimation().catch(() => {});
}
