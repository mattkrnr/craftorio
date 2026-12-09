# Craftorio

Planner for Craftorio, a Factorio-style autocrafting factory in Minecraft.

- **Items:** every autocrafted item (Tiers 1–4), grouped by building (Sawmill, Stonemason, Redstone Works, Compaction & Utility). Each one shows its 3×3 crafter layout, which recipes use it, and its raw inputs with their source farms.
- **Calculator:** pick items and amounts and get the full crafting tree down to raw inputs: crafts per step, spare output, totals and stacks.
- **Buses:** one track per ingredient. An ingredient used by 2+ crafters gets a bus, otherwise a direct feed (can be overridden). Shows where each track starts and stops, demand per hour from each station's target rate, and the hoppers you've entered per station.
- **Storage:** cap container and comparator signal per item, converted to roughly how many items stop production.
- **Progress:** mark buildings, raw-input farms and autocrafters as Planned, Building or Done.

Anyone can view. Only Matt can edit; sign in with Google or an email link.

Static files (`index.html`, `app.js`, `calc.js`) hosted on GitHub Pages. Data lives in the WheelOfWhimsy Supabase project (`craftorio_items`, `craftorio_buildings`). Row-level security gives everyone read access and limits writes to Matt's account.
