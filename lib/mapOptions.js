'use strict';

// The semantic map's settings, validated and turned into what the view draws
// with. Pure: `get(key, fallback)` reads one `gitLineTint.*` setting.

// From the Okabe-Ito colour-blind-safe set, without its blues and oranges,
// which are left to the git marks.
const DEFAULT_COLORS = {
  class: '#F0E442',
  struct: '#F0E442',
  interface: '#009E73',
  enum: '#009E73',
  function: '#E05AA8',
  other: '#DCDCDC',
};
const DEFAULT_DEPTH_SHADE = 0.78;
const DEFAULT_LABEL_LEVELS = 10;
const HEX = /^#[0-9a-f]{6}$/i;

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const clamp = (value, low, high, fallback) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;

/**
 * @param {(key: string, fallback: any) => any} get
 * @returns {{palette: Record<string, number[]>, step: number, labelLevels: number}}
 *   palette: [r, g, b] per kind; step: brightness of a level relative to its
 *   parent; labelLevels: how many levels of names to draw (0 = none).
 */
function mapOptions(get) {
  const custom = get('map.colors', {}) || {};
  const palette = {};
  for (const [kind, fallback] of Object.entries(DEFAULT_COLORS)) {
    const value = typeof custom[kind] === 'string' ? custom[kind].trim() : '';
    palette[kind] = toRgb(HEX.test(value) ? value : fallback);
  }
  return {
    palette,
    step: clamp(get('map.depthShade', DEFAULT_DEPTH_SHADE), 0.3, 1, DEFAULT_DEPTH_SHADE),
    labelLevels: Math.round(clamp(get('map.labelLevels', DEFAULT_LABEL_LEVELS), 0, 10, DEFAULT_LABEL_LEVELS)),
  };
}

module.exports = { mapOptions, DEFAULT_COLORS, DEFAULT_DEPTH_SHADE, DEFAULT_LABEL_LEVELS };
