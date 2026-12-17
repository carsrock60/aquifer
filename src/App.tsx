import { useCallback, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useAquifer } from "./hooks/useAquifer";
import { Header } from "./components/Header";
import { HudBar } from "./components/HudBar";
import { GameGrid } from "./components/GameGrid";
import { StatusBar } from "./components/StatusBar";
import { PostMortem } from "./components/PostMortem";
import { Inspector } from "./components/Inspector";
import { IconCheck, IconClose } from "./components/Icons";

export default function App() {
  const controller = useAquifer();
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const closeInspector = useCallback(() => setInspectorOpen(false), []);
  const { toast, game, prefs, notify } = controller;

  return (
    <MotionConfig reducedMotion={prefs.reducedMotion ? "always" : "user"}>
      <div className="app-shell">
        <div className="ambient-glow" aria-hidden="true" />
        <Header
          controller={controller}
          inspectorOpen={inspectorOpen}
          onOpenInspector={() => setInspectorOpen((open) => !open)}
        />

        <main className="workspace">
          <HudBar controller={controller} />
          <GameGrid key={game.id} controller={controller} />
          <PostMortem controller={controller} />
        </main>

        <StatusBar controller={controller} />

        <Inspector controller={controller} open={inspectorOpen} onClose={closeInspector} />

        <div className="toast-region" aria-live="polite" aria-atomic="true">
          <AnimatePresence>
            {toast ? (
              <motion.div
                key={toast.id}
                className={`toast toast-${toast.tone}`}
                role="status"
                initial={{ opacity: 0, y: 14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ type: "spring", stiffness: 420, damping: 30 }}
              >
                <span className="toast-mark" aria-hidden="true">
                  {toast.tone === "success" ? <IconCheck size={13} /> : toast.tone === "error" ? "!" : "i"}
                </span>
                <span>{toast.message}</span>
                <button type="button" className="toast-close" onClick={() => notify("", "info")} aria-label="Dismiss notification">
                  <IconClose size={12} />
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
