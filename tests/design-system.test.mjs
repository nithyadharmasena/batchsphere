import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");
const tailwind = fs.readFileSync(path.join(root, "tailwind.config.ts"), "utf8");
const layout = fs.readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");

function readThemePalettes() {
  const palettes = [];
  const pattern =
    /^\s*((?::root|\.dark|html\.dark)[^{\n]*(?:\n\s*(?::root|html\.dark)[^{\n]*)*)\s*\{\s*\n([\s\S]*?)^\s*\}/gm;

  for (const match of css.matchAll(pattern)) {
    if (!match[2].includes("--background:")) continue;
    palettes.push({
      selector: match[1].trim().replace(/\s+/g, " "),
      dark: match[1].includes(".dark") || match[1].includes("html.dark"),
      tokens: Object.fromEntries(
        [...match[2].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((token) => [
          token[1],
          token[2].trim(),
        ])
      ),
    });
  }

  const lightTokens = palettes.find((palette) => !palette.dark)?.tokens;
  const darkTokens = palettes.find((palette) => palette.dark)?.tokens;

  return palettes.map((palette) => ({
    ...palette,
    tokens: {
      ...(palette.dark ? darkTokens : lightTokens),
      ...palette.tokens,
    },
  }));
}

function hslToRgb(value) {
  const [hue, saturation, lightness] = value.match(/[\d.]+/g).map(Number);
  const h = hue / 60;
  const s = saturation / 100;
  const l = lightness / 100;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const x = chroma * (1 - Math.abs((h % 2) - 1));
  const offset = l - chroma / 2;
  const color =
    h < 1 ? [chroma, x, 0] :
    h < 2 ? [x, chroma, 0] :
    h < 3 ? [0, chroma, x] :
    h < 4 ? [0, x, chroma] :
    h < 5 ? [x, 0, chroma] :
    [chroma, 0, x];

  return color.map((component) => component + offset);
}

function colorToRgb(value) {
  if (!value.startsWith("#")) return hslToRgb(value);

  const hex = value.slice(1);
  return [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
}

function luminance(rgb) {
  const linear = rgb.map((component) =>
    component <= 0.04045 ? component / 12.92 : ((component + 0.055) / 1.055) ** 2.4
  );
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastRatio(foreground, background) {
  const foregroundLuminance =
    typeof foreground === "string" ? luminance(colorToRgb(foreground)) : luminance(foreground);
  const backgroundLuminance =
    typeof background === "string" ? luminance(colorToRgb(background)) : luminance(background);
  const [lighter, darker] = [foregroundLuminance, backgroundLuminance].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

function blendHsl(foreground, background, opacity) {
  const foregroundRgb = colorToRgb(foreground);
  const backgroundRgb = colorToRgb(background);
  return foregroundRgb.map(
    (component, index) => component * opacity + backgroundRgb[index] * (1 - opacity)
  );
}

function assertAaContrast(palette, foreground, background, context) {
  const ratio = contrastRatio(foreground, background);
  assert.ok(
    ratio >= 4.5,
    `${palette.selector}: ${context} contrast is ${ratio.toFixed(2)}:1`
  );
}

test("theme text and primary colors meet WCAG AA contrast", () => {
  const palettes = readThemePalettes();
  assert.equal(palettes.length, 14, "expected seven light and seven dark theme palettes");

  for (const palette of palettes) {
    const { selector, tokens } = palette;
    assertAaContrast(palette, tokens.foreground, tokens.background, "primary text");
    assertAaContrast(palette, tokens["muted-foreground"], tokens.background, "muted text");
    assertAaContrast(palette, tokens["muted-foreground"], tokens.card, "card muted text");
    assertAaContrast(palette, tokens.primary, tokens.background, "primary accent text");
    assertAaContrast(
      palette,
      tokens["primary-foreground"],
      tokens.primary,
      "primary button label"
    );
    assert.ok(selector.length > 0);
  }
});

test("aurora text colors remain readable over tinted accent surfaces", () => {
  for (const palette of readThemePalettes()) {
    const { tokens } = palette;
    for (const accent of ["violet", "blue", "cyan"]) {
      const foreground = tokens[`aurora-${accent}-text`];
      assertAaContrast(palette, foreground, tokens.background, `${accent} text`);
      assertAaContrast(
        palette,
        foreground,
        blendHsl(tokens[`aurora-${accent}`], tokens.background, 0.15),
        `${accent} text on its tinted surface`
      );
    }

    if (palette.dark) {
      assertAaContrast(
        palette,
        tokens["aurora-cyan-text"],
        blendHsl(tokens["aurora-violet"], tokens.background, 0.15),
        "dark-mode cyan text on the violet-tinted badge"
      );
    }
  }
});

test("destructive and warning colors meet WCAG AA in all theme palettes", () => {
  const palettes = readThemePalettes();
  assert.equal(palettes.length, 14, "expected seven light and seven dark theme palettes");

  for (const palette of palettes) {
    const { tokens } = palette;
    for (const [surfaceName, surface] of [
      ["page", tokens.background],
      ["card", tokens.card],
    ]) {
      assertAaContrast(
        palette,
        tokens["destructive-text"],
        surface,
        `destructive text on ${surfaceName}`
      );
      assertAaContrast(
        palette,
        tokens["destructive-text"],
        blendHsl(tokens.destructive, surface, 0.1),
        `destructive text on tinted ${surfaceName} alert`
      );

      const warningText = palette.dark ? "#fcd34d" : "#92400e";
      assertAaContrast(
        palette,
        warningText,
        blendHsl("#f59e0b", surface, 0.1),
        `warning badge text on ${surfaceName}`
      );
    }

    assertAaContrast(
      palette,
      tokens["destructive-foreground"],
      tokens["destructive-button"],
      "destructive button label"
    );
    assertAaContrast(
      palette,
      tokens["destructive-foreground"],
      tokens["destructive-button-hover"],
      "destructive button label on hover"
    );
  }
});

test("typography keeps optimized Latin fonts and Unicode fallbacks", () => {
  assert.match(tailwind, /"Noto Sans Sinhala"/);
  assert.match(tailwind, /"Nirmala UI"/);
  assert.match(tailwind, /"Noto Sans Tamil"/);
  assert.match(layout, /Inter\(\{[^}]*display: "swap"/);
  assert.match(layout, /JetBrains_Mono\(\{[^}]*display: "swap"/);
  assert.match(css, /--type-body:\s*1rem/);
  assert.match(tailwind, /"section-title":\s*\[/);
  assert.match(tailwind, /"data-copy":\s*\[/);
});
