import { describe, expect, it } from 'vitest';
import { parseChromeMajor } from '../webviewCompat';

describe('webviewCompat — parseChromeMajor', () => {
  it('extrait la version majeure Chrome depuis un User-Agent Android WebView', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 10; SM-A105F) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/108.0.5359.128 Mobile Safari/537.36';
    expect(parseChromeMajor(ua)).toBe(108);
  });

  it('renvoie null pour Firefox Mobile sans jeton Chrome', () => {
    const ua =
      'Mozilla/5.0 (Android 12; Mobile; rv:120.0) Gecko/120.0 Firefox/120.0';
    expect(parseChromeMajor(ua)).toBeNull();
  });

  it('renvoie null pour une chaîne vide', () => {
    expect(parseChromeMajor('')).toBeNull();
  });
});
