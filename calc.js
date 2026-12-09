// Pure crafting math, no DOM. Shared by the app and the tests.

/** Count each ingredient in a 9-slot crafter grid. */
export function ingredientCounts(slots) {
  const counts = new Map();
  for (const s of slots || []) if (s) counts.set(s, (counts.get(s) || 0) + 1);
  return counts;
}

/**
 * Work out everything needed to make the targets.
 * items: array of {name, kind, output_count, slots}
 * targets: array of {name, qty}
 * Returns {steps, raw, missing, cycle}
 *   steps: crafted items in build order (ingredients first) with crafts, produced, needed, surplus
 *   raw:   raw inputs with total needed
 *   missing: ingredient names that aren't in the item list
 */
export function calculate(items, targets) {
  const byName = new Map(items.map(i => [i.name, i]));
  const need = new Map();
  const missing = new Set();
  for (const t of targets) {
    if (!t.name || !(t.qty > 0)) continue;
    need.set(t.name, (need.get(t.name) || 0) + Math.floor(t.qty));
  }

  // Topological order of every crafted item reachable from the targets (consumers before ingredients).
  const order = [];
  const state = new Map(); // 1 = visiting, 2 = done
  let cycle = null;
  const visit = (name) => {
    const it = byName.get(name);
    if (!it) { missing.add(name); return; }
    if (it.kind !== 'crafted') return;
    if (state.get(name) === 2) return;
    if (state.get(name) === 1) { cycle = cycle || name; return; }
    state.set(name, 1);
    for (const ing of ingredientCounts(it.slots).keys()) visit(ing);
    state.set(name, 2);
    order.push(name); // post-order: ingredients before consumers
  };
  for (const name of need.keys()) visit(name);
  order.reverse(); // consumers first, so all demand for an item is known before we expand it

  const crafts = new Map();
  for (const name of order) {
    const it = byName.get(name);
    const n = need.get(name) || 0;
    if (n <= 0) continue;
    const out = it.output_count || 1;
    const c = Math.ceil(n / out);
    crafts.set(name, c);
    for (const [ing, per] of ingredientCounts(it.slots)) {
      need.set(ing, (need.get(ing) || 0) + c * per);
    }
  }

  const steps = [...order].reverse()
    .filter(name => crafts.has(name))
    .map(name => {
      const it = byName.get(name);
      const c = crafts.get(name);
      const produced = c * (it.output_count || 1);
      const needed = need.get(name);
      return { name, crafts: c, produced, needed, surplus: produced - needed, item: it };
    });

  const raw = [...need.entries()]
    .filter(([name]) => { const it = byName.get(name); return it && it.kind === 'raw'; })
    .map(([name, qty]) => ({ name, qty, item: byName.get(name) }))
    .sort((a, b) => b.qty - a.qty);

  return { steps, raw, missing: [...missing], cycle };
}

/** "1,234 (19 stacks + 18)" style text for an amount, 64 per stack. */
export function stacks(n, size = 64) {
  const s = Math.floor(n / size), r = n % size;
  if (s === 0) return '';
  return r ? `${s} stack${s > 1 ? 's' : ''} + ${r}` : `${s} stack${s > 1 ? 's' : ''}`;
}
