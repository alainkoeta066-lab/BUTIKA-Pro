import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const aiStudioDir = path.join(distDir, 'assets', 'aistudio');
const allowedFiles = new Set(['image_3646f2ef.png']);

if (fs.existsSync(aiStudioDir)) {
  const entries = fs.readdirSync(aiStudioDir);
  let removedAny = false;
  for (const name of entries) {
    if (allowedFiles.has(name)) continue;
    const target = path.join(aiStudioDir, name);
    fs.rmSync(target, { recursive: true, force: true });
    console.log(`Ressource de travail exclue du bundle Android : ${path.relative(distDir, target)}`);
    removedAny = true;
  }
  if (!removedAny && entries.length === 0) {
    fs.rmSync(aiStudioDir, { recursive: true, force: true });
  }
}
