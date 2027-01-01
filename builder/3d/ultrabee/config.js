// Sur-Ron Ultra Bee 3D Builder — Model & Swap Configuration
// To drop in a real RealityScan / Blender .glb later:
//   1. Place the compressed .glb (Draco or Meshopt, < 8 MB) in /builder/3d/models/
//   2. Change MODEL_CONFIG.url below and set isPlaceholder: false
//   3. Map your .glb mesh names into MODEL_CONFIG.slots (see README.md)

export const MODEL_CONFIG = {
  url: '/builder/3d/models/ultrabee-placeholder.glb',
  isPlaceholder: true,
  placeholderBanner: 'Placeholder model — real Ultra Bee scan coming',
  dracoDecoderPath: '/builder/3d/lib/draco/',
  slots: {
    plastics: [
      'plastics_fender_front',
      'plastics_fender_rear',
      'plastics_shroud_left',
      'plastics_shroud_right',
      'plastics_numberplate',
      'plastics_sidepanel_left',
      'plastics_sidepanel_right',
      'plastics_forkguard_left',
      'plastics_forkguard_right',
      'battery_lid'
    ],
    frame: [
      'frame_main_left',
      'frame_main_right',
      'frame_headtube',
      'frame_cradle_left',
      'frame_cradle_right',
      'frame_lower_left',
      'frame_lower_right',
      'frame_pivot_left',
      'frame_pivot_right',
      'frame_subframe_top_left',
      'frame_subframe_top_right',
      'frame_subframe_stay_left',
      'frame_subframe_stay_right'
    ],
    forkOuter: [
      'fork_outer_left',
      'fork_outer_right',
      'fork_triple_upper',
      'fork_triple_lower',
      'fork_lug_left',
      'fork_lug_right',
      'handlebar_riser'
    ],
    forkStanchion: [
      'fork_stanchion_left',
      'fork_stanchion_right'
    ],
    swingarm: [
      'swingarm_left',
      'swingarm_right',
      'swingarm_brace',
      'swingarm_linkage'
    ],
    rims: [
      'wheel_front_rim',
      'wheel_rear_rim'
    ],
    hubs: [
      'wheel_front_hub',
      'wheel_rear_hub',
      'wheel_rear_sprocket'
    ],
    shockSpring: [
      'shock_spring'
    ],
    wheelFrontGroup: 'wheel_front_group',
    wheelRearGroup: 'wheel_rear_group',
    wheelFrontDirt: 'wheel_front_tire_dirt',
    wheelRearDirt: 'wheel_rear_tire_dirt',
    wheelFrontSupermoto: 'wheel_front_tire_supermoto',
    wheelRearSupermoto: 'wheel_rear_tire_supermoto'
  }
};

// Categories that visibly update the 3D bike live
export const VISUAL_3D_CATS = new Set(['plastics', 'wheels', 'fork', 'swingarm', 'shock']);

