# Engineering Spec Dictionary

This dictionary defines the exact fields for all **10 product families**.
- **Required = YES**: Missing or ambiguous values change the price or make the part physically wrong, so the system **must** ask the customer or flag for human review instead of guessing.
- **Required = NO**: Helpful for matching/manufacturing, but a missing value does not block initial spec structure.
- **Confirmed by me**: Default `NO` for every engineering value until verified against an internal catalog, IS/ISO/DIN standard, or domain engineer.

---

## 1. Foundation Anchor Bolt (`foundation_anchor_bolt`)

| Field               | Type    | Unit | Allowed Values                                               | Required | Example  | Confirmed by me |
| :------------------ | :------ | :--- | :----------------------------------------------------------- | :------- | :------- | :-------------- |
| `quantity`          | integer | pcs  | `> 0`                                                        | YES      | `500`    | NO              |
| `anchorShape`       | enum    | -    | `L-type`, `J-type`, `plate_type`, `U-bolt`, `straight`       | YES      | `L-type` | NO              |
| `diameter`          | string  | mm   | `M12`, `M16`, `M20`, `M24`, `M30`, `M36`, `M42`, `M48`       | YES      | `M24`    | NO              |
| `totalLength`       | number  | mm   | `150`–`3000`                                                 | YES      | `600`    | NO              |
| `grade`             | enum    | -    | `4.6`, `5.6`, `8.8`, `10.9`, `IS2062_E250`, `SS304`, `SS316` | YES      | `8.8`    | NO              |
| `coating`           | enum    | -    | `black`, `zp`, `hdg`, `ptfe`, `ss_natural`                   | YES      | `hdg`    | NO              |
| `threadLength`      | number  | mm   | `30`–`500`                                                   | NO       | `100`    | NO              |
| `bendLength`        | number  | mm   | `50`–`300` (if L/J type)                                     | NO       | `120`    | NO              |
| `includesNutWasher` | boolean | -    | `true`, `false`                                              | NO       | `true`   | NO              |

---

## 2. Mechanical Anchor (`mechanical_anchor`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | pcs | `> 0` | YES | `500` | NO |
| `anchorType` | enum | - | `wedge_through`, `sleeve`, `drop_in`, `undercut`, `shield` | YES | `wedge_through` | NO |
| `diameter` | string | mm | `M6`, `M8`, `M10`, `M12`, `M16`, `M20`, `M24` | YES | `M16` | NO |
| `length` | number | mm | `40`–`400` | YES | `150` | NO |
| `materialOrGrade` | enum | - | `carbon_steel_5.8`, `carbon_steel_8.8`, `SS304_A2`, `SS316_A4` | YES | `SS316_A4` | NO |
| `coating` | enum | - | `zp`, `hdg`, `sherardized`, `ss_natural` | YES | `ss_natural` | NO |
| `substrate` | enum | - | `cracked_concrete`, `uncracked_concrete`, `solid_rock` | NO | `cracked_concrete` | NO |

---

## 3. Chemical Anchor Stud (`chemical_anchor_stud`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | pcs | `> 0` | YES | `250` | NO |
| `diameter` | string | mm | `M8`, `M10`, `M12`, `M16`, `M20`, `M24`, `M30` | YES | `M20` | NO |
| `length` | number | mm | `80`–`1000` | YES | `260` | NO |
| `grade` | enum | - | `5.8`, `8.8`, `10.9`, `A2-70`, `A4-70`, `A4-80` | YES | `8.8` | NO |
| `coating` | enum | - | `zp`, `hdg`, `ss_natural` | YES | `hdg` | NO |
| `includeResinCartridge` | boolean | - | `true`, `false` | NO | `true` | NO |
| `tipStyle` | enum | - | `chisel_45`, `flat` | NO | `chisel_45` | NO |

---

