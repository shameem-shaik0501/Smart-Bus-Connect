export const DEFAULT_ORIGIN_ID = '4851';
export const DEFAULT_DEST_ID = '14701';

// Canonical primary hub Place IDs that must never be swapped or overwritten
export const CANONICAL_LOCKED_IDS = new Set([
  '4851',  // Guntur
  '14701', // Tenali
  '8831',  // Mangalagiri
  '15881', // Vijayawada
  '11811', // Piduguralla
  '10311', // Narasaraopet
  '10841', // Ongole
  '10471', // Nellore
  '3791',  // Eluru
  '12461', // Rajamahendravaram
  '6161',  // Kakinada
  '15941', // Visakhapatnam
  '14101', // Srikakulam
  '14911', // Tirupathi
  '6021',  // Kadapa
  '7921',  // Kurnool
  '551',   // Anantapur
]);

// Official APSRTC Place IDs verified against the 11,156-stop SmartBus Connect catalog
export const STATIONS = [
  // Guntur & Palnadu (12)
  { id: '4851', name: 'Guntur NTR Bus Station', shortName: 'Guntur', district: 'Guntur', region: 'Guntur & Palnadu', coords: [16.29606, 80.45629], verified: true, aliases: ['guntur', 'guntur ntr', 'guntur bs', 'guntur bus station'] },
  { id: '14701', name: 'Tenali', shortName: 'Tenali', district: 'Guntur', region: 'Guntur & Palnadu', coords: [16.24424, 80.64388], verified: true, aliases: ['tenali', 'tenali bs', 'tenali bus stand'] },
  { id: '8831', name: 'Mangalagiri', shortName: 'Mangalagiri', district: 'Guntur', region: 'Guntur & Palnadu', coords: [16.43396, 80.5657], verified: true, aliases: ['mangalagiri'] },
  { id: '242695', name: 'Chilakaluripet', shortName: 'Chilakaluripet', district: 'Palnadu', region: 'Guntur & Palnadu', coords: [16.09193, 80.15838], verified: true, aliases: ['chilakaluripet', 'chilakaluripeta'] },
  { id: '10311', name: 'Narasaraopet', shortName: 'Narasaraopet', district: 'Palnadu', region: 'Guntur & Palnadu', coords: [16.23585, 80.04145], verified: true, aliases: ['narasaraopet', 'narasaraopeta'] },
  { id: '11811', name: 'Piduguralla', shortName: 'Piduguralla', district: 'Palnadu', region: 'Guntur & Palnadu', coords: [16.48181, 79.87772], verified: true, aliases: ['piduguralla'] },
  { id: '8291', name: 'Macherla', shortName: 'Macherla', district: 'Palnadu', region: 'Guntur & Palnadu', coords: [16.47605, 79.43934], verified: true, aliases: ['macherla'] },
  { id: '13511', name: 'Sattenapalle', shortName: 'Sattenapalle', district: 'Palnadu', region: 'Guntur & Palnadu', coords: [16.39419, 80.15109], verified: true, aliases: ['sattenapalle', 'sattenapalli', 'sattenapally'] },
  { id: '15931', name: 'Vinukonda', shortName: 'Vinukonda', district: 'Palnadu', region: 'Guntur & Palnadu', coords: [16.05482, 79.73982], verified: true, aliases: ['vinukonda'] },
  { id: '13071', name: 'Repalle', shortName: 'Repalle', district: 'Bapatla', region: 'Guntur & Palnadu', coords: [16.02116, 80.83123], verified: true, aliases: ['repalle'] },
  { id: '1331', name: 'Bapatla', shortName: 'Bapatla', district: 'Bapatla', region: 'Guntur & Palnadu', coords: [15.9044, 80.4675], verified: true, aliases: ['bapatla'] },
  { id: '12001', name: 'Ponnur', shortName: 'Ponnur', district: 'Guntur', region: 'Guntur & Palnadu', coords: [16.0715, 80.5522], verified: true, aliases: ['ponnur', 'ponnuru'] },

  // Krishna & NTR (7)
  { id: '15881', name: 'Vijayawada PNBS', shortName: 'Vijayawada', district: 'NTR', region: 'Krishna & NTR', coords: [16.50889, 80.6166], verified: true, aliases: ['vijayawada', 'vijayawada pnbs', 'pnbs', 'pandit nehru bus station'] },
  { id: '8301', name: 'Machilipatnam', shortName: 'Machilipatnam', district: 'Krishna', region: 'Krishna & NTR', coords: [16.1875, 81.1389], verified: true, aliases: ['machilipatnam', 'bandar'] },
  { id: '4701', name: 'Gudivada', shortName: 'Gudivada', district: 'Krishna', region: 'Krishna & NTR', coords: [16.4355, 80.9956], verified: true, aliases: ['gudivada'] },
  { id: '10761', name: 'Nuzvid', shortName: 'Nuzvid', district: 'Eluru', region: 'Krishna & NTR', coords: [16.7881, 80.8465], verified: true, aliases: ['nuzvid', 'nuziveedu'] },
  { id: '10151', name: 'Nandigama', shortName: 'Nandigama', district: 'NTR', region: 'Krishna & NTR', coords: [16.7745, 80.2869], verified: true, aliases: ['nandigama'] },
  { id: '222041', name: 'Jaggaiahpet', shortName: 'Jaggaiahpet', district: 'NTR', region: 'Krishna & NTR', coords: [16.892, 80.0976], verified: true, aliases: ['jaggaiahpet', 'jaggayyapeta', 'jaggayyapet'] },
  { id: '16051', name: 'Vuyyuru', shortName: 'Vuyyuru', district: 'Krishna', region: 'Krishna & NTR', coords: [16.3652, 80.8453], verified: true, aliases: ['vuyyuru', 'vuyyur'] },

  // Prakasam & Nellore (11)
  { id: '10841', name: 'Ongole', shortName: 'Ongole', district: 'Prakasam', region: 'Prakasam & Nellore', coords: [15.5057, 80.0499], verified: true, aliases: ['ongole'] },
  { id: '2741', name: 'Chirala', shortName: 'Chirala', district: 'Bapatla', region: 'Prakasam & Nellore', coords: [15.8238, 80.3522], verified: true, aliases: ['chirala'] },
  { id: '141', name: 'Addanki', shortName: 'Addanki', district: 'Bapatla', region: 'Prakasam & Nellore', coords: [15.811, 79.9737], verified: true, aliases: ['addanki'] },
  { id: '6571', name: 'Kandukur', shortName: 'Kandukur', district: 'SPSR Nellore', region: 'Prakasam & Nellore', coords: [15.2165, 79.9039], verified: true, aliases: ['kandukur', 'kandukuru'] },
  { id: '9001', name: 'Markapur', shortName: 'Markapur', district: 'Prakasam', region: 'Prakasam & Nellore', coords: [15.7366, 79.2704], verified: true, aliases: ['markapur', 'markapuram'] },
  { id: '11931', name: 'Podili', shortName: 'Podili', district: 'Prakasam', region: 'Prakasam & Nellore', coords: [15.6056, 79.6159], verified: true, aliases: ['podili'] },
  { id: '6611', name: 'Kanigiri', shortName: 'Kanigiri', district: 'Prakasam', region: 'Prakasam & Nellore', coords: [15.4084, 79.5096], verified: true, aliases: ['kanigiri'] },
  { id: '10471', name: 'Nellore', shortName: 'Nellore', district: 'SPSR Nellore', region: 'Prakasam & Nellore', coords: [14.4426, 79.9865], verified: true, aliases: ['nellore', 'nellore bs'] },
  { id: '6851', name: 'Kavali', shortName: 'Kavali', district: 'SPSR Nellore', region: 'Prakasam & Nellore', coords: [14.9132, 79.993], verified: true, aliases: ['kavali'] },
  { id: '4731', name: 'Gudur', shortName: 'Gudur', district: 'Tirupati', region: 'Prakasam & Nellore', coords: [14.1463, 79.8504], verified: true, aliases: ['gudur', 'guduru'] },
  { id: '971', name: 'Atmakur Nellore', shortName: 'Atmakur', district: 'SPSR Nellore', region: 'Prakasam & Nellore', coords: [14.62495, 79.62218], verified: true, aliases: ['atmakur n', 'atmakur nellore', 'atmakur nlr', 'atmakur(nlr)', 'atmakur'] },

  // Godavari & North Coastal (13)
  { id: '3791', name: 'Eluru', shortName: 'Eluru', district: 'Eluru', region: 'Godavari & North Coastal', coords: [16.7107, 81.0952], verified: true, aliases: ['eluru'] },
  { id: '5741', name: 'Jangareddygudem', shortName: 'Jangareddygudem', district: 'Eluru', region: 'Godavari & North Coastal', coords: [17.1225, 81.2923], verified: true, aliases: ['jangareddygudem', 'jangareddy gudem', 'jangareddigudem'] },
  { id: '14401', name: 'Tadepalligudem', shortName: 'Tadepalligudem', district: 'West Godavari', region: 'Godavari & North Coastal', coords: [16.8147, 81.5272], verified: true, aliases: ['tadepalligudem', 'tadepalligudem old bridge'] },
  { id: '14621', name: 'Tanuku', shortName: 'Tanuku', district: 'West Godavari', region: 'Godavari & North Coastal', coords: [16.7565, 81.6815], verified: true, aliases: ['tanuku'] },
  { id: '1701', name: 'Bhimavaram', shortName: 'Bhimavaram', district: 'West Godavari', region: 'Godavari & North Coastal', coords: [16.5449, 81.5212], verified: true, aliases: ['bhimavaram'] },
  { id: '12461', name: 'Rajamahendravaram', shortName: 'Rajamahendravaram', district: 'East Godavari', region: 'Godavari & North Coastal', coords: [17.0005, 81.804], verified: true, aliases: ['rajamahendravaram', 'rajahmundry'] },
  { id: '6161', name: 'Kakinada', shortName: 'Kakinada', district: 'Kakinada', region: 'Godavari & North Coastal', coords: [16.9891, 82.2475], verified: true, aliases: ['kakinada'] },
  { id: '381', name: 'Amalapuram', shortName: 'Amalapuram', district: 'Konaseema', region: 'Godavari & North Coastal', coords: [16.5787, 82.0061], verified: true, aliases: ['amalapuram'] },
  { id: '15041', name: 'Tuni', shortName: 'Tuni', district: 'Kakinada', region: 'Godavari & North Coastal', coords: [17.3574, 82.5461], verified: true, aliases: ['tuni'] },
  { id: '511', name: 'Anakapalle', shortName: 'Anakapalle', district: 'Anakapalli', region: 'Godavari & North Coastal', coords: [17.6913, 83.0039], verified: true, aliases: ['anakapalle', 'anakapalli'] },
  { id: '15941', name: 'Visakhapatnam Dwaraka', shortName: 'Visakhapatnam', district: 'Visakhapatnam', region: 'Godavari & North Coastal', coords: [17.72393, 83.30636], verified: true, aliases: ['visakhapatnam', 'visakhapatnam dwaraka', 'vizag', 'dwaraka bus station'] },
  { id: '15981', name: 'Vizianagaram', shortName: 'Vizianagaram', district: 'Vizianagaram', region: 'Godavari & North Coastal', coords: [18.1067, 83.3956], verified: true, aliases: ['vizianagaram'] },
  { id: '14101', name: 'Srikakulam', shortName: 'Srikakulam', district: 'Srikakulam', region: 'Godavari & North Coastal', coords: [18.2949, 83.8938], verified: true, aliases: ['srikakulam'] },

  // Rayalaseema (7)
  { id: '14911', name: 'Tirupathi', shortName: 'Tirupathi', district: 'Tirupati', region: 'Rayalaseema', coords: [13.6288, 79.4192], verified: true, aliases: ['tirupathi', 'tirupati'] },
  { id: '8331', name: 'Madanapalle', shortName: 'Madanapalle', district: 'Annamayya', region: 'Rayalaseema', coords: [13.5503, 78.5029], verified: true, aliases: ['madanapalle', 'madanapalli', 'madanapally'] },
  { id: '6021', name: 'Kadapa', shortName: 'Kadapa', district: 'YSR Kadapa', region: 'Rayalaseema', coords: [14.4673, 78.8242], verified: true, aliases: ['kadapa', 'cuddapah'] },
  { id: '12151', name: 'Proddatur', shortName: 'Proddatur', district: 'YSR Kadapa', region: 'Rayalaseema', coords: [14.7502, 78.5481], verified: true, aliases: ['proddatur', 'proddutur'] },
  { id: '7921', name: 'Kurnool', shortName: 'Kurnool', district: 'Kurnool', region: 'Rayalaseema', coords: [15.8281, 78.0373], verified: true, aliases: ['kurnool'] },
  { id: '10201', name: 'Nandyal', shortName: 'Nandyal', district: 'Nandyal', region: 'Rayalaseema', coords: [15.4777, 78.4836], verified: true, aliases: ['nandyal', 'nandyala'] },
  { id: '551', name: 'Anantapur', shortName: 'Anantapur', district: 'Anantapur', region: 'Rayalaseema', coords: [14.6819, 77.6006], verified: true, aliases: ['anantapur', 'ananthapuramu', 'anantapuram'] },
];

