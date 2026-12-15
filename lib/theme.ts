import {
  Code,
  createTheme,
  Loader,
  type CSSVariablesResolver,
  type MantineColorsTuple,
} from '@mantine/core';

// GitHub's Primer colour scales, lightest to darkest, as Mantine colour
// tuples. The light scheme uses the scales as they are; Mantine's dark scheme
// uses `dark` for its surfaces and text, so `dark` holds GitHub's dark
// neutrals: dark[0] is text, dark[2] dimmed text, dark[4] borders, dark[6]
// raised surfaces and dark[7] the page.
const blue: MantineColorsTuple = [
  '#ddf4ff',
  '#b6e3ff',
  '#80ccff',
  '#54aeff',
  '#218bff',
  '#0969da',
  '#0550ae',
  '#033d8b',
  '#0a3069',
  '#002155',
];

const green: MantineColorsTuple = [
  '#dafbe1',
  '#aceebb',
  '#6fdd8b',
  '#4ac26b',
  '#2da44e',
  '#1a7f37',
  '#116329',
  '#044f1e',
  '#003d16',
  '#002d11',
];

const red: MantineColorsTuple = [
  '#ffebe9',
  '#ffcecb',
  '#ffaba8',
  '#ff8182',
  '#fa4549',
  '#cf222e',
  '#a40e26',
  '#82071e',
  '#660018',
  '#4c0014',
];

const yellow: MantineColorsTuple = [
  '#fff8c5',
  '#fae17d',
  '#eac54f',
  '#d4a72c',
  '#bf8700',
  '#9a6700',
  '#7d4e00',
  '#633c01',
  '#4d2d00',
  '#3b2300',
];

const violet: MantineColorsTuple = [
  '#fbefff',
  '#ecd8ff',
  '#d8b9ff',
  '#c297ff',
  '#a475f9',
  '#8250df',
  '#6639ba',
  '#512a97',
  '#3e1f79',
  '#2e1461',
];

// Claude's orange, used for agent-written comments and replies.
const orange: MantineColorsTuple = [
  '#fdf1ec',
  '#f9dccf',
  '#f2bba5',
  '#ea9a7b',
  '#e08866',
  '#da7756',
  '#c45e3e',
  '#a44c31',
  '#833c27',
  '#622d1d',
];

const gray: MantineColorsTuple = [
  '#f6f8fa',
  '#eff2f5',
  '#e6eaef',
  '#d1d9e0',
  '#d1d9e0',
  '#afb8c1',
  '#59636e',
  '#424a53',
  '#32383f',
  '#1f2328',
];

const dark: MantineColorsTuple = [
  '#c9d1d9',
  '#b1bac4',
  '#8b949e',
  '#6e7681',
  '#30363d',
  '#21262d',
  '#161b22',
  '#0d1117',
  '#010409',
  '#010409',
];

export const theme = createTheme({
  primaryColor: 'blue',
  cursorType: 'pointer',
  primaryShade: { light: 5, dark: 5 },
  colors: { blue, green, red, yellow, violet, orange, gray, dark },
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
  fontFamilyMonospace:
    "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
  defaultRadius: 'sm',
  components: {
    // A loader takes the color of the text around it, as in a button whose
    // label says what is in progress.
    Loader: Loader.extend({ defaultProps: { color: 'currentColor' } }),
    // Mantine's Code background matches --gh-canvas-subtle, the background
    // of cards and panels, so code inside them uses GitHub's inline-code
    // background instead.
    Code: Code.extend({ styles: { root: { backgroundColor: 'var(--gh-surface)' } } }),
  },
});

