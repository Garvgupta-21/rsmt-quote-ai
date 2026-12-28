import type { ProductFamily } from "@rsmt/shared";

export interface FieldRuleDef {
  fieldName: string;
  required: boolean;
  unit?: string;
  min?: number;
  max?: number;
  allowedOptions?: readonly string[];
  whyMatters: string;
}

export interface FamilyRuleDef {
  family: ProductFamily;
  displayName: string;
  fields: readonly FieldRuleDef[];
}

export const SPEC_DICTIONARY: Record<ProductFamily, FamilyRuleDef> = {
  foundation_anchor_bolt: {
    family: "foundation_anchor_bolt",
    displayName: "Foundation Anchor Bolt",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 1_000_000, whyMatters: "Determines batch pricing and MOQ." },
      { fieldName: "anchorShape", required: true, allowedOptions: ["L-type", "J-type", "plate_type", "U-bolt", "straight"], whyMatters: "Changes bending labor, plate welding, and weight." },
      { fieldName: "diameter", required: true, unit: "mm", allowedOptions: ["M12", "M16", "M20", "M24", "M30", "M36", "M42", "M48"], whyMatters: "Sets rod cross-section weight and raw steel cost." },
      { fieldName: "totalLength", required: true, unit: "mm", min: 150, max: 3000, whyMatters: "Sets total steel bar length per piece." },
      { fieldName: "grade", required: true, allowedOptions: ["4.6", "5.6", "8.8", "10.9", "IS2062_E250", "SS304", "SS316"], whyMatters: "High-tensile or stainless steel changes material cost 2x-4x." },
      { fieldName: "coating", required: true, allowedOptions: ["black", "zp", "hdg", "ptfe", "ss_natural"], whyMatters: "Tunnel/outdoor dampness needs HDG or stainless protection." },
    ],
  },
  mechanical_anchor: {
    family: "mechanical_anchor",
    displayName: "Mechanical Anchor",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 1_000_000, whyMatters: "Determines box/bulk pricing." },
      { fieldName: "anchorType", required: true, allowedOptions: ["wedge_through", "sleeve", "drop_in", "undercut", "shield"], whyMatters: "Different expansion mechanisms have different load ratings." },
      { fieldName: "diameter", required: true, unit: "mm", allowedOptions: ["M6", "M8", "M10", "M12", "M16", "M20", "M24"], whyMatters: "Must match drill hole and load capacity." },
      { fieldName: "length", required: true, unit: "mm", min: 40, max: 400, whyMatters: "Determines embedment depth and fixture thickness." },
      { fieldName: "materialOrGrade", required: true, allowedOptions: ["carbon_steel_5.8", "carbon_steel_8.8", "SS304_A2", "SS316_A4"], whyMatters: "Sets corrosion and tensile strength rating." },
      { fieldName: "coating", required: true, allowedOptions: ["zp", "hdg", "sherardized", "ss_natural"], whyMatters: "Required for wet tunnel environments." },
    ],
  },
  chemical_anchor_stud: {
    family: "chemical_anchor_stud",
    displayName: "Chemical Anchor Stud",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 1_000_000, whyMatters: "Sets pack pricing and resin cartridge count." },
      { fieldName: "diameter", required: true, unit: "mm", allowedOptions: ["M8", "M10", "M12", "M16", "M20", "M24", "M30"], whyMatters: "Determines stud size and hole volume." },
      { fieldName: "length", required: true, unit: "mm", min: 80, max: 1000, whyMatters: "Sets embedment depth." },
      { fieldName: "grade", required: true, allowedOptions: ["5.8", "8.8", "10.9", "A2-70", "A4-70", "A4-80"], whyMatters: "Changes alloy/stainless steel cost." },
      { fieldName: "coating", required: true, allowedOptions: ["zp", "hdg", "ss_natural"], whyMatters: "Protects exposed threaded section." },
    ],
  },
  rock_bolt: {
    family: "rock_bolt",
    displayName: "Rock Bolt",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 500_000, whyMatters: "Sets manufacturing batch and freight." },
      { fieldName: "rockBoltType", required: true, allowedOptions: ["SDA", "SN", "resin_rebar", "swellex", "split_set"], whyMatters: "Completely different drilling/grouting systems." },
      { fieldName: "outerDiameter", required: true, unit: "mm", min: 20, max: 80, whyMatters: "Sets bar/tube size and coupler match." },
      { fieldName: "length", required: true, unit: "mm", min: 1500, max: 12000, whyMatters: "Sets steel length per rock bolt." },
      { fieldName: "gradeOrLoad", required: true, allowedOptions: ["Fe500D", "Fe550D", "280kN", "360kN", "500kN"], whyMatters: "Determines rock-support tensile capacity." },
      { fieldName: "coating", required: true, allowedOptions: ["black", "hdg", "epoxy_coated"], whyMatters: "Required for permanent vs temporary tunnel support." },
    ],
  },
  hex_bolt_nut_washer: {
    family: "hex_bolt_nut_washer",
    displayName: "Hex Bolt / Nut / Washer",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 5_000_000, whyMatters: "Sets bulk pricing." },
      { fieldName: "itemType", required: true, allowedOptions: ["hex_bolt", "hex_nut", "flat_washer", "spring_washer", "bolt_nut_washer_set"], whyMatters: "Changes unit weight and HSN code." },
      { fieldName: "diameter", required: true, unit: "mm", whyMatters: "Sets thread size (e.g., M20 vs M24)." },
      { fieldName: "length", required: false, unit: "mm", min: 16, max: 600, whyMatters: "Required when itemType is hex_bolt or set." },
      { fieldName: "grade", required: true, allowedOptions: ["4.6", "5.6", "8.8", "10.9", "12.9", "A2-70", "A2-80", "A4-70", "A4-80"], whyMatters: "Carbon steel vs stainless steel changes cost and standard." },
      { fieldName: "coating", required: true, allowedOptions: ["black", "zp", "hdg", "ptfe", "ss_natural"], whyMatters: "Affects thread tolerance and corrosion life." },
    ],
  },
  bearing_plate: {
    family: "bearing_plate",
    displayName: "Bearing Plate",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 500_000, whyMatters: "Sets plate cutting batch." },
      { fieldName: "plateType", required: true, allowedOptions: ["flat", "domed", "grooved"], whyMatters: "Domed/grooved plates require pressing dies." },
      { fieldName: "width", required: true, unit: "mm", min: 100, max: 500, whyMatters: "Determines steel plate weight." },
      { fieldName: "length", required: true, unit: "mm", min: 100, max: 500, whyMatters: "Determines steel plate weight." },
      { fieldName: "thickness", required: true, unit: "mm", min: 6, max: 40, whyMatters: "Directly scales steel weight and load capacity." },
      { fieldName: "centerHoleDiameter", required: true, unit: "mm", min: 14, max: 80, whyMatters: "Must fit the rock bolt / anchor rod." },
      { fieldName: "steelGrade", required: true, allowedOptions: ["IS2062_E250", "IS2062_E350", "S355"], whyMatters: "Changes raw plate cost." },
      { fieldName: "coating", required: true, allowedOptions: ["black", "red_oxide", "hdg"], whyMatters: "Corrosion protection." },
    ],
  },
  lattice_girder: {
    family: "lattice_girder",
    displayName: "Lattice Girder",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 50_000, whyMatters: "Sets fabrication run." },
      { fieldName: "girderType", required: true, allowedOptions: ["3_bar", "4_bar"], whyMatters: "3-bar vs 4-bar changes steel weight and welding." },
      { fieldName: "height", required: true, unit: "mm", min: 70, max: 250, whyMatters: "Sets shotcrete thickness and truss depth." },
      { fieldName: "chordBarDiameter", required: true, unit: "mm", allowedOptions: ["16", "20", "25", "28", "32"], whyMatters: "Primary driver of steel tonnage." },
      { fieldName: "archRadiusOrDrawingRef", required: true, whyMatters: "Required to bend the girder to the tunnel profile." },
      { fieldName: "segmentLength", required: true, unit: "mm", min: 1000, max: 6000, whyMatters: "Sets segment weight and joint plate count." },
      { fieldName: "steelGrade", required: true, allowedOptions: ["Fe500D", "B500B", "IS2062_E250"], whyMatters: "Structural strength grade." },
    ],
  },
  steel_rib: {
    family: "steel_rib",
    displayName: "Steel Rib",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 50_000, whyMatters: "Sets bending & fabrication batch." },
      { fieldName: "sectionProfile", required: true, allowedOptions: ["ISMB150", "ISMB200", "ISMB250", "ISMB300", "HEB160", "HEB200"], whyMatters: "Defines kg/meter of rolled steel beam." },
      { fieldName: "archRadiusOrDrawingRef", required: true, whyMatters: "Needed for cold/hot curving radius." },
      { fieldName: "segmentArcLength", required: true, unit: "mm", min: 1000, max: 6000, whyMatters: "Determines beam length and splice joints." },
      { fieldName: "steelGrade", required: true, allowedOptions: ["IS2062_E250", "IS2062_E350", "S355"], whyMatters: "Structural steel cost." },
      { fieldName: "coating", required: true, allowedOptions: ["black", "red_oxide_primer", "hdg"], whyMatters: "Primer or galvanizing cost." },
    ],
  },
  formwork_beam_support: {
    family: "formwork_beam_support",
    displayName: "Formwork / Beam Support",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 100_000, whyMatters: "Sets order quantity." },
      { fieldName: "supportSubType", required: true, allowedOptions: ["telescopic_prop", "beam_support_bracket", "heavy_duty_shore", "tunnel_steel_rib"], whyMatters: "Completely different products with 5x-10x price difference." },
      { fieldName: "loadCapacity", required: true, unit: "kN", min: 10, max: 500, whyMatters: "Determines tube thickness and safety factor." },
      { fieldName: "spanOrHeightRange", required: true, whyMatters: "Determines inner/outer pipe lengths." },
      { fieldName: "materialGrade", required: true, allowedOptions: ["IS2062_E250", "IS2062_E350", "Q235"], whyMatters: "Steel grade." },
      { fieldName: "coating", required: true, allowedOptions: ["painted", "hdg", "powder_coated"], whyMatters: "Surface finish cost." },
    ],
  },
  custom_fabricated_part: {
    family: "custom_fabricated_part",
    displayName: "Custom Fabricated Part",
    fields: [
      { fieldName: "quantity", required: true, unit: "pcs", min: 1, max: 100_000, whyMatters: "Sets setup/nesting cost." },
      { fieldName: "drawingReference", required: true, whyMatters: "Cannot fabricate custom steel without a drawing." },
      { fieldName: "materialGrade", required: true, allowedOptions: ["IS2062_E250", "IS2062_E350", "SS304", "SS316"], whyMatters: "Sets raw plate/section cost." },
      { fieldName: "dimensionsSummary", required: true, whyMatters: "Determines steel weight and cutting time." },
      { fieldName: "coating", required: true, allowedOptions: ["black", "red_oxide", "hdg", "epoxy"], whyMatters: "Finishing cost." },
    ],
  },
};
