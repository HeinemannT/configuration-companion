// BMP's display names for the matrix's object types. The Access snapshot carries class IDs
// only; Atlas keeps a stored model of the same server with the name BMP gives each class it
// read. The matrix uses that stored copy as it is (it never reads Atlas's model itself), and a
// type without a name there shows its class ID alone.
import { getAtlasModel } from '../lib/atlas/atlas-cache';
import { typeName, type AtlasModel } from '../lib/atlas/model';

/** Class ID -> name, only for classes BMP gave a name ("CE Risk Assessment", Atlas's form). */
export function typeNamesFromAtlas(model: Pick<AtlasModel, 'types'> | null | undefined): Record<string, string> {
  const names: Record<string, string> = {};
  for (const [cls, type] of Object.entries(model?.types ?? {})) {
    if (!type?.name) continue;
    const name = typeName(model as AtlasModel, cls);
    if (name && name !== cls) names[cls] = name;
  }
  return names;
}

/** The names from Atlas's stored model of this environment; none when there is no stored copy. */
export async function loadMatrixTypeNames(environment: string): Promise<Record<string, string>> {
  try {
    const stored = environment ? await getAtlasModel(environment) : null;
    return typeNamesFromAtlas(stored?.model);
  } catch {
    return {};
  }
}
