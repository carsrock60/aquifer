import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { AquiferController } from "../hooks/useAquifer";
import type { GameMode } from "../engine/types";
import {
  CUSTOM_LIMITS,
  DAILY_CONFIG,
  PRESETS,
  densityPercent,
  maxMinesFor,
  sanitizeConfig,
} from "../engine/presets";
import { BrandMark, IconClose, IconSliders, IconSpeaker } from "./Icons";

interface HeaderProps {
  controller: AquiferController;
  inspectorOpen: boolean;
  onOpenInspector: () => void;
}

const PRESET_MODES: GameMode[] = ["beginner", "intermediate", "expert"];

interface CustomDraft {
  width: string;
  height: string;
  mines: string;
}

interface CustomPopoverProps {
  initial: CustomDraft;
  onClose: () => void;
  onDeploy: (draft: CustomDraft) => void;
}

function CustomPopover({ initial, onClose, onDeploy }: CustomPopoverProps) {
  const [draft, setDraft] = useState<CustomDraft>(initial);
  const widthRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    widthRef.current?.focus();
    widthRef.current?.select();
  }, []);

  const safeConfig = sanitizeConfig({
    width: Number.parseInt(draft.width, 10) || CUSTOM_LIMITS.minWidth,
    height: Number.parseInt(draft.height, 10) || CUSTOM_LIMITS.minHeight,
    mines: Number.parseInt(draft.mines, 10) || CUSTOM_LIMITS.minMines,
  });
  const ceiling = maxMinesFor(safeConfig.width, safeConfig.height);
  const density = densityPercent(safeConfig);
  const sliderValue = Math.min(CUSTOM_LIMITS.maxDensity, Math.max(1, Math.round(density)));

  function updateWidth(raw: string) {
    setDraft((current) => {
      const nextWidth = sanitizeConfig({
        width: Number.parseInt(raw, 10) || CUSTOM_LIMITS.minWidth,
        height: Number.parseInt(current.height, 10) || CUSTOM_LIMITS.minHeight,
        mines: Number.parseInt(current.mines, 10) || CUSTOM_LIMITS.minMines,
      });
      const limit = maxMinesFor(nextWidth.width, nextWidth.height);
      const currentMines = Number.parseInt(current.mines, 10) || CUSTOM_LIMITS.minMines;
      return { ...current, width: raw, mines: String(Math.min(currentMines, limit)) };
    });
  }

  function updateHeight(raw: string) {
    setDraft((current) => {
      const next = sanitizeConfig({
        width: Number.parseInt(current.width, 10) || CUSTOM_LIMITS.minWidth,
        height: Number.parseInt(raw, 10) || CUSTOM_LIMITS.minHeight,
        mines: Number.parseInt(current.mines, 10) || CUSTOM_LIMITS.minMines,
      });
      const limit = maxMinesFor(next.width, next.height);
      const currentMines = Number.parseInt(current.mines, 10) || CUSTOM_LIMITS.minMines;
      return { ...current, height: raw, mines: String(Math.min(currentMines, limit)) };
    });
  }

  function normalizeFields() {
    setDraft((current) => ({
      ...current,
      width: String(safeConfig.width),
      height: String(safeConfig.height),
      mines: String(safeConfig.mines),
    }));
  }

  function handleDensity(value: number) {
    const total = safeConfig.width * safeConfig.height;
    const mines = Math.max(1, Math.min(ceiling, Math.round((value / 100) * total)));
    setDraft((current) => ({ ...current, mines: String(mines) }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onDeploy({ ...draft, width: String(safeConfig.width), height: String(safeConfig.height), mines: String(safeConfig.mines) });
  }

  return (
    <motion.div
      className="custom-popover"
      role="dialog"
      aria-label="Custom field"
      id="custom-field-popover"
      initial={{ opacity: 0, y: -8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.98 }}
      transition={{ type: "spring", stiffness: 460, damping: 34 }}
    >
      <div className="popover-head">
        <div>
          <p className="eyebrow">CUSTOM FIELD</p>
          <h2 className="popover-title">Pick your board</h2>
        </div>
        <button type="button" className="icon-button small" onClick={onClose} aria-label="Close custom field">
          <IconClose size={15} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="popover-form">
        <div className="form-row two">
          <label className="field">
            <span className="field-label">
              WIDTH <span className="field-range">8—40</span>
            </span>
            <input
              ref={widthRef}
              className="mono-input"
              type="number"
              inputMode="numeric"
              min={CUSTOM_LIMITS.minWidth}
              max={CUSTOM_LIMITS.maxWidth}
              value={draft.width}
              onChange={(event) => updateWidth(event.target.value)}
              onBlur={normalizeFields}
            />
          </label>
          <label className="field">
            <span className="field-label">
              HEIGHT <span className="field-range">8—24</span>
            </span>
            <input
              className="mono-input"
              type="number"
              inputMode="numeric"
              min={CUSTOM_LIMITS.minHeight}
              max={CUSTOM_LIMITS.maxHeight}
              value={draft.height}
              onChange={(event) => updateHeight(event.target.value)}
              onBlur={normalizeFields}
            />
          </label>
        </div>

        <div className="form-row two align-end">
          <label className="field">
            <span className="field-label">
              MINES <span className="field-range">MAX {ceiling}</span>
            </span>
            <input
              className="mono-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={ceiling}
              value={draft.mines}
              onChange={(event) => setDraft((current) => ({ ...current, mines: event.target.value }))}
              onBlur={normalizeFields}
            />
          </label>
          <div className="field">
            <span className="field-label">
              DENSITY <span className="field-range accent">{density.toFixed(1)}%</span>
            </span>
            <input
              className="range-input"
              type="range"
              min={1}
              max={CUSTOM_LIMITS.maxDensity}
              step={1}
              value={sliderValue}
              onChange={(event) => handleDensity(Number(event.target.value))}
              aria-label="Mine density percentage"
            />
          </div>
        </div>

        <div className="popover-actions">
          <p className="popover-note">A fresh seed is drawn for every field.</p>
          <motion.button type="submit" className="primary-button" whileTap={{ scale: 0.96 }}>
            New field
          </motion.button>
        </div>
      </form>
    </motion.div>
  );
}

export function Header({ controller, inspectorOpen, onOpenInspector }: HeaderProps) {
  const { game, prefs, dailyRecord, dailyStreak, startGame, setPreference, deployCustom, notify } = controller;
  const [customOpen, setCustomOpen] = useState(false);
  const customAnchorRef = useRef<HTMLDivElement>(null);
  const customButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!customOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (customAnchorRef.current && !customAnchorRef.current.contains(event.target as Node)) {
        setCustomOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCustomOpen(false);
        customButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [customOpen]);

  function selectMode(mode: GameMode) {
    setCustomOpen(false);
    startGame({ mode, engine: game.engine === "rng" ? "rng" : "logic" });
  }

  function buildCustomInitial(): CustomDraft {
    if (game.mode === "custom") {
      return {
        width: String(game.config.width),
        height: String(game.config.height),
        mines: String(game.config.mines),
      };
    }
    // Start from the Medium (Intermediate) preset: 18 × 14, 40 mines.
    const medium = PRESETS.intermediate;
    return { width: String(medium.width), height: String(medium.height), mines: String(medium.mines) };
  }

  function handleDeploy(draft: CustomDraft) {
    const config = sanitizeConfig({
      width: Number.parseInt(draft.width, 10),
      height: Number.parseInt(draft.height, 10),
      mines: Number.parseInt(draft.mines, 10),
    });
    deployCustom(config, game.engine === "rng" ? "rng" : "logic");
    setCustomOpen(false);
    notify(`Custom field — ${config.width} × ${config.height} / ${config.mines} mines. Click any square.`, "info");
  }

  const dailyState = dailyRecord?.won ? "solved" : dailyRecord ? "missed" : "open";
  const dailySummary = `${densityPercent(DAILY_CONFIG).toFixed(1)}% density`;

  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand" aria-label="Aquifer — field instrument">
          <span className="brand-mark">
            <BrandMark size={26} />
          </span>
          <span className="brand-name">AQUIFER</span>
        </div>

        <nav className="mode-rail" aria-label="Game mode">
          {PRESET_MODES.map((mode) => {
            const preset = PRESETS[mode as keyof typeof PRESETS];
            const active = game.mode === mode;
            return (
              <motion.button
                key={mode}
                type="button"
                className={`mode-tab ${active ? "is-active" : ""}`}
                aria-pressed={active}
                onClick={() => selectMode(mode)}
                whileTap={{ scale: 0.96 }}
                title={`New ${preset.label} field — ${preset.short} / ${preset.mines} mines`}
              >
                <span className="mode-body">
                  <span className="mode-name">{preset.label}</span>
                  <span className="mode-sub">{preset.short}</span>
                </span>
                {active ? <motion.span layoutId="mode-tab-underline" className="mode-underline" aria-hidden="true" /> : null}
              </motion.button>
            );
          })}

          <motion.button
            type="button"
            className={`mode-tab mode-daily ${game.mode === "daily" ? "is-active" : ""}`}
            aria-pressed={game.mode === "daily"}
            onClick={() => selectMode("daily")}
            whileTap={{ scale: 0.96 }}
            title={`Daily — ${dailySummary}, ${dailyState}, streak ${dailyStreak}`}
          >
            <span className="mode-body">
              <span className="mode-name">Daily</span>
              <span className="mode-sub">UTC SEED · {DAILY_CONFIG.width}×{DAILY_CONFIG.height}</span>
            </span>
            {game.mode === "daily" ? <motion.span layoutId="mode-tab-underline" className="mode-underline" aria-hidden="true" /> : null}
          </motion.button>

          <div className="custom-anchor" ref={customAnchorRef}>
            <motion.button
              ref={customButtonRef}
              type="button"
              className={`mode-tab mode-custom ${game.mode === "custom" ? "is-active" : ""}`}
              aria-pressed={game.mode === "custom"}
              aria-expanded={customOpen}
              aria-haspopup="dialog"
              aria-controls="custom-field-popover"
              onClick={() => setCustomOpen((open) => !open)}
              whileTap={{ scale: 0.96 }}
              title="Custom field — choose width, height, and mines"
            >
              <span className="mode-body">
                <span className="mode-name">Custom</span>
                <span className="mode-sub">{game.mode === "custom" ? `${game.config.width}×${game.config.height}` : "SIZE"}</span>
              </span>
              {game.mode === "custom" ? <motion.span layoutId="mode-tab-underline" className="mode-underline" aria-hidden="true" /> : null}
            </motion.button>
            <AnimatePresence>
              {customOpen ? (
                <CustomPopover
                  initial={buildCustomInitial()}
                  onClose={() => {
                    setCustomOpen(false);
                    customButtonRef.current?.focus();
                  }}
                  onDeploy={handleDeploy}
                />
              ) : null}
            </AnimatePresence>
          </div>
        </nav>

        <div className="header-actions">
          <motion.button
            type="button"
            className={`icon-button top-action ${prefs.sound ? "" : "is-muted"}`}
            onClick={() => setPreference("sound", !prefs.sound)}
            aria-label={prefs.sound ? "Mute sound effects" : "Enable sound effects"}
            aria-pressed={!prefs.sound}
            whileTap={{ scale: 0.9 }}
            title={prefs.sound ? "Sound on" : "Sound muted"}
          >
            <IconSpeaker size={18} muted={!prefs.sound} />
          </motion.button>
          <motion.button
            type="button"
            className={`inspector-button ${inspectorOpen ? "is-active" : ""}`}
            onClick={onOpenInspector}
            aria-label="Open advanced panel"
            aria-expanded={inspectorOpen}
            aria-controls="inspector-drawer"
            whileTap={{ scale: 0.96 }}
            title="Advanced — statistics, engine, controls, backups"
          >
            <IconSliders size={16} />
            <span>Advanced</span>
          </motion.button>
        </div>
      </div>
    </header>
  );
}
