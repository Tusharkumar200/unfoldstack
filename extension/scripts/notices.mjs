// Collects the licences of every package that ends up in the extension's bundles.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** @param {Iterable<string>} modules absolute or relative paths of bundled modules */
export function notices(modules) {
  const packages = new Map();
  for (const m of modules) {
    const at = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(
      m.replace(/^\0+/, '').split('?')[0],
    )?.[1];
    if (!at || !existsSync(path.join(at, 'package.json'))) continue;
    const { name, version, license, homepage, repository } = JSON.parse(
      readFileSync(path.join(at, 'package.json'), 'utf8'),
    );
    if (!name || packages.has(`${name}@${version}`)) continue;
    const files = readdirSync(at).filter((f) => /^(licen[cs]e|copying|ofl)/i.test(f));
    const url = homepage ?? (typeof repository === 'string' ? repository : repository?.url) ?? '';
    packages.set(
      `${name}@${version}`,
      `${name} ${version}\nLicense: ${typeof license === 'string' ? license : JSON.stringify(license)}\n${url}\n\n${files.map((f) => readFileSync(path.join(at, f), 'utf8').trim()).join('\n\n') || '(The package does not include a license file.)'}`,
    );
  }
  return [...packages].sort(([a], [b]) => a.localeCompare(b)).map(([, t]) => t);
}
