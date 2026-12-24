import fs from 'node:fs';
import path from 'node:path';

const ASSETS_DIR = path.resolve(import.meta.dirname, '..', 'dist', 'assets');
const AT_CONTAINER = '@' + 'container';
const FORBIDDEN_PATTERNS = [
  { label: 'oklch(', regex: /oklch\(/g },
  { label: 'd' + 'vh', regex: new RegExp('\\b\\d*\\.?\\d+' + 'd' + 'vh\\b|(?<![a-zA-Z0-9_-])' + 'd' + 'vh\\b', 'g') },
  { label: 's' + 'vh', regex: new RegExp('\\b\\d*\\.?\\d+' + 's' + 'vh\\b|(?<![a-zA-Z0-9_-])' + 's' + 'vh\\b', 'g') },
  { label: 'l' + 'vh', regex: new RegExp('\\b\\d*\\.?\\d+' + 'l' + 'vh\\b|(?<![a-zA-Z0-9_-])' + 'l' + 'vh\\b', 'g') },
  { label: ':has(', regex: /:has\(/g },
  { label: ':where(', regex: /:where\(/g },
  { label: ':is(', regex: /:is\(/g },
  { label: AT_CONTAINER, regex: new RegExp(AT_CONTAINER + '\\b', 'g') },
  { label: '@layer', regex: /@layer\b/g },
  { label: 'couleur hex 4/8 chiffres (#rgba/#rrggbbaa)', regex: /[:,(]\s*#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{4})(?=[;),}\s])/g },
  { label: 'propriété translate:', regex: /(?:^|[{;])\s*translate\s*:/g },
  { label: 'propriété rotate:', regex: /(?:^|[{;])\s*rotate\s*:/g },
  { label: 'propriété inset:', regex: /(?:^|[{;])\s*inset\s*:/g },
  { label: 'propriété inset-inline:', regex: /(?:^|[{;])\s*inset-inline\s*:/g },
  { label: 'propriété inset-block:', regex: /(?:^|[{;])\s*inset-block\s*:/g },
  { label: 'propriété padding-inline:', regex: /(?:^|[{;])\s*padding-inline\s*:/g },
  { label: 'propriété padding-block:', regex: /(?:^|[{;])\s*padding-block\s*:/g },
  { label: 'propriété padding-block-start:', regex: /(?:^|[{;])\s*padding-block-start\s*:/g },
  { label: 'propriété padding-block-end:', regex: /(?:^|[{;])\s*padding-block-end\s*:/g },
  { label: 'propriété margin-inline:', regex: /(?:^|[{;])\s*margin-inline\s*:/g },
  { label: 'propriété margin-block:', regex: /(?:^|[{;])\s*margin-block\s*:/g },
  { label: 'propriété margin-block-start:', regex: /(?:^|[{;])\s*margin-block-start\s*:/g },
  { label: 'propriété margin-block-end:', regex: /(?:^|[{;])\s*margin-block-end\s*:/g },
];

if (!fs.existsSync(ASSETS_DIR)) {
  console.error(`[check-css-compat] Échec : dossier introuvable (${ASSETS_DIR}).`);
  process.exit(1);
}

const cssFiles = fs
  .readdirSync(ASSETS_DIR)
  .filter((name) => name.endsWith('.css'))
  .sort();

if (cssFiles.length === 0) {
  console.error(`[check-css-compat] Échec : aucun fichier CSS trouvé dans ${ASSETS_DIR}.`);
  process.exit(1);
}

const violations = [];

for (const fileName of cssFiles) {
  const fullPath = path.join(ASSETS_DIR, fileName);
  const content = fs.readFileSync(fullPath, 'utf8');
  for (const { label, regex } of FORBIDDEN_PATTERNS) {
    regex.lastIndex = 0;
    const matches = content.match(regex);
    if (matches && matches.length > 0) {
      violations.push({ fileName, label, count: matches.length });
    }
  }
}

const jsFiles = fs
  .readdirSync(ASSETS_DIR)
  .filter((name) => name.endsWith('.js'))
  .sort();

const JS_BIGINT_LITERAL_RE = /(?:^|[=(+\-*/%,?:;!\s])(?:1000000000|0|1)n(?=[),;:\s+\-*/%}?]|$)/g;
for (const fileName of jsFiles) {
  const fullPath = path.join(ASSETS_DIR, fileName);
  const content = fs.readFileSync(fullPath, 'utf8');
  JS_BIGINT_LITERAL_RE.lastIndex = 0;
  const matches = content.match(JS_BIGINT_LITERAL_RE);
  if (matches && matches.length > 0) {
    violations.push({
      fileName,
      label: 'littéral BigInt brut (incompatible WebView < Chrome 67)',
      count: matches.length,
    });
  }
}

if (violations.length > 0) {
  console.error(`[check-css-compat] Échec : incompatibilité Android WebView détectée dans ${cssFiles.length} CSS / ${jsFiles.length} JS vérifié(s) :`);
  for (const v of violations) {
    console.error(`  - ${v.fileName} : ${v.count} occurrence(s) de "${v.label}"`);
  }
  process.exit(1);
}

console.log(`[check-css-compat] OK : ${cssFiles.length} fichier(s) CSS et ${jsFiles.length} fichier(s) JS vérifié(s), aucune syntaxe incompatible (oklch, dvh/svh/lvh, :has, :where, :is, ${AT_CONTAINER}, @layer, hex 4/8 chiffres, translate:, rotate:, inset, padding/margin-inline/block/start/end, littéraux BigInt bruts).`);
