# Gear pictures: the art brief

This brief lists every picture the games' gear needs, what each one shows, and how to deliver them. The gear itself and its rules are in `src/lib/games/gear/`.

You need to draw **64 pictures**:

- **35 shared pictures for ordinary pieces.** Every Common, Magic, Rare and Set piece of one kind uses the same picture. LiferOS draws a coloured glow behind it to show its rarity.
- **16 legendaries.** Each one has its own design.
- **13 pieces of the three legendary sets:**
  - the Temple Keeper, 5 pieces;
  - the Tidewarden, 4 pieces;
  - the Goblin King's Hoard, 4 pieces.

  The pieces of a set share one look, and each set's look is its own.

## What to deliver

| | |
|---|---|
| Size | 1024 × 1024 px, square |
| Format | PNG with a transparent background |
| Framing | The piece alone, centred, filling about 80% of the square, with about 100 px clear on every side |
| Nothing else | No ground, no cast shadow, no glow, no frame, no text. LiferOS adds the glow and the frame. |
| File names | `<id>.png`, exactly as in the tables below (for example `oak-staff.png`) |

Put the files in any folder. `node scripts/games-gear.mjs --from <folder>` checks them and makes the WebP files that LiferOS and LiferCompanion use: `public/games/gear/<id>.webp` (512 px) and `<id>-256.webp` (256 px). It also takes the export's own names (`<name>_<id>.png`, as a file or as a folder holding one PNG), and running it again replaces a picture. Until a picture arrives, its piece shows a placeholder sign in its rarity's frame, so the pictures can come in a few at a time.

**Delivered:** all 64. The Keeper's lamp was drawn as a helmet, and its circlet looks like a ring, so the two pieces were changed to match the pictures:

- the Keeper's Lamp became **the Keeper's Helm**, worn on the head;
- the Keeper's Circlet became **the Keeper's Ring**.

The delivered files `keeper_lamp` and `keeper_circlet` are read as `keeper-helm` and `keeper-ring`.

**Why 1024 px:**

- The largest a piece is shown is on its own sheet: about 240 px on the computer, or 160 dp on the phone, which is 480 px on a sharp screen.
- The smallest is a stash tile: 48 dp, about 144 px.
- 1024 leaves room to scale down cleanly to both.

## The look

- **Style:** the same as the enemy and merchant pictures. Painted, with bold dark ink outlines and rich colour: warm torchlight against cool shadow.
- **Light:** from the upper left, the same on every piece.
- **View:** a slight three-quarter view, as if the item is lying in a game inventory.
- **Weapons and other long pieces** lie on the diagonal, grip at the lower left and tip at the upper right.
- **Readable at 48 px:** each piece needs a strong silhouette, without fine detail near its edges.
- **Ordinary pieces are plain:** worn, honest materials such as wood, leather, iron and cloth. Their glow carries the rarity, so one plain picture works for every rarity. Keep their colours fairly neutral, so the glow reads.
- **Legendaries are special:** more ornate, each of its own design, and they may carry their own light (a flame, runes, a living glow). Their background is still transparent.

## The glow LiferOS adds (don't paint it)

| Rarity | Glow behind the piece |
|---|---|
| Common | none, only a faint grey edge |
| Magic | blue |
| Rare | gold |
| Set | green |
| Legendary | ember orange, on its own picture |

Each piece's rarity is also written on it and marked on its frame, so nobody has to tell rarities apart by colour.

## Ordinary pieces: 35 shared pictures

### Weapon (10)

Each weapon favours one Temple attribute: hits of that attribute land harder.

