import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { AquiferController } from "../hooks/useAquifer";
import type { Preferences } from "../engine/persistence";
import {
  averageWinTime,
  winRate,
  shiftUtcDate,
  currentDailyStreak,
  bestDailyStreak,
} from "../engine/stats";
import { modeLabel } from "../engine/presets";
import { formatDuration, formatPercent, formatRate } from "../engine/formats";
import { IconCheck, IconClose, IconDownload, IconLink, IconUpload } from "./Icons";

type InspectorTab = "statistics" | "controls" | "preferences";

interface InspectorProps {
  controller: AquiferController;
  open: boolean;
  onClose: () => void;
}

const TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: "statistics", label: "Stats" },
  { id: "controls", label: "Controls" },
  { id: "preferences", label: "Settings" },
];

interface ToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function ToggleRow({ title, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className="pref-row">
      <span className="pref-copy">
        <span className="pref-title">{title}</span>
        <span className="pref-description">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className={`switch ${checked ? "is-on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-knob" />
      </button>
    </label>
  );
}

async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    throw new Error("Clipboard unavailable");
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function StatisticsPanel({ controller }: { controller: AquiferController }) {
  const { stats, today, dailyRecord } = controller;
  const overallRate = winRate(stats);
  const avgAll = averageWinTime({ wins: stats.wins, winTimeMs: stats.winTimeMs });
  const streak = currentDailyStreak(stats.daily, today);
  const bestStreak = bestDailyStreak(stats.daily);

  const heatmap = useMemo(() => {
    const days: Array<{ date: string; won: boolean | null }> = [];
    // 12 weeks ending today, laid out as 7 rows × 12 columns.
    for (let offset = 83; offset >= 0; offset -= 1) {
      const date = shiftUtcDate(today, -offset);
      const record = stats.daily[date];
      days.push({ date, won: record ? record.won : null });
    }
    return days;
  }, [stats.daily, today]);

  return (
    <>
      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-label">WIN RATE</span>
          <span className="stat-value">{formatPercent(overallRate, 1)}</span>
          <span className="stat-foot">{stats.wins} of {stats.played} fields</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">AVERAGE WIN</span>
          <span className="stat-value">{avgAll !== null ? formatDuration(avgAll) : "—"}</span>
          <span className="stat-foot">{stats.wins} cleared</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">BEST 3BV/s</span>
          <span className="stat-value">{formatRate(stats.bestB3bvPerSec)}</span>
          <span className="stat-foot">benchmark cells / sec</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">FIELDS WON</span>
          <span className="stat-value">{stats.wins}</span>
          <span className="stat-foot">{stats.losses} detonated</span>
        </div>
      </div>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">DAILY STREAK</h3>
          <span className="section-aux">
            CURRENT {String(streak).padStart(2, "0")} / BEST {String(bestStreak).padStart(2, "0")}
          </span>
        </div>
        <div className="streak-summary">
          <div>
            <span className="streak-number">{String(streak).padStart(2, "0")}</span>
            <span className="streak-caption">consecutive UTC days</span>
          </div>
          <div className="today-status">
            <span className={`status-dot ${dailyRecord?.won ? "won" : dailyRecord ? "lost" : "open"}`} />
            <span>
              Today {dailyRecord?.won ? `solved in ${formatDuration(dailyRecord.timeMs)}` : dailyRecord ? "missed" : "is still open"}
            </span>
          </div>
        </div>
        <div className="heatmap" role="img" aria-label={`Daily streak calendar for the last 12 weeks. Current streak ${streak} days, best ${bestStreak} days.`}>
          {heatmap.map((day) => (
            <span
              key={day.date}
              className={`heat-cell ${day.won === true ? "won" : day.won === false ? "lost" : "empty"} ${day.date === today ? "is-today" : ""}`}
              title={`${day.date}: ${day.won === true ? "solved" : day.won === false ? "not solved" : "no play"}`}
            />
          ))}
        </div>
        <div className="heat-legend" aria-hidden="true">
          <span>12 WEEKS AGO</span>
          <span className="legend-dots"><i className="won" /><i className="empty" /><i className="lost" /></span>
          <span>TODAY</span>
        </div>
      </section>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">BY FIELD</h3>
          <span className="section-aux">WINS / PLAYED · BEST</span>
        </div>
        <div className="mode-stats">
          {(["beginner", "intermediate", "expert", "daily", "custom"] as const).map((mode) => {
            const item = stats.modes[mode];
            return (
              <div className="mode-stat-row" key={mode}>
                <span className="mode-stat-name">{modeLabel(mode)}</span>
                <span className="mode-stat-cell">{item.wins} / {item.played}</span>
                <span className="mode-stat-cell">{item.bestMs !== null ? formatDuration(item.bestMs) : "—"}</span>
                <span className="mode-stat-cell right">{formatRate(item.bestB3bvPerSec)}</span>
              </div>
            );
          })}
        </div>
        <p className="stat-note">Best time and best 3BV/s are tracked per mode. Daily history stores only your strongest result for each UTC date.</p>
      </section>
    </>
  );
}

function ControlsPanel({ controller }: { controller: AquiferController }) {
  const { game, switchEngine } = controller;
  const dailyLocked = game.mode === "daily";

  return (
    <>
      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">GENERATION ENGINE</h3>
          <span className="section-aux">{dailyLocked ? "DAILY · FIXED" : "NEW FIELD · NEW SEED"}</span>
        </div>
        <div className="segmented inspector-segmented" role="group" aria-label="Generation engine">
          <button
            type="button"
            className={`segmented-button ${game.engine === "logic" ? "is-active" : ""}`}
            aria-pressed={game.engine === "logic"}
            onClick={() => switchEngine("logic")}
          >
            Verified logic
          </button>
          <button
            type="button"
            className={`segmented-button ${game.engine === "rng" ? "is-active" : ""}`}
            aria-pressed={game.engine === "rng"}
            disabled={dailyLocked}
            onClick={() => switchEngine("rng")}
          >
            Purist RNG
          </button>
        </div>
        <p className="stat-note">
          <strong>Verified logic</strong> retries each fresh seed until a solver can clear the whole board from your first click using pure deduction — no guesses. <strong>Purist RNG</strong> is one classic uniform Fisher–Yates shuffle outside the opening. Both grow the same organic opening: a random walk of 4–8 steps from your click, protecting every visited cell and its eight neighbors. Switching starts a new field with a new seed.
        </p>
      </section>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">POINTER</h3>
        </div>
        <dl className="controls-list">
          <div className="control-row"><dt>First click</dt><dd>Click any square to generate the field. A random walk of 4–8 steps grows around your click, and every visited cell plus its eight neighbors is mine-free — so the opening is a wide, irregular clearing.</dd></div>
          <div className="control-row"><dt>Left click</dt><dd>Reveal the square, or flag it when Input Mode is set to Flag.</dd></div>
          <div className="control-row"><dt>Right click</dt><dd>Flag or unflag a covered square. On a revealed number, it chords.</dd></div>
          <div className="control-row"><dt>Middle click / L + R</dt><dd>Chord a satisfied number, opening every unflagged neighbor.</dd></div>
          <div className="control-row"><dt>Long press (touch)</dt><dd>Flag or unflag a covered square on a phone or tablet.</dd></div>
          <div className="control-row"><dt>Shift + drag / Ctrl + wheel</dt><dd>Pan and zoom large fields. “Fit” returns to the 100% view.</dd></div>
        </dl>
      </section>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">KEYBOARD</h3>
        </div>
        <dl className="controls-list">
          <div className="control-row"><dt><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows</dt><dd>Move the focus reticle across the grid.</dd></div>
          <div className="control-row"><dt><kbd>Enter</kbd> / <kbd>Space</kbd></dt><dd>Activate the focused cell. With the grid unfocused, Space toggles input mode.</dd></div>
          <div className="control-row"><dt><kbd>F</kbd></dt><dd>Flag or unflag the focused cell.</dd></div>
          <div className="control-row"><dt><kbd>Q</kbd></dt><dd>Toggle Reveal / Flag input mode.</dd></div>
          <div className="control-row"><dt><kbd>H</kbd></dt><dd>Hint — explain the next forced move.</dd></div>
          <div className="control-row"><dt><kbd>R</kbd></dt><dd>New field with a fresh seed. Click any square to start it.</dd></div>
        </dl>
      </section>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">RULES & TERMS</h3>
        </div>
        <div className="rules-copy">
          <p>A field is cleared when every safe square is revealed. Your first click generates the board around it: a random walk of 4–8 steps grows from the clicked square, and every cell it visits — plus all eight neighbors of each — is kept mine-free. That makes a connected, irregular opening instead of a small square. Zero tiles then flood outward in all eight directions, revealing the numbered perimeter around the clearing.</p>
          <p>Mines are placed uniformly at random (Fisher–Yates shuffle) among every remaining square, so density stays honest. If a custom field is so dense that the opening would leave too few squares for the mines, the walk is capped early.</p>
          <p>Each new field draws a brand-new seed, so every puzzle is different. Daily keeps one seed per UTC date; everyone plays the same daily seed, and the first click still shapes the opening.</p>
          <p><strong>3BV</strong> is Bechtel’s Board Benchmark Value: the minimum number of clicks a perfect solve needs. The meter tracks how much of the safe field you have cleared.</p>
          <p><strong>Hint</strong> never reads hidden mines. It inspects only what you can see and highlights the exact clues and forced cells behind the deduction.</p>
        </div>
      </section>
    </>
  );
}

function PreferencesPanel({ controller }: { controller: AquiferController }) {
  const { game, prefs, setPreference, exportBackup, importBackup, notify, today, shareUrl } = controller;
  const fileRef = useRef<HTMLInputElement>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  async function handleCopyLink() {
    const ok = await copyPlainText(shareUrl());
    notify(
      ok
        ? game.board
          ? "Seed link copied — opening it replays this exact board."
          : "Seed link copied — opening it boots this seed; pick any first square."
        : "Clipboard blocked by the browser.",
      ok ? "success" : "error",
    );
    if (ok) {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1800);
    }
  }

  function handleExport() {
    const json = exportBackup();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `aquifer-backup-${today}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notify("Backup exported as versioned JSON.", "success");
  }

  function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 2_000_000) {
      notify("Backup rejected: file is larger than 2 MB.", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const ok = importBackup(String(reader.result ?? ""));
      notify(ok ? "Backup restored. Statistics, preferences, and field loaded." : "Backup rejected: not a valid Aquifer v1 file.", ok ? "success" : "error");
    };
    reader.onerror = () => notify("Could not read that file.", "error");
    reader.readAsText(file);
  }

  const rows: Array<{ key: keyof Preferences; title: string; description: string }> = [
    { key: "sound", title: "Procedural sound", description: "Synthesized Web Audio taps, cascades, and detonation thumps. No audio files." },
    { key: "singleClickChord", title: "Single-click chords", description: "In Reveal mode, clicking a revealed number chords when its flag count matches." },
    { key: "reducedMotion", title: "Reduced motion", description: "Turns off springs, cascades, and the shockwave for a still, instant field." },
  ];

  return (
    <>
      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">THIS FIELD</h3>
          <span className="section-aux">SEED {game.seedLabel}</span>
        </div>
        <p className="rules-copy">
          Every new field draws a fresh seed. Share the link after your first click to pin this exact seed, opening square, and board for someone else.
        </p>
        <div className="backup-actions">
          <motion.button type="button" className="ghost-button" onClick={handleCopyLink} whileTap={{ scale: 0.95 }}>
            <IconLink size={14} /> <span>{linkCopied ? "Link copied" : "Copy seed link"}</span>
          </motion.button>
        </div>
      </section>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">GAME FEEL</h3>
        </div>
        <div className="pref-list">
          {rows.map((row) => (
            <ToggleRow
              key={row.key}
              title={row.title}
              description={row.description}
              checked={Boolean(prefs[row.key])}
              onChange={(checked) => setPreference(row.key, checked as never)}
            />
          ))}
        </div>
      </section>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">INPUT</h3>
        </div>
        <div className="segmented inspector-segmented" role="group" aria-label="Default input mode">
          <button
            type="button"
            className={`segmented-button ${prefs.inputMode === "reveal" ? "is-active" : ""}`}
            aria-pressed={prefs.inputMode === "reveal"}
            onClick={() => setPreference("inputMode", "reveal")}
          >
            Reveal
          </button>
          <button
            type="button"
            className={`segmented-button ${prefs.inputMode === "flag" ? "is-active" : ""}`}
            aria-pressed={prefs.inputMode === "flag"}
            onClick={() => setPreference("inputMode", "flag")}
          >
            Flag
          </button>
        </div>
        <p className="stat-note">Flag mode swaps the left click for flagging — handy on a trackpad or phone. Right click always flags in Reveal mode.</p>
      </section>

      <section className="inspector-section">
        <div className="section-head">
          <h3 className="section-title">LOCAL DATA</h3>
          <span className="section-aux">VERSION 1</span>
        </div>
        <p className="rules-copy">
          Everything — statistics, preferences, streak history, and the active field — lives only in this browser’s localStorage. Nothing is uploaded. Export a JSON backup before clearing site data or moving devices.
        </p>
        <div className="backup-actions">
          <motion.button type="button" className="ghost-button" onClick={handleExport} whileTap={{ scale: 0.95 }}>
            <IconDownload size={14} /> <span>Export backup</span>
          </motion.button>
          <motion.button type="button" className="ghost-button" onClick={() => fileRef.current?.click()} whileTap={{ scale: 0.95 }}>
            <IconUpload size={14} /> <span>Import backup</span>
          </motion.button>
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={handleImportFile} hidden />
        </div>
      </section>
    </>
  );
}

