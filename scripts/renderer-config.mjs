import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readJson} from './files.mjs';

export const rendererProfile='extended-2.0.2-win-format2-v1';
export const rendererSha256='a89337a500933d335d0ed9b245b7ddbcfc68e11ab79abd0b19e1608913704036';

export function rendererConfig() {
  const file = fileURLToPath(new URL('../assets/bridge.json', import.meta.url));
  const config = fs.existsSync(file) ? readJson(file) : {};
  return {...config, exe: process.env.MINEIMATOR_EXE ?? config.exe};
}

export function minecraftPackFiles(config = rendererConfig()) {
  if (!config.exe || !fs.existsSync(config.exe)) throw Error('No compiled bridge executable configured; see assets/bridge.json');
  const data = path.resolve(path.dirname(config.exe), 'Data');
  const settingsFile = path.join(data, 'settings.midata');
  const settings = fs.existsSync(settingsFile) ? readJson(settingsFile) : {};
  const fallback = config.minecraftVersion ?? '1.20.2';
  for (const version of new Set([settings.assets?.version || fallback, fallback])) {
    if (typeof version !== 'string' || !/^[0-9]+(?:\.[0-9a-z]+|-[0-9a-z]+)+$/i.test(version))
      throw Error('Invalid renderer Minecraft asset pack version');
    const metadata = path.join(data, 'Minecraft', version + '.midata');
    const archive = path.join(data, 'Minecraft', version + '.zip');
    if (fs.existsSync(metadata) && fs.existsSync(archive)) return {version, metadata, archive};
  }
  throw Error(`Minecraft asset pack ${fallback} not found under ${path.join(data, 'Minecraft')}`);
}
