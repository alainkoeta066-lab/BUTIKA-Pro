import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const forbiddenPublicAssets = [
  path.join(distDir, 'assets', 'aistudio'),
];

for (const target of forbiddenPublicAssets) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    console.log(`Ressources de travail exclues du bundle Android : ${path.relative(distDir, target)}`);
  }
}
