import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { AquiferController } from "../hooks/useAquifer";
import { b3bvRate, buildShareCard } from "../engine/replay";
import { modeLabel } from "../engine/presets";
import { formatClock, formatRate } from "../engine/formats";
import { IconCopy, IconLink, IconRestart } from "./Icons";

interface PostMortemProps {
  controller: AquiferController;
}

export function PostMortem({ controller }: PostMortemProps) {
  const { game, restartGame, shareUrl, notify } = controller;
  const [copied, setCopied] = useState<"none" | "result" | "link">("none");
  const finished = (game.status === "won" || game.status === "lost") && game.board !== null;

  async function copyText(text: string): Promise<boolean> {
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
        document.body.removeChild(area);
        return ok;
      } catch {
        return false;
      }
    }
  }

  async function handleCopyResult() {
    if (!game.board) return;
    const text = buildShareCard({
      modeLabel: modeLabel(game.mode),
      seedLabel: game.seedLabel,
      engine: game.engine,
      verified: game.board.verified,
      status: game.status,
      timeMs: game.clockBaseMs,
      b3bv: game.board.b3bv,
      seedHash: game.board.seedHash,
    });
    const ok = await copyText(text);
    notify(ok ? "Result copied to clipboard." : "Clipboard blocked by the browser.", ok ? "success" : "error");
    if (ok) {
      setCopied("result");
      window.setTimeout(() => setCopied((current) => (current === "result" ? "none" : current)), 1800);
    }
  }

  async function handleCopyLink() {
    const ok = await copyText(shareUrl());
    notify(ok ? "Seed link copied — opening it replays this exact board." : "Clipboard blocked by the browser.", ok ? "success" : "error");
    if (ok) {
      setCopied("link");
      window.setTimeout(() => setCopied((current) => (current === "link" ? "none" : current)), 1800);
    }
  }

  const won = game.status === "won";
  const board = game.board;
  const targetCell = game.exploded;
  const targetLabel =
    targetCell !== null && board
      ? `${String.fromCharCode(65 + (targetCell % board.width))}${Math.floor(targetCell / board.width) + 1}`
      : "";
  const timeMs = game.clockBaseMs;
  const rate = board ? b3bvRate(board.b3bv, timeMs) : 0;

  return (
    <AnimatePresence>
      {finished && board ? (
        <motion.section
          key={game.id}
          className={`post-mortem ${won ? "is-won" : "is-lost"}`}
          aria-label="Result summary"
          initial={{ opacity: 0, y: 22 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 14 }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
        >
          <div className="post-head">
            <div className="post-verdict">
              <span className="post-glyph" aria-hidden="true">
                {won ? "◆" : "×"}
              </span>
              <div>
                <p className="eyebrow">{won ? "FIELD CLEARED" : "DETONATED"}</p>
                <h2 className="post-title">{won ? "Every safe square revealed." : `Hit a mine at ${targetLabel}.`}</h2>
              </div>
            </div>

            <div className="post-actions">
              <motion.button type="button" className="ghost-button" onClick={handleCopyResult} whileTap={{ scale: 0.95 }}>
                <IconCopy size={14} />
                <span>{copied === "result" ? "Copied" : "Copy result"}</span>
              </motion.button>
              <motion.button type="button" className="ghost-button" onClick={handleCopyLink} whileTap={{ scale: 0.95 }}>
                <IconLink size={14} />
                <span>{copied === "link" ? "Link copied" : "Copy seed link"}</span>
              </motion.button>
              <motion.button type="button" className="ghost-button primary-ghost" onClick={restartGame} whileTap={{ scale: 0.95 }}>
                <IconRestart size={14} />
                <span>New field</span>
              </motion.button>
            </div>
          </div>

          <div className="post-metrics">
            <motion.div className="metric" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06, type: "spring", stiffness: 360, damping: 30 }}>
              <span className="metric-label">TIME</span>
              <span className="metric-value">{formatClock(timeMs)}</span>
            </motion.div>
            <motion.div className="metric" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.11, type: "spring", stiffness: 360, damping: 30 }}>
              <span className="metric-label">3BV</span>
              <span className="metric-value">{board.b3bv}</span>
            </motion.div>
            <motion.div className="metric" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.16, type: "spring", stiffness: 360, damping: 30 }}>
              <span className="metric-label">3BV / SEC</span>
              <span className="metric-value">{formatRate(rate)}</span>
            </motion.div>
          </div>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}
