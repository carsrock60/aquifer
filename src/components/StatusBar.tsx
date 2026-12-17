import type { AquiferController } from "../hooks/useAquifer";
import { PRESETS } from "../engine/presets";

interface StatusBarProps {
  controller: AquiferController;
}

function statusMessage(controller: AquiferController): { kicker: string; text: string } {
  const { game, dailyRecord } = controller;
  if (game.hint) {
    return { kicker: "HINT", text: game.hint.explanation };
  }
  if (game.generationError) {
    return { kicker: "ENGINE", text: `${game.generationError} Click any square to try again.` };
  }
  switch (game.status) {
    case "generating":
      return {
        kicker: "ENGINE",
        text: game.engine === "logic" ? "Growing a verified no-guess field around your click." : "Shuffling a fresh field around your click.",
      };
    case "idle":
      return {
        kicker: "READY",
        text: "Click any square to start — your first click grows a wide, organic clearing.",
      };
    case "playing": {
      if (game.paused) return { kicker: "PAUSED", text: "Timer paused while the tab is hidden. Come back to resume." };
      if (game.mode === "daily" && dailyRecord?.won) {
        return { kicker: "DAILY", text: "Today's Daily is already solved. This run will not replace your recorded time." };
      }
      if (game.board?.logicFallback) {
        return {
          kicker: "FIELD OPEN",
          text: "This dense field exceeded the no-guess attempt budget and used a safe-opening fallback.",
        };
      }
      return {
        kicker: "FIELD OPEN",
        text: "Right-click to flag · click a satisfied number to chord · press H for a hint.",
      };
    }
    case "won":
      return { kicker: "CLEARED", text: "Field cleared. Copy your result or start a new field." };
    case "lost":
      return { kicker: "DETONATED", text: "A mine went off. Start a new field for a fresh seed and a clean board." };
  }
}

export function StatusBar({ controller }: StatusBarProps) {
  const { game, prefs } = controller;
  const message = statusMessage(controller);
  const modeHint =
    game.mode === "daily"
      ? `DAILY ${game.dailyDate ?? ""}`
      : game.mode === "custom"
        ? `CUSTOM / ${game.config.width}×${game.config.height} / ${game.config.mines}`
        : `${PRESETS[game.mode].label.toUpperCase()} / ${PRESETS[game.mode].short}`;

  return (
    <footer className="status-bar" aria-label="Status and field notes">
      <div className={`status-message ${game.hint ? "is-hint" : ""}`} role="status" aria-live="polite">
        <span className="status-kicker">{message.kicker}</span>
        <span className="status-text">{message.text}</span>
      </div>
      <div className="status-meta">
        <span className="status-meta-item seed-item" title="A new seed is drawn for every new field — share the link to replay this exact board">
          SEED <span className="status-strong">{game.seedLabel}</span>
        </span>
        <span className="status-meta-sep" aria-hidden="true">/</span>
        <span className="status-meta-item">{modeHint}</span>
        <span className="status-meta-sep hide-narrow" aria-hidden="true">/</span>
        <span className="status-meta-item hide-narrow">
          {prefs.inputMode === "reveal" ? "CLICK REVEAL · RIGHT-CLICK FLAG" : "CLICK FLAG · RIGHT-CLICK REVEAL"}
        </span>
      </div>
    </footer>
  );
}