## 4. Rock Bolt (`rock_bolt`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | pcs | `> 0` | YES | `1000` | NO |
| `rockBoltType` | enum | - | `SDA` (self-drilling), `SN` (grouted rebar), `resin_rebar`, `swellex`, `split_set` | YES | `SDA` | NO |
| `outerDiameter` | number | mm | `25`, `28`, `32`, `38`, `51`, `76` | YES | `32` | NO |
| `length` | number | mm | `1500`–`12000` | YES | `4000` | NO |
| `gradeOrLoad` | string | kN / grade | `Fe500D`, `Fe550D`, `280kN`, `360kN`, `500kN` | YES | `360kN` | NO |
| `coating` | enum | - | `black`, `hdg`, `epoxy_coated` | YES | `black` | NO |
| `threadProfile` | enum | - | `R25`, `R32`, `R38`, `R51`, `T76`, `metric` | NO | `R32` | NO |
| `accessories` | string[] | - | `drill_bit`, `coupler`, `domed_nut`, `bearing_plate` | NO | `["drill_bit", "domed_nut"]` | NO |

---

## 5. Hex Bolt / Nut / Washer (`hex_bolt_nut_washer`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | pcs | `> 0` | YES | `1000` | NO |
| `itemType` | enum | - | `hex_bolt`, `hex_nut`, `flat_washer`, `spring_washer`, `bolt_nut_washer_set` | YES | `hex_bolt` | NO |
| `diameter` | string | mm | `M6`–`M64` | YES | `M20` | NO |
| `length` | number | mm | `16`–`600` (required if `hex_bolt` or `set`) | YES (for bolts) | `150` | NO |
| `grade` | enum | - | `4.6`, `5.6`, `8.8`, `10.9`, `12.9`, `A2-70`, `A2-80`, `A4-70`, `A4-80` | YES | `8.8` | NO |
| `coating` | enum | - | `black`, `zp`, `hdg`, `ptfe`, `ss_natural` | YES | `hdg` | NO |
| `standard` | enum | - | `DIN931`, `DIN933`, `ISO4014`, `ISO4017`, `IS1364` | NO | `DIN931` | NO |

---

## 6. Bearing Plate (`bearing_plate`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | pcs | `> 0` | YES | `500` | NO |
| `plateType` | enum | - | `flat`, `domed`, `grooved` | YES | `domed` | NO |
| `width` | number | mm | `100`–`500` | YES | `150` | NO |
| `length` | number | mm | `100`–`500` | YES | `150` | NO |
| `thickness` | number | mm | `6`–`40` | YES | `10` | NO |
| `centerHoleDiameter` | number | mm | `14`–`80` | YES | `36` | NO |
| `steelGrade` | enum | - | `IS2062_E250`, `IS2062_E350`, `S355` | YES | `IS2062_E250` | NO |
| `coating` | enum | - | `black`, `red_oxide`, `hdg` | YES | `black` | NO |

---

## 7. Lattice Girder (`lattice_girder`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | sets / pcs | `> 0` | YES | `40` | NO |
| `girderType` | enum | - | `3_bar`, `4_bar` | YES | `3_bar` | NO |
| `height` | number | mm | `70`–`250` (truss depth) | YES | `130` | NO |
| `chordBarDiameter` | number | mm | `16`, `20`, `25`, `28`, `32` | YES | `25` | NO |
| `archRadiusOrDrawingRef` | string | mm / ref | numeric radius or drawing ID | YES | `R=4500mm / DWG-LG-02` | NO |
| `segmentLength` | number | mm | `1000`–`6000` | YES | `3500` | NO |
| `steelGrade` | enum | - | `Fe500D`, `B500B`, `IS2062_E250` | YES | `Fe500D` | NO |
| `endPlateIncluded` | boolean | - | `true`, `false` | NO | `true` | NO |

---

