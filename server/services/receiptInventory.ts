export function aggregateStockItems(
  items: readonly { inventoryItemId?: string | null; quantity: number }[],
): [id: string, quantity: number][] {
  const byId = new Map<string, number>();
  for (const { inventoryItemId, quantity } of items) {
    if (!inventoryItemId) continue;
    byId.set(inventoryItemId, (byId.get(inventoryItemId) ?? 0) + quantity);
  }
  return [...byId].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
}
