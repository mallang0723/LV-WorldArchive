// Lumiverse 1.3.0, preset-profiles.service.ts: normalizeCategoryBlockStates.
// Copied verbatim with only TypeScript annotations removed.
export function normalizeCategoryBlockStates(
  blocks
) {
  let currentCategoryMode = null;
  let currentChildren = [];

  const normalizeCurrentGroup = () => {
    if (currentCategoryMode !== "radio") return;
    const enabledChildren = currentChildren.filter((block) => block.enabled);
    if (enabledChildren.length <= 1) return;

    const keepId = enabledChildren[0].id;
    for (const block of currentChildren) {
      block.enabled = block.id === keepId;
    }
  };

  for (const block of blocks) {
    if (block.marker === "category") {
      normalizeCurrentGroup();
      currentCategoryMode = block.categoryMode ?? null;
      currentChildren = [];
      continue;
    }
    currentChildren.push(block);
  }

  normalizeCurrentGroup();
}