## 8. Steel Rib (`steel_rib`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | sets / pcs | `> 0` | YES | `25` | NO |
| `sectionProfile` | string | - | `ISMB150`, `ISMB200`, `ISMB250`, `ISMB300`, `HEB160`, `HEB200` | YES | `ISMB200` | NO |
| `archRadiusOrDrawingRef` | string | mm / ref | numeric radius or drawing ID | YES | `DWG-SR-04` | NO |
| `segmentArcLength` | number | mm | `1000`–`6000` | YES | `4200` | NO |
| `steelGrade` | enum | - | `IS2062_E250`, `IS2062_E350`, `S355` | YES | `IS2062_E250` | NO |
| `coating` | enum | - | `black`, `red_oxide_primer`, `hdg` | YES | `red_oxide_primer` | NO |
| `jointBoltsIncluded` | boolean | - | `true`, `false` | NO | `true` | NO |

---

## 9. Formwork or Beam Support (`formwork_beam_support`)

> [!IMPORTANT]
> Phrases like `"beam forming support"` do **not** identify a single product family. The system must ask the customer whether they mean **formwork props**, a **beam support bracket**, or a **tunnel steel rib**.

| Field               | Type    | Unit       | Allowed Values                                                                    | Required | Example           | Confirmed by me |
| :------------------ | :------ | :--------- | :-------------------------------------------------------------------------------- | :------- | :---------------- | :-------------- |
| `quantity`          | integer | pcs / sets | `> 0`                                                                             | YES      | `200`             | NO              |
| `supportSubType`    | enum    | -          | `telescopic_prop`, `beam_support_bracket`, `heavy_duty_shore`, `tunnel_steel_rib` | YES      | `telescopic_prop` | NO              |
| `loadCapacity`      | number  | kN         | `10`–`500`                                                                        | YES      | `30`              | NO              |
| `spanOrHeightRange` | string  | mm         | e.g., `2000-3500`                                                                 | YES      | `2000-3500`       | NO              |
| `materialGrade`     | enum    | -          | `IS2062_E250`, `IS2062_E350`, `Q235`                                              | YES      | `IS2062_E250`     | NO              |
| `coating`           | enum    | -          | `painted`, `hdg`, `powder_coated`                                                 | YES      | `painted`         | NO              |

---

## 10. Custom Fabricated Part (`custom_fabricated_part`)

| Field | Type | Unit | Allowed Values | Required | Example | Confirmed by me |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `quantity` | integer | pcs | `> 0` | YES | `50` | NO |
| `drawingReference` | string | - | Customer drawing number or attachment filename | YES | `DWG-TNL-88-REV2.pdf` | NO |
| `materialGrade` | enum | - | `IS2062_E250`, `IS2062_E350`, `SS304`, `SS316` | YES | `IS2062_E250` | NO |
| `dimensionsSummary` | string | mm | Bounding dimensions or plate thickness (`L x W x T`) | YES | `300x200x16mm` | NO |
| `coating` | enum | - | `black`, `red_oxide`, `hdg`, `epoxy` | YES | `hdg` | NO |
| `weldingStandard` | string | - | `AWS D1.1`, `ISO 3834`, `none` | NO | `AWS D1.1` | NO |

---

## Deterministic Conflict Rules (checked by plain code, never LLM)

1. **Carbon Steel Property Class vs Stainless Steel Material** (`Confirmed by me: NO`):
   - Carbon/alloy steel property classes (`4.6`, `5.6`, `5.8`, `8.8`, `10.9`, `12.9` per ISO 898-1) **conflict** with stainless steel grades (`SS304`, `SS316`, `A2-70`, `A2-80`, `A4-70`, `A4-80` per ISO 3506).
   - Example: `"M20 x 150 hex bolt, 8.8, SS304"` → **CONFLICT** (`grade` has `8.8` and `SS304`).
2. **Stainless Steel Material vs Zinc/HDG Coating** (`Confirmed by me: NO`):
   - `SS304`/`SS316` paired with `zp` (zinc-plated) or `hdg` (hot-dip galvanized) is flagged as a conflict/warning for human review because stainless steel does not use standard zinc galvanizing.
3. **Bolt Length vs Diameter Sanity** (`Confirmed by me: NO`):
   - A hex bolt where `length < 1.5 * diameter` (e.g., `M24 x 20mm`) is physically invalid and flagged as conflicting.
