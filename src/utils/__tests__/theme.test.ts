// @ts-expect-error Node built-in used only in Vitest test environment (no @types/node in app tsconfig)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FORBIDDEN_OLD_DARK_TOKENS = [
  '--bg-canvas: #121212',
  '--bg-surface: #1b1b1b',
  '--bg-surface-elevated: #262626',
  '#0b1120',
  '#0f172a',
  '#1e293b',
  '#172554',
];

function readWorkspaceFile(relPathFromRoot: string): string {
  const url = new URL(`../../../${relPathFromRoot}`, import.meta.url);
  return readFileSync(url, 'utf8') as string;
}

describe('Google & Antigravity light theme', () => {
  const filesToCheck = [
    'src/styles.css',
    'src/components/A4Preview.tsx',
    'src/components/ControlPanel.tsx',
    'index.html',
  ];

  it('removes old charcoal/black and dark slate-blue theme tokens', () => {
    for (const relPath of filesToCheck) {
      const content = readWorkspaceFile(relPath).toLowerCase();
      for (const token of FORBIDDEN_OLD_DARK_TOKENS) {
        expect(content, `Forbidden old dark token "${token}" found in ${relPath}`).not.toContain(
          token.toLowerCase(),
        );
      }
    }
  });

  it('defines Google & Antigravity light palette tokens and hides top bar on print', () => {
    const css = readWorkspaceFile('src/styles.css');
    expect(css).toContain('--bg-canvas: #f4f7fb;');
    expect(css).toContain('--bg-surface: #ffffff;');
    expect(css).toContain('--accent: #1a73e8;');
    expect(css).toContain('--g-blue: #4285f4;');
    expect(css).toContain('--g-red: #ea4335;');
    expect(css).toContain('--g-yellow: #fbbc04;');
    expect(css).toContain('--g-green: #34a853;');
    expect(css).toContain('body::before');
    expect(css).toContain('display: none !important;');
    expect(css).not.toContain('size: A4 portrait');
    expect(css).toContain('.a4-sheet.is-landscape');
  });

  it('loads UI & card Google Fonts and uses light theme-color in index.html', () => {
    const html = readWorkspaceFile('index.html');
    expect(html).toContain('Plus+Jakarta+Sans');
    expect(html).toContain('Great+Vibes');
    expect(html).toContain('Dancing+Script');
    expect(html).toContain('Playfair+Display');
    expect(html).toContain('Montserrat');
    expect(html).toContain('Courier+Prime');
    expect(html).toContain('content="#f8fafd"');
  });
});
