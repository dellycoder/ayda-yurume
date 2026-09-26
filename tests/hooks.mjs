// 'three' paketini vendor kopyasına yönlendir (npm kurulumu gerekmez)
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const three = pathToFileURL(path.resolve(import.meta.dirname, '../vendor/three.module.js')).href;
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: three, shortCircuit: true };
  return next(spec, ctx);
}
