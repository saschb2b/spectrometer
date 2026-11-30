"use client";

import { alpha, createTheme } from "@mui/material/styles";

/**
 * Colour roles (see AGENTS.md → "Colour"): surfaces and chrome are neutral graphite; `accent` marks
 * the primary action and selection only; source colours identify sources (dot, bars, boxes) and
 * never fill surfaces; live/warn/danger carry status only.
 */
export const tokens = {
  bg: "#080B10",
  surface: "#0E131B",
  surfaceRaised: "#131A24",
  surfaceHover: "rgba(148, 163, 184, 0.07)",
  border: "rgba(148, 163, 184, 0.10)",
  borderStrong: "rgba(148, 163, 184, 0.18)",
  text: "#E6EAF2",
  textDim: "#8A94A7",
  textFaint: "#5B6577",
  accent: "#8B7CFF",
  live: "#34D399",
  danger: "#FF4D6D",
  warn: "#F5B841",
  info: "#60A5FA",
  mono: "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
};

export const theme = createTheme({
  cssVariables: true,
  palette: {
    mode: "dark",
    background: { default: tokens.bg, paper: tokens.surface },
    primary: { main: tokens.accent },
    secondary: { main: "#2DD4BF" },
    success: { main: tokens.live },
    error: { main: tokens.danger },
    warning: { main: tokens.warn },
    info: { main: tokens.info },
    divider: tokens.border,
    text: { primary: tokens.text, secondary: tokens.textDim, disabled: tokens.textFaint },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: "var(--font-sans), Inter, system-ui, sans-serif",
    fontSize: 13,
    h1: { fontSize: 28, fontWeight: 600, letterSpacing: -0.5 },
    h2: { fontSize: 20, fontWeight: 600, letterSpacing: -0.3 },
    h3: { fontSize: 15, fontWeight: 600 },
    subtitle2: { fontSize: 12, fontWeight: 600, letterSpacing: 0.2 },
    overline: { fontSize: 10.5, fontWeight: 600, letterSpacing: 1.2, lineHeight: 1.6 },
    caption: { fontSize: 11.5 },
    button: { textTransform: "none", fontWeight: 550, letterSpacing: 0 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: tokens.bg, fontFeatureSettings: '"cv11", "ss01"' },
        "*::-webkit-scrollbar": { width: 8, height: 8 },
        "*::-webkit-scrollbar-thumb": { background: "rgba(148,163,184,0.18)", borderRadius: 8 },
        "*::-webkit-scrollbar-track": { background: "transparent" },
      },
    },
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiButton: {
      defaultProps: { disableElevation: true, size: "small" },
      styleOverrides: {
        root: { borderRadius: 8, paddingInline: 12, minHeight: 32 },
        outlined: { borderColor: tokens.borderStrong },
      },
    },
    MuiIconButton: {
      defaultProps: { size: "small" },
      styleOverrides: { root: { borderRadius: 8 } },
    },
    MuiPaper: {
      styleOverrides: { root: { backgroundImage: "none" } },
    },
    MuiTooltip: {
      defaultProps: { arrow: false, enterDelay: 300 },
      styleOverrides: {
        tooltip: {
          background: "#1B2330",
          border: `1px solid ${tokens.borderStrong}`,
          fontSize: 12,
          padding: "6px 10px",
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 7, fontWeight: 500 },
        sizeSmall: { height: 22, fontSize: 11.5 },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: "none",
          border: `1px solid ${tokens.border}`,
          padding: "3px 10px",
          fontSize: 12,
          color: tokens.textDim,
          "&.Mui-selected": { background: alpha(tokens.accent, 0.16), color: tokens.text },
        },
      },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: "none", minHeight: 40, fontWeight: 550, fontSize: 13 } },
    },
    MuiTabs: { styleOverrides: { root: { minHeight: 40 } } },
    MuiDrawer: {
      styleOverrides: { paper: { background: tokens.surface, borderLeft: `1px solid ${tokens.border}` } },
    },
    MuiDialog: {
      styleOverrides: { paper: { background: tokens.surfaceRaised, border: `1px solid ${tokens.border}` } },
    },
    MuiMenu: {
      styleOverrides: { paper: { background: "#161E2A", border: `1px solid ${tokens.borderStrong}` } },
    },
    MuiSlider: { styleOverrides: { root: { height: 3 } } },
  },
});
