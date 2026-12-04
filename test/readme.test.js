'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { updateReadme } = require('../scripts/readme-settings');
const { mapOptions, DEFAULT_COLORS, DEFAULT_DEPTH_SHADE, DEFAULT_LABEL_LEVELS } = require('../lib/mapOptions');
const manifest = require('../package.json');

test('the README settings block matches package.json (run: node scripts/readme-settings.js)', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.equal(updateReadme(readme, manifest), readme);
});

test('the map defaults in package.json are the ones the code uses', () => {
  const p = manifest.contributes.configuration.properties;
  assert.deepEqual(p['gitLineTint.map.colors'].default, DEFAULT_COLORS);
  assert.equal(p['gitLineTint.map.depthShade'].default, DEFAULT_DEPTH_SHADE);
  assert.equal(p['gitLineTint.map.labelLevels'].default, DEFAULT_LABEL_LEVELS);
});

test('mapOptions: defaults, overrides, and bad values fall back', () => {
  const from = (settings) => mapOptions((key, fallback) => (key in settings ? settings[key] : fallback));
  assert.deepEqual(from({}), {
    palette: {
      class: [240, 228, 66],
      struct: [240, 228, 66],
      interface: [0, 158, 115],
      enum: [0, 158, 115],
      function: [224, 90, 168],
      other: [220, 220, 220],
    },
    step: 0.78,
    labelLevels: 10,
  });
  const custom = from({
    'map.colors': { class: '#ffffff', struct: 'red', function: 7 },
    'map.depthShade': 5,
    'map.labelLevels': 2.4,
  });
  assert.deepEqual(custom.palette.class, [255, 255, 255]);
  assert.deepEqual(custom.palette.struct, [240, 228, 66]); // not #RRGGBB: default kept
  assert.deepEqual(custom.palette.function, [224, 90, 168]);
  assert.equal(custom.step, 1);
  assert.equal(custom.labelLevels, 2);
  assert.equal(from({ 'map.depthShade': 'dark', 'map.labelLevels': -3 }).step, 0.78);
  assert.equal(from({ 'map.labelLevels': -3 }).labelLevels, 0);
});
