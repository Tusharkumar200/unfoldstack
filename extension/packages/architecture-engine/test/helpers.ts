import path from 'node:path';
import { DEFAULT_EXCLUDES, scanProject } from '@unfoldstack/project-scanner';
import { ArchitectureModel, type ArchNode, type EdgeKind } from '@unfoldstack/shared';
import { buildModel } from '../src';

export const example = async (name: string) => {
  const { scan } = await scanProject({
    root: path.resolve(import.meta.dirname, '../../../test-fixtures', name),
    excludes: DEFAULT_EXCLUDES,
  });
  return { scan, model: buildModel(scan) };
};
/** A model from "a -> b" lines, for testing graph logic on exact shapes. */
export function graph(...lines: string[]): ArchitectureModel {
  const nodes = new Map<string, ArchNode>();
  const node = (id: string) =>
    nodes.set(id, {
      id,
      name: id,
      type: /entity/.test(id) ? 'entity' : 'source',
      status: 'detected',
      confidence: 1,
      evidence: [{ file: id.replace('file:', ''), line: 1 }],
    });
  const edges = lines.map((l) => {
    const [from, kind, to] = l.split(' ') as [string, EdgeKind, string];
    node(from);
    node(to);
    return { id: `${from}|${kind}|${to}`, from, to, kind, status: 'detected' as const, confidence: 1, evidence: [] };
  });
  return ArchitectureModel.parse({
    schemaVersion: 1,
    name: 'g',
    origin: 'scan',
    createdAt: '2026-01-01T00:00:00.000Z',
    filesScanned: nodes.size,
    technologies: [],
    nodes: [...nodes.values()],
    edges,
    workflows: [],
    envNames: [],
    unknowns: [],
  });
}
