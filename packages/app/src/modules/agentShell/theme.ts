/* agent-shell.css repeats this stack in --bui-font-regular. */
export const AGENT_SHELL_FONT_FAMILY =
  "'Roboto', 'Helvetica Neue', Helvetica, Arial, sans-serif";

/* agent-shell.css repeats every value of this table; theme.test.ts checks it. */
export const agentShellLightColors = {
  primary: '#002645',
  primaryHover: '#001b31',
  primaryPressed: '#00111f',
  onPrimary: '#ffffff',
  text: '#002645',
  textSecondary: '#5b6c79',
  link: '#00609c',
  linkHover: '#002645',
  accent: '#009fff',
  accentHover: '#0088db',
  focusRing: '#00609c',
  background: '#ffffff',
  surface: '#ffffff',
  subtleSurface: '#f0f4f6',
  border: '#e3ebef',
  borderStrong: '#d6e1e7',
  divider: '#edf2f5',
  overlayShadow: '0 12px 32px rgba(0, 38, 69, 0.14)',
  railBackground: '#f0f7f9',
  railItemHover: '#e2ecf0',
  railItemActive: '#ffffff',
  railItemActiveBorder: '#dfe7ec',
  railItemActiveBar: '#00609c',
  avatarBackground: '#002645',
  avatarText: '#ffffff',
  success: '#1f9d48',
  successBackground: '#ddf5e3',
  successText: '#14612a',
  warning: '#e86d00',
  warningBackground: '#ffe9d6',
  warningText: '#8f4000',
  warningBorder: '#f2c9a3',
  error: '#c6283a',
  running: '#009fff',
  infoBackground: '#dff1ff',
  infoText: '#004a7a',
  bodyText: '#1b3850',
  quietText: '#30475a',
  chipBorder: '#dfe7ec',
  chipBorderHover: '#b9c8d2',
  cardBorderHover: '#c4d3dc',
  composerShadow:
    '0 1px 2px rgba(0, 38, 69, 0.04), 0 8px 24px rgba(0, 38, 69, 0.06)',
  settledStatus: '#9fb2c0',
  // Form fields (T30): one step darker than the artboards' #d6e1e7 so a field
  // reads at a glance; the focus edge is the accent's darker step, which
  // clears 3:1 against the field where #009fff itself does not.
  inputBackground: '#ffffff',
  inputBorder: '#c4d3dc',
  inputBorderHover: '#b9c8d2',
  inputFocusBorder: '#0088db',
  inputFocusHalo: 'rgba(0, 159, 255, 0.15)',
  // The fill of every button other than the primary one: the primary's hue,
  // much lighter, so a button's box shows on the page and lines up with the
  // content beside it.
  buttonBackground: '#eaf0f6',
  buttonBackgroundHover: '#dfe9f1',
  buttonBackgroundPressed: '#d5e2ec',
} as const;

/*
 * The shell renders light, but a toast (`@backstage/plugin-app`'s
 * ToastContainer) inverts the theme the person picked, so its links sit on
 * bui's dark surfaces whenever they picked the light theme, and so do its
 * buttons. agent-shell.css repeats these under `[data-theme-mode='dark']`;
 * theme.test.ts checks them against bui's dark surfaces.
 */
export const agentShellDarkColors = {
  link: '#bcdcff',
  linkHover: '#ffffff',
  buttonBackground: '#384957',
  buttonBackgroundHover: '#405364',
  buttonBackgroundPressed: '#485e70',
} as const;