// The colours app/globals.css uses, as --gh-* CSS variables with a value per
// colour scheme. Each name follows the Primer token it comes from.
// Mantine's light variant (Alert, Badge, light Button) is a tinted background
// with coloured text. Mantine's own values suit its palettes but not the
// Primer scales: in the light scheme shade 1 is a strong pink or yellow and
// the text is shade 9, near black; in the dark scheme the background is near
// black and the text shade 0, near white. These follow GitHub instead: shade
// 0 behind shade 6 text in the light scheme, and a 15% tint of shade 4 behind
// shade 3 text in the dark scheme.
const variantColors = ['blue', 'green', 'red', 'yellow', 'violet', 'orange'];
const lightVariantLight = Object.fromEntries(
  variantColors.flatMap((name) => [
    [`--mantine-color-${name}-light`, `var(--mantine-color-${name}-0)`],
    [`--mantine-color-${name}-light-hover`, `var(--mantine-color-${name}-1)`],
    [`--mantine-color-${name}-light-color`, `var(--mantine-color-${name}-6)`],
  ]),
);
const lightVariantDark = Object.fromEntries(
  variantColors.flatMap((name) => [
    [
      `--mantine-color-${name}-light`,
      `color-mix(in srgb, var(--mantine-color-${name}-4) 15%, transparent)`,
    ],
    [
      `--mantine-color-${name}-light-hover`,
      `color-mix(in srgb, var(--mantine-color-${name}-4) 25%, transparent)`,
    ],
    [`--mantine-color-${name}-light-color`, `var(--mantine-color-${name}-3)`],
  ]),
);

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {
    '--gh-claude': '#da7756',
    '--gh-claude-emphasis': '#c45e3e',
  },
  light: {
    ...lightVariantLight,
    '--mantine-color-text': 'var(--gh-fg)',
    '--mantine-color-dimmed': 'var(--gh-fg-muted)',
    '--gh-canvas': '#ffffff',
    '--gh-canvas-subtle': '#f6f8fa',
    '--gh-canvas-inset': '#f6f8fa',
    '--gh-surface': '#eff2f5',
    '--gh-hover': '#f3f4f6',
    '--gh-border': '#d1d9e0',
    '--gh-border-strong': '#afb8c1',
    '--gh-fg': '#1f2328',
    '--gh-fg-strong': '#1f2328',
    '--gh-fg-muted': '#59636e',
    '--gh-fg-subtle': '#6e7781',
    '--gh-fg-on-emphasis': '#ffffff',
    '--gh-accent-fg': '#0969da',
    '--gh-accent-fg-strong': '#0550ae',
    '--gh-accent-emphasis': '#0969da',
    '--gh-success-fg': '#1a7f37',
    '--gh-success-emphasis': '#1f883d',
    '--gh-success-hover': '#1a7f37',
    '--gh-danger-fg': '#d1242f',
    '--gh-attention-fg': '#9a6700',
    '--gh-done-fg': '#8250df',
    '--gh-done-emphasis': '#6639ba',
    '--gh-diff-add-num': '#ccffd8',
    '--gh-diff-add-line': '#e6ffec',
    '--gh-diff-del-num': '#ffd7d5',
    '--gh-diff-del-line': '#ffebe9',
  },
  dark: {
    ...lightVariantDark,
    '--mantine-color-text': 'var(--gh-fg)',
    '--mantine-color-dimmed': 'var(--gh-fg-muted)',
    '--gh-canvas': '#0d1117',
    '--gh-canvas-subtle': '#161b22',
    '--gh-canvas-inset': '#010409',
    '--gh-surface': '#21262d',
    '--gh-hover': '#1c2129',
    '--gh-border': '#30363d',
    '--gh-border-strong': '#484f58',
    '--gh-fg': '#c9d1d9',
    '--gh-fg-strong': '#e6edf3',
    '--gh-fg-muted': '#8b949e',
    '--gh-fg-subtle': '#6e7681',
    '--gh-fg-on-emphasis': '#ffffff',
    '--gh-accent-fg': '#58a6ff',
    '--gh-accent-fg-strong': '#79c0ff',
    '--gh-accent-emphasis': '#1f6feb',
    '--gh-success-fg': '#3fb950',
    '--gh-success-emphasis': '#238636',
    '--gh-success-hover': '#2ea043',
    '--gh-danger-fg': '#f85149',
    '--gh-attention-fg': '#d29922',
    '--gh-done-fg': '#7e50d9',
    '--gh-done-emphasis': '#6e40c9',
    '--gh-diff-add-num': '#244032',
    '--gh-diff-add-line': '#1a2f23',
    '--gh-diff-del-num': '#4c2328',
    '--gh-diff-del-line': '#3d1d20',
  },
});
