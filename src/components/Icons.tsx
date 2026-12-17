import type { CSSProperties, ReactNode } from "react";

export interface IconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

function IconBase({
  size = 18,
  strokeWidth = 1.5,
  className,
  style,
  children,
  viewBox = "0 0 24 24",
}: IconProps & { children: ReactNode; viewBox?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function BrandMark({ size = 28, className, style }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.5 24.5V8.5L14 3.5l10.5 5v16" stroke="currentColor" strokeWidth="1.4" />
      <path d="M9 24.5V11.4l5-2.4 5 2.4v13.1" stroke="currentColor" strokeWidth="1.4" opacity="0.55" />
      <path d="M14 24.5v-9" stroke="currentColor" strokeWidth="1.4" opacity="0.35" />
      <rect x="12.4" y="19.4" width="3.2" height="3.2" fill="#38BDF8" />
    </svg>
  );
}

export function IconFlag(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.5 21V3.5" />
      <path d="M6.5 4.5h11l-2.8 4 2.8 4h-11" fill="currentColor" fillOpacity="0.12" />
    </IconBase>
  );
}

export function IconMine(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="8.2" y="8.2" width="7.6" height="7.6" transform="rotate(45 12 12)" fill="currentColor" stroke="none" />
      <path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M18.7 5.3l-2.8 2.8M8.1 15.9l-2.8 2.8" />
    </IconBase>
  );
}

export function IconCrosshair(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="5.2" />
      <path d="M12 2.5v4.3M12 17.2v4.3M2.5 12h4.3M17.2 12h4.3" />
      <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconReveal(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" />
      <rect x="8.5" y="8.5" width="7" height="7" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconRestart(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M20 12a8 8 0 1 1-2.35-5.65" />
      <path d="M20 3.5V9h-5.5" />
    </IconBase>
  );
}

export function IconAnalyze(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.5 9V3.5H9M15 3.5h5.5V9M20.5 15v5.5H15M9 20.5H3.5V15" />
      <rect x="10" y="10" width="4" height="4" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconSliders(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17" />
      <rect x="7" y="4.5" width="3" height="4" fill="#0B0E11" />
      <rect x="14" y="10" width="3" height="4" fill="#0B0E11" />
      <rect x="5" y="15.5" width="3" height="4" fill="#0B0E11" />
    </IconBase>
  );
}

export function IconSpeaker({ muted = false, ...props }: IconProps & { muted?: boolean }) {
  return (
    <IconBase {...props}>
      <path d="M3.5 9.5h3.8L12 5.5v13l-4.7-4H3.5z" />
      {muted ? (
        <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" />
      ) : (
        <>
          <path d="M15.5 9.2a4.2 4.2 0 0 1 0 5.6" />
          <path d="M18.3 6.5a8 8 0 0 1 0 11" opacity="0.55" />
        </>
      )}
    </IconBase>
  );
}

export function IconClose(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5 5l14 14M19 5L5 19" />
    </IconBase>
  );
}

export function IconChevronLeft(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M14.5 5.5L8 12l6.5 6.5" />
    </IconBase>
  );
}

export function IconChevronRight(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M9.5 5.5L16 12l-6.5 6.5" />
    </IconBase>
  );
}

export function IconPlay(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7.5 4.5l11 7.5-11 7.5z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconPause(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="6.5" y="5" width="3.5" height="14" fill="currentColor" stroke="none" />
      <rect x="14" y="5" width="3.5" height="14" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="8.5" y="8.5" width="11" height="11" />
      <path d="M15.5 5.5v-2h-11v11h2" />
    </IconBase>
  );
}

export function IconLink(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2" />
    </IconBase>
  );
}

export function IconDownload(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.5v12M7 10.5l5 5 5-5M4 20h16" />
    </IconBase>
  );
}

export function IconUpload(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 16.5v-12M7 9l5-5 5 5M4 20h16" />
    </IconBase>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 12.5l5 5 10-11" />
    </IconBase>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 4.5v15M4.5 12h15" />
    </IconBase>
  );
}

export function IconMinus(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 12h15" />
    </IconBase>
  );
}

export function IconDice(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4" y="4" width="16" height="16" />
      <rect x="7.5" y="7.5" width="2" height="2" fill="currentColor" stroke="none" />
      <rect x="14.5" y="7.5" width="2" height="2" fill="currentColor" stroke="none" />
      <rect x="11" y="11" width="2" height="2" fill="currentColor" stroke="none" />
      <rect x="7.5" y="14.5" width="2" height="2" fill="currentColor" stroke="none" />
      <rect x="14.5" y="14.5" width="2" height="2" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function IconFit(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M9 3.5H3.5V9M15 3.5h5.5V9M20.5 15v5.5H15M9 20.5H3.5V15" />
      <rect x="9" y="9" width="6" height="6" />
    </IconBase>
  );
}

export function IconArrowUpRight(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.5 17.5l11-11M8 6.5h9.5V16" />
    </IconBase>
  );
}

export function IconPencil(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19z" />
      <path d="M14 6.5l3.5 3.5" />
    </IconBase>
  );
}

export function IconPauseClock(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M10 8.5v7M14 8.5v7" />
    </IconBase>
  );
}

export function IconInfo(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 7.8v.2" strokeWidth={2.2} />
    </IconBase>
  );
}
