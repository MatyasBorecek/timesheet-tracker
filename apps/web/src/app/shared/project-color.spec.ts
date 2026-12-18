import {
  PROJECT_PALETTE,
  onColor,
  paletteIndex,
  projectColorVars,
  relativeLuminance,
} from './project-color';

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6);
  });

  it('accepts short hex and rejects junk', () => {
    expect(relativeLuminance('#fff')).toBeCloseTo(1, 6);
    expect(relativeLuminance('red')).toBeNull();
    expect(relativeLuminance('#12345')).toBeNull();
  });
});

describe('onColor', () => {
  it('uses dark text on light fills and white on dark fills', () => {
    expect(onColor('#ffffff')).toBe('#07080c');
    expect(onColor('#000000')).toBe('#ffffff');
    expect(onColor('#1e3a8a')).toBe('#ffffff');
    expect(onColor('#fde047')).toBe('#07080c');
  });

  it('switches exactly around the 0.179 luminance threshold', () => {
    // #767676 has luminance ~0.181, #747474 ~0.175.
    expect(onColor('#767676')).toBe('#07080c');
    expect(onColor('#747474')).toBe('#ffffff');
  });

  it('falls back to white for an unparsable colour', () => {
    expect(onColor('nope')).toBe('#ffffff');
  });

  it('gives dark text on every dark-theme palette colour', () => {
    for (const hex of PROJECT_PALETTE) expect(onColor(hex)).toBe('#07080c');
  });
});

describe('projectColorVars', () => {
  it('maps palette colours to theme tokens, case-insensitively', () => {
    expect(paletteIndex('#fe8c2c')).toBe(1);
    expect(projectColorVars('#fe8c2c')).toEqual({
      '--c': 'var(--st-proj-2)',
      '--oc': 'var(--st-on-proj)',
    });
  });

  it('uses a custom colour as-is with a computed text colour', () => {
    expect(projectColorVars('#1e3a8a')).toEqual({ '--c': '#1e3a8a', '--oc': '#ffffff' });
    expect(projectColorVars('#3b82f6')['--oc']).toBe('#07080c');
  });

  it('falls back to a neutral grey for missing colours', () => {
    expect(projectColorVars(undefined)['--c']).toMatch(/^#/);
  });
});