| id | Name | Favours | What it looks like |
|---|---|---|---|
| `hand-axe` | Hand Axe | Vitality | A short wooden haft wrapped in leather, and one bearded iron blade with a few nicks |
| `war-hammer` | War Hammer | Vitality | An iron block head with one flat face and one spike, and iron bands up the haft |
| `oak-staff` | Oak Staff | Knowledge | A gnarled oak staff whose top curls round a small pale crystal |
| `brass-rod` | Brass Rod | Knowledge | A slim brass rod topped with a small armillary sphere (rings round a bead) |
| `flanged-mace` | Flanged Mace | Spirit | A silver flanged head with a small sun engraved on it, and white cloth on the grip |
| `censer` | Censer | Spirit | A bronze incense burner on a short chain with a handle, and a thin curl of smoke |
| `short-sword` | Short Sword | Dexterity | A straight double-edged blade, a plain crossguard and a leather grip |
| `curved-dagger` | Curved Dagger | Dexterity | A curved blade, a wrapped grip and a small ring at the pommel |
| `spear` | Spear | Endurance | An ash shaft, a leaf-shaped iron head and a short red tassel below it |
| `miners-pick` | Miner's Pick | Endurance | An iron pick head on a worn wooden haft, with a lantern hook on it |

### Off-hand (5)

| id | Name | What it looks like |
|---|---|---|
| `round-shield` | Round Shield | A wooden round shield with an iron rim and boss, and scuffed paint |
| `kite-shield` | Kite Shield | A tall kite shield edged in iron, with a plain painted tower on it |
| `buckler` | Buckler | A small dented steel parrying shield, seen with its hand grip |
| `tome` | Tome | A thick leather book with a brass clasp and a ribbon |
| `lantern` | Lantern | An iron hooded lantern with a warm flame |

### Head (4)

| id | Name | What it looks like |
|---|---|---|
| `leather-cap` | Leather Cap | A stitched leather cap with ear flaps |
| `iron-helm` | Iron Helm | A rounded iron helm with a nose guard |
| `deep-hood` | Deep Hood | A heavy cloth hood, its opening in shadow (no face) |
| `circlet` | Circlet | A thin silver circlet with one small stone |

### Body (4)

| id | Name | What it looks like |
|---|---|---|
| `padded-tunic` | Padded Tunic | A quilted cloth tunic with a belt |
| `chain-shirt` | Chain Shirt | A short-sleeved mail shirt |
| `breastplate` | Breastplate | A steel breastplate with leather straps |
| `robe` | Robe | A layered robe with a wide sash |

### Hands (3)

| id | Name | What it looks like |
|---|---|---|
| `leather-gloves` | Leather Gloves | A pair of worn leather gloves |
| `gauntlets` | Gauntlets | A pair of jointed steel gauntlets |
| `hand-wraps` | Hand Wraps | Two rolls of cloth hand wrap, one partly unwound |

### Feet (3)

| id | Name | What it looks like |
|---|---|---|
| `trail-boots` | Trail Boots | A pair of laced leather walking boots, with mud on the soles |
| `iron-boots` | Iron Boots | A pair of iron-shod boots with plated shins |
| `soft-shoes` | Soft Shoes | A pair of soft cloth shoes with wrapped ankles |

### Neck (3)

| id | Name | What it looks like |
|---|---|---|
| `pendant` | Pendant | A polished river stone on a leather cord |
| `amulet` | Amulet | A round gold amulet with a simple engraving, on a chain |
| `token` | Token | A carved wooden token with a small knot pattern, on a cord |

### Ring (3)

| id | Name | What it looks like |
|---|---|---|
| `iron-band` | Iron Band | A plain iron ring |
| `signet` | Signet | A ring with a flat engraved seal |
| `gem-ring` | Gem Ring | A gold ring with one clear set stone (clear, so the glow can tint it) |

## Legendaries: 16 pictures, each its own

The power is listed so the picture can show it.