export function Inspector({ controller, open, onClose }: InspectorProps) {
  const [tab, setTab] = useState<InspectorTab>("statistics");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", handleKey);
      previousFocus?.focus?.();
    };
  }, [onClose, open]);

  return (
    <>
      <AnimatePresence>
        {open ? (
          <motion.div
            key="inspector-scrim"
            className="inspector-scrim is-open"
            onClick={onClose}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
        ) : null}
        {open ? (
          <motion.aside
            key="inspector-drawer"
            id="inspector-drawer"
            className="inspector-drawer is-open"
            aria-label="Advanced"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 40 }}
          >
            <div className="inspector-head">
              <div>
                <p className="eyebrow">FIELD MANUAL & LOG</p>
                <h2 className="inspector-title">Advanced</h2>
              </div>
              <button ref={closeRef} type="button" className="icon-button bordered" onClick={onClose} aria-label="Close advanced panel">
                <IconClose size={17} />
              </button>
            </div>

            <div className="inspector-tabs" role="tablist" aria-label="Advanced sections">
              {TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`inspector-tab-${item.id}`}
                  aria-selected={tab === item.id}
                  aria-controls={`inspector-panel-${item.id}`}
                  tabIndex={tab === item.id ? 0 : -1}
                  className={`inspector-tab ${tab === item.id ? "is-active" : ""}`}
                  onClick={() => setTab(item.id)}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                    event.preventDefault();
                    const index = TABS.findIndex((entry) => entry.id === tab);
                    const nextIndex = (index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
                    setTab(TABS[nextIndex].id);
                    const nextTab = document.getElementById(`inspector-tab-${TABS[nextIndex].id}`);
                    nextTab?.focus();
                  }}
                >
                  {item.label}
                  {tab === item.id ? (
                    <motion.span layoutId="inspector-tab-underline" className="tab-underline" aria-hidden="true" />
                  ) : null}
                </button>
              ))}
            </div>

            <div className="inspector-body">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={tab}
                  id={`inspector-panel-${tab}`}
                  className="inspector-panel"
                  role="tabpanel"
                  aria-labelledby={`inspector-tab-${tab}`}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                >
                  {tab === "statistics" ? <StatisticsPanel controller={controller} /> : null}
                  {tab === "controls" ? <ControlsPanel controller={controller} /> : null}
                  {tab === "preferences" ? <PreferencesPanel controller={controller} /> : null}
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="inspector-foot">
              <IconCheck size={13} />
              <span>Saved locally · automatic resume · no account</span>
            </div>
          </motion.aside>
        ) : null}
      </AnimatePresence>
    </>
  );
}