export const VERIFIED_DEFAULT_STATION_IDS = new Set(STATIONS.map((s) => s.id));

export const QUICK_CORRIDORS = [
  { originId: '4851', destId: '14701', label: 'Guntur → Tenali' },
  { originId: '4851', destId: '15881', label: 'Guntur → Vijayawada' },
  { originId: '4851', destId: '11811', label: 'Guntur → Piduguralla' },
  { originId: '10471', destId: '10841', label: 'Nellore → Ongole' },
  { originId: '15881', destId: '15941', label: 'Vijayawada → Visakhapatnam' },
];

/**
 * Applies Place ID and GPS coordinate overrides (from the 11,156-stop catalog or user edits)
 * onto the 50 featured Andhra Pradesh hubs while keeping canonical IDs (4851 Guntur, 14701 Tenali) locked.
 */
export function getStationsWithOverrides(idOverrides = {}, coordOverrides = {}) {
  return STATIONS.map((st) => {
    if (CANONICAL_LOCKED_IDS.has(st.id)) {
      return {
        ...st,
        defaultId: st.id,
        id: st.id,
        coords: st.coords,
        verified: true,
      };
    }

    const rawOverride =
      typeof idOverrides[st.id] === 'string' ? idOverrides[st.id].trim() : '';
    const hasOverride =
      rawOverride.length > 0 && !CANONICAL_LOCKED_IDS.has(rawOverride);
    const activeId = hasOverride ? rawOverride : st.id;
    const customCoords = coordOverrides[st.id] || coordOverrides[activeId];
    return {
      ...st,
      defaultId: st.id,
      id: activeId,
      coords:
        Array.isArray(customCoords) && customCoords.length === 2
          ? customCoords
          : st.coords,
      verified: Boolean(st.verified || hasOverride),
    };
  });
}

export function findStationById(id, idOverrides = {}, coordOverrides = {}) {
  const target = String(id).trim();
  const list = getStationsWithOverrides(idOverrides, coordOverrides);
  return (
    list.find((s) => s.id === target) ||
    list.find((s) => s.defaultId === target) ||
    null
  );
}