| id | Name | Worn as | Its power | What it looks like |
|---|---|---|---|---|
| `first-light` | First Light | Weapon (sword) | Hits from a workout, run or walk started before 9:00 land twice | A short sword whose pale blade glows like sunrise from the hilt up, with a crossguard shaped like rays and wisps of morning mist |
| `patient-oak` | The Patient Oak | Weapon (staff) | Grows on each day every habit is kept: 3% more to every hit, up to 30%. A missed habit halves it. | A living staff with green leaves and acorns, roots coiled at its foot, and gold sap glowing in its knots |
| `inkfall` | Inkfall | Weapon (dagger) | Clearing the day's flashcard reviews hits for a quarter of your usual day | A dagger whose blade is a long black quill nib, dripping ink that turns into glowing letters in the air |
| `bellwether` | Bellwether | Weapon (censer) | A ritual of 10 minutes or more rings it: the enemy's clock stops for an hour, and in a raid the boss's next rally fails | A bronze bell swung on a chain and handle, with soft rings of sound spreading from it |
| `ledger-of-days` | The Ledger of Days | Off-hand (tome) | The morning preview and the evening review each heal 15 HP and hit for a tenth of your usual day | A thick tome with a sun on the front cover and a moon on the back, gold and silver page edges, and a ribbon from each |
| `night-lantern` | The Night Lantern | Off-hand (lantern) | A night of 7 to 9 hours' sleep fills it: it blocks the day's first strike and heals 20 HP | A dark iron lantern with a small sleeping crescent moon inside instead of a flame, and tiny stars drifting out |
| `stillwater` | Stillwater | Off-hand (shield) | On a day with a ritual, strikes hurt half as much | A round shield whose face is a still, dark pool reflecting a moon, with one ripple at its centre |
| `crown-of-small-things` | The Crown of Small Things | Head | Every finished card and every ticked step lands half again as hard | A modest crown made of small everyday things fused in gold: a key, a nail, a button and a tiny bell |
| `quiet-hood` | The Quiet Hood | Head | During a Deep focus session kept clear, hits land twice as hard | A charcoal hood lined in deep blue, with a field of quiet stars inside it where a face would be |
| `ironwood-mail` | Ironwood Mail | Body | 25% more max HP, and 1% more for each workout in the run, up to 25% | Armour of overlapping wooden scales edged in iron, with a knot of living wood at the chest glowing green |
| `mended-coat` | The Mended Coat | Body | After a day without a hit, the next day's first three hits land three times as hard | A much-travelled coat covered in patches, every seam mended with glowing gold lines |
| `masons-grips` | Mason's Grips | Hands | Every fifth hit is a critical hit | Heavy work gloves dusted with stone, with chisel marks on the cuffs and faint glowing mortar lines across the knuckles |
| `ten-thousand` | Ten Thousand | Feet | A day of 10,000 steps hits for a quarter of your usual day, and these boots never wear | Worn leather boots with brass-ribbon laces and a small brass compass on one cuff, with glowing footprints trailing behind |
| `heartstone` | Heartstone | Neck | Once a run, a strike that would make you fall leaves you at 1 HP instead | A red stone in a cage of silver wire, on a chain, with light beating inside it like a heart |
| `iron-promise` | The Iron Promise | Ring | Each day a habit streak continues adds 2% to every hit, up to 30% | A ring made of tiny closed chain links fused into a band, one link glowing |
| `hearth-ring` | The Hearth Ring | Ring | A logged day within your calorie and protein targets heals 10 HP, and the next day's hits land 10% harder | A copper ring with a tiny hearth fire burning inside a clear stone |

## The legendary sets: 13 pictures

The three sets are often worn mixed, so each set must be easy to tell from the others at a glance:

- **The Temple Keeper:** white stone and pale gold, calm and clean.
- **The Tidewarden:** sea-glass teal, pearl and wet silver, lit like light through water.
- **The Goblin King's Hoard:** gaudy gold, mismatched gems and crude goblin iron. It glitters, and looks a little ridiculous.

### The Temple Keeper: 5 pictures

It rewards a balanced life and drops from any boss. All five pieces share one look: white stone and pale gold, worn smooth, each set with one gem in its attribute's colour. The gem colours are close to LiferOS's attribute colours:

- Vitality: red, `#e0475f`
- Knowledge: blue, `#2585c7`
- Spirit: violet, `#8a5cf0`
- Dexterity: amber, `#eda100`
- Endurance: green, `#199e70`

| id | Name | Worn as | Gem | What it looks like |
|---|---|---|---|---|
| `keeper-helm` | The Keeper's Helm | Head | Spirit, violet | A white stone helm with gold filigree and a violet gem at the side, with a small gold oil lamp burning on its brow |
| `keeper-ring` | The Keeper's Ring | Ring | Knowledge, blue | A broad white stone band with gold filigree and one blue gem |
| `keeper-mantle` | The Keeper's Mantle | Body | Vitality, red | A white and gold mantle that rests on the shoulders, fastened by a stone clasp with a red gem |
| `keeper-gloves` | The Keeper's Gloves | Hands | Dexterity, amber | A pair of fine white leather gloves with gold-tipped fingers and an amber gem at each wrist |
| `keeper-road` | The Keeper's Road | Feet | Endurance, green | A pair of pale stone-grey boots with gold greaves and a green gem at each ankle |

### The Tidewarden: 4 pictures

The gear of whoever kept the Abyssal Grotto before the slimes came. It rewards rest and recovery (sleep, water, a good night), and drops from the King Slime.

- **Materials:** sea-glass in deep teal and pale green, pearl, and silver that looks wet.
- **Light:** each piece carries a soft, wavering light, like sun seen from under water.
- **Motif:** every piece has one pearl.

| id | Name | Worn as | What it looks like |
|---|---|---|---|
| `tide-trident` | The Tidewarden's Trident | Weapon | A slim silver trident with sea-glass prongs, a pearl where the prongs meet, and a ribbon of water curling round the shaft. It lies on the diagonal, like the other weapons. |
| `tide-pearl` | The Tidewarden's Pearl | Neck | A large dark pearl in a cage of pale coral, on a fine silver chain, with a slow ripple of light inside it |
| `tide-scale` | The Tidewarden's Scale | Body | A coat of overlapping sea-glass scales in teal and silver, like a fish's side, edged with small pearls at the collar and hem |
| `tide-ring` | The Tidewarden's Ring | Ring | A ring of pale coral holding one drop of water that never falls, light caught inside it, and a seed pearl beside it |

### The Goblin King's Hoard: 4 pictures

Everything the Goblin King took. It rewards getting things done (finished cards, goal steps, focus), and drops from the Goblin King.

- **Materials:** gaudy yellow gold, crude dark iron hammered by goblins, bone trim, and gems that don't match, one of each colour.
- **Character:** every piece is a bit too big, a bit crooked, and mended badly. It's treasure, but goblin treasure.
- **Motif:** every piece has one gem that doesn't match the rest.

| id | Name | Worn as | What it looks like |
|---|---|---|---|
| `hoard-crown` | The Goblin King's Crown | Head | A crown of bent gold, too big for a human head, studded with mismatched gems, one prong snapped and tied back on with string |
| `hoard-cleaver` | The Goblin King's Cleaver | Weapon | A broad cleaver, its iron blade edged in gold and nicked with notches, on a bone handle wrapped in a scrap of red cloth. It lies on the diagonal. |
| `hoard-coffer` | The Goblin King's Coffer | Off-hand | A small iron-bound chest carried by a handle, its lid cracked open, with gold coins, a gem and a string of pearls spilling over the edge |
| `hoard-key` | The Goblin King's Key | Ring | A fat gold ring with a little iron key hanging from it on a short chain, and a gem set crooked in the band |

## Not needed

- **Magic and Rare set pieces** use their kind's shared picture with the green glow.
- **The supplies** (potion, whetstone and the rest) keep the signs they have now.

If you'd like any of these to have their own pictures later, they can be added under the same rules.
