export async function revealOutlineTarget(target, blocks, reveal) {
  const block = blocks.get(target.blockId);
  if (block?.type !== "paragraph" || block.parent !== target.itemId || block.text?.trim() !== target.text) return false;
  if (blocks.get(target.itemId)?.type !== "list_item") return false;
  return (await reveal({ blockId: target.itemId })) !== false;
}