// Swatches mapped to real Ultra Bee kits / anodized finishes (non-SKU variants labeled "Color preview")
export const COLOR_SWATCHES = {
  plastics: [
    { id: 'carbon-black', label: 'OEM Carbon Black', hex: '#1e2024', roughness: 0.34, metalness: 0.08, preview: false, linkedPid: null },
    { id: 'rtech-white', label: 'White', hex: '#eceef0', roughness: 0.28, metalness: 0.05, preview: true, linkedPid: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee' },
    { id: 'rtech-red', label: 'Race Red', hex: '#c82323', roughness: 0.30, metalness: 0.06, preview: true, linkedPid: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee' },
    { id: 'rtech-blue', label: 'Factory Blue', hex: '#1f56b8', roughness: 0.30, metalness: 0.06, preview: true, linkedPid: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee' },
    { id: 'rtech-green', label: 'Kawi Green', hex: '#2f9e3a', roughness: 0.30, metalness: 0.06, preview: true, linkedPid: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee' },
    { id: 'rtech-orange', label: 'KTM Orange', hex: '#e55b13', roughness: 0.30, metalness: 0.06, preview: true, linkedPid: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee' },
    { id: 'rtech-yellow', label: 'Hi-Vis Yellow', hex: '#d8b416', roughness: 0.30, metalness: 0.06, preview: true, linkedPid: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee' }
  ],
  frame: [
    { id: 'oem-graphite', label: 'OEM Graphite', hex: '#26292e', roughness: 0.42, metalness: 0.65, preview: false, linkedPid: null },
    { id: 'wrap-raw', label: 'Brushed Silver', hex: '#9aa1aa', roughness: 0.30, metalness: 0.85, preview: true, linkedPid: 'ecd-wrap-ultrabee-solid' },
    { id: 'wrap-white', label: 'Arctic White', hex: '#e4e7eb', roughness: 0.35, metalness: 0.15, preview: true, linkedPid: 'ecd-wrap-ultrabee-solid' },
    { id: 'wrap-red', label: 'Crimson Wrap', hex: '#b82020', roughness: 0.34, metalness: 0.25, preview: true, linkedPid: 'ecd-wrap-ultrabee-solid' },
    { id: 'wrap-blue', label: 'Cobalt Wrap', hex: '#1c4da6', roughness: 0.34, metalness: 0.25, preview: true, linkedPid: 'ecd-wrap-ultrabee-solid' },
    { id: 'wrap-olive', label: 'Tactical Olive', hex: '#4a553c', roughness: 0.48, metalness: 0.18, preview: true, linkedPid: 'ecd-wrap-ultrabee-solid' }
  ],
  rims: [
    { id: 'rim-black', label: 'Anodized Black', hex: '#1a1c20', hubHex: '#2c3038', preview: false },
    { id: 'rim-gold', label: 'Factory Gold', hex: '#c89b32', hubHex: '#b88a22', preview: true },
    { id: 'rim-red', label: 'Anodized Red', hex: '#bd2424', hubHex: '#9e1c1c', preview: true },
    { id: 'rim-blue', label: 'Anodized Blue', hex: '#1e57b8', hubHex: '#184696', preview: true },
    { id: 'rim-silver', label: 'Raw Silver', hex: '#b6bec8', hubHex: '#8d96a2', preview: true },
    { id: 'rim-green', label: 'Anodized Green', hex: '#288a38', hubHex: '#1f702c', preview: true }
  ],
  fork: [
    { id: 'fork-oem', label: 'OEM Black / Chrome', outerHex: '#1f2226', stanchionHex: '#d4d8de', preview: false },
    { id: 'fork-gold', label: 'Gold / Black', outerHex: '#c69930', stanchionHex: '#23262c', preview: true },
    { id: 'fork-kashima', label: 'Bronze / Gold', outerHex: '#1e2024', stanchionHex: '#c49342', preview: true },
    { id: 'fork-red', label: 'Anodized Red', outerHex: '#b32222', stanchionHex: '#d4d8de', preview: true },
    { id: 'fork-blue', label: 'Anodized Blue', outerHex: '#1e52ab', stanchionHex: '#d4d8de', preview: true },
    { id: 'fork-silver', label: 'Raw Billet', outerHex: '#a8b0ba', stanchionHex: '#22252b', preview: true }
  ],
  swingarm: [
    { id: 'sw-oem', label: 'OEM Carbon Black', hex: '#25282d', metalness: 0.72, roughness: 0.38, preview: false },
    { id: 'sw-billet', label: 'Raw CNC Billet', hex: '#b4bcc6', metalness: 0.90, roughness: 0.24, preview: true },
    { id: 'sw-gold', label: 'Anodized Gold', hex: '#c4962e', metalness: 0.86, roughness: 0.26, preview: true },
    { id: 'sw-red', label: 'Anodized Red', hex: '#b52222', metalness: 0.84, roughness: 0.28, preview: true },
    { id: 'sw-blue', label: 'Anodized Blue', hex: '#1d52ab', metalness: 0.84, roughness: 0.28, preview: true }
  ]
};

// Map specific data.js Ultra Bee part IDs to 3D visual effects
export function getWheelModeForPid(pid) {
  if (!pid) return 'stock19';
  const s = pid.toLowerCase();
  if (s.includes('17') || s.includes('supermoto')) return 'sm17';
  if (s.includes('21') || s.includes('18-21') || s.includes('18/21')) return 'dirt1821';
  if (s.includes('16-rear') || s.includes('16-19')) return 'dirt1619';
  return 'stock19';
}

export function getForkPresetForPid(pid) {
  if (!pid) return 'fork-oem';
  if (pid.includes('sirris')) return 'fork-kashima';
  if (pid.includes('rfloxa') || pid.includes('pure-traxion')) return 'fork-gold';
  if (pid.includes('ext-ferro')) return 'fork-oem';
  return 'fork-oem';
}

export function getShockColorForPid(pid) {
  if (!pid) return '#dd312e';
  if (pid.includes('sirris')) return '#d6a428';
  if (pid.includes('ext-rea')) return '#20242a';
  if (pid.includes('rfloxa')) return '#e05a16';
  if (pid.includes('traxion')) return '#1f56b8';
  if (pid.includes('500lbs') || pid.includes('550lbs')) return '#dd312e';
  return '#dd312e';
}

// Presets using ONLY verified, in-stock confirmed Ultra Bee parts from data.js
export const PRESETS = {
  stock: {
    id: 'stock',
    label: 'Stock',
    desc: 'Factory Sur-Ron Ultra Bee 24.5kW',
    parts: {},
    colors: {
      plastics: 'carbon-black',
      frame: 'oem-graphite',
      rims: 'rim-black',
      fork: 'fork-oem',
      swingarm: 'sw-oem'
    }
  },
  budget: {
    id: 'budget',
    label: 'Budget Trail',
    desc: '18/21 dirt wheels, plastics, spring, pads & seat cover',
    parts: {
      plastics: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee',
      wheels: 'ion-18-21-ultrabee',
      shock: 'chargedcycleworks-kke-500lbs-rear-absorber-suspension-shock-spring-for',
      brakes: 'charged-brake-pads-emoto',
      seats: 'chargedcycleworks-thrill-seekers-seat-cover-for-surron-ultra-bee'
    },
    colors: {
      plastics: 'rtech-white',
      frame: 'oem-graphite',
      rims: 'rim-gold',
      fork: 'fork-oem',
      swingarm: 'sw-oem'
    }
  },
  fullsend: {
    id: 'fullsend',
    label: 'Full Send',
    desc: 'Sirris F43/R46, KyVex billet swingarm, Excel 18/21, Torp TM50 + TC1000 V2, Ventus 96V',
    parts: {
      plastics: 'chargedcycleworks-colored-plastics-for-surron-ultra-bee',
      wheels: 'chargedcycleworks-kke-21-18-e-bike-wheels-takasago-excel-rims-fit-surron-ultra-bee-collective',
      fork: 'sirris-f43-ultra-bee',
      swingarm: 'chargedcycleworks-kyvex-billet-swingarm-compatible-w-surron-ultra-bee',
      shock: 'sirris-r46-ultrabee',
      motor: 'torp-tm50-pro-topspeed-ultrabee',
      controller: 'torp-tc1000-v2-ultrabee',
      batteries: 'ventus-ultrabee-96v-56ah'
    },
    colors: {
      plastics: 'rtech-red',
      frame: 'oem-graphite',
      rims: 'rim-gold',
      fork: 'fork-kashima',
      swingarm: 'sw-billet'
    }
  }
};
