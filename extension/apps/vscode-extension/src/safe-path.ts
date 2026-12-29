import { realpath } from 'node:fs/promises';
import path from 'node:path';

const inside = (root: string, target: string) => {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
};

/** Resolves a workspace-relative path, refusing anything that leaves the workspace, including through links. */
export async function insideWorkspace(root: string, relative: string): Promise<string> {
  const target = path.resolve(root, relative);
  if (!relative || relative.includes('\0') || path.isAbsolute(relative) || !inside(root, target))
    throw new Error('That path is outside the workspace.');
  const realRoot = await realpath(root);
  let probe = target;
  for (;;) {
    try {
      if (!inside(realRoot, await realpath(probe))) throw new Error('That path is outside the workspace.');
      return target;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      probe = path.dirname(probe); // Not created yet: check the nearest folder that exists.
    }
  }
}
