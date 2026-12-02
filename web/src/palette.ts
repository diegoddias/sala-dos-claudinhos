// Paleta da sala. Parede verde-garrafa, assoalho de nogueira escura (para o laranja saltar), claudinhos laranja.
// Mostarda é reservada para quem tem dúvida; menta para quem está trabalhando.

export const P = {
  ink: '#1d1521',
  inkSoft: '#3a2d3f',

  wallHi: '#33544d',
  wall: '#284640',
  wallStripe: '#2d4c45',
  wallDark: '#1b302c',
  wainscot: '#5a3b2a',
  wainscotHi: '#6e4a35',
  baseboard: '#3a2519',

  floorA: '#654736',
  floorB: '#614435',
  floorSeam: '#46301f',
  floorShine: '#6e4e3c',

  rug: '#2f6c70',
  rugEdge: '#3f8a8c',
  rugDot: '#265a5e',

  deskTop: '#ddb985',
  deskTopHi: '#ead0a6',
  deskFront: '#a57b4a',
  deskEdge: '#6b4a2a',
  deskLeg: '#4a3220',

  laptop: '#363b47',
  laptopHi: '#4b5262',
  screenGlow: '#8fe6c7',

  chair: '#6d3f5e',
  chairDark: '#3f2236',
  chairHi: '#8a5578',
  lampShade: '#2f7d6b',
  lampShadeHi: '#43a08a',
  lampLight: '#ffe7a8',

  sofa: '#7b4769',
  sofaDark: '#5a3250',
  sofaHi: '#955a81',

  leaf: '#55a35a',
  leafDark: '#2f6b3a',
  leafHi: '#7cc472',
  pot: '#c4673a',
  potDark: '#8e4426',

  metal: '#a7b0ba',
  metalDark: '#626b76',
  black: '#17131a',

  // o mascote: laranja de feltro, entre #E8792B e #F08A2C
  claude: '#ec812c',
  claudeLight: '#f8a057',
  claudeShade: '#c9621c',
  claudeFelt: '#e17426',
  claudeOutline: '#3a1a0c',
  /** bravo: o feltro fica vermelho de verdade (o contorno e a cara continuam os mesmos) */
  angry: '#d63a2c',
  angryLight: '#ee6450',
  angryShade: '#a8261e',
  angryFelt: '#c93226',
  /** a veia de raiva do mini agente */
  vein: '#ff4a3d',
  eye: '#120c0a',
  cheek: '#f78f88',
  suit: '#15131a',
  suitHi: '#34303d',
  lens: '#5f7184',
  /** gota de suor do agente aflito */
  sweat: '#7cc4ea',
  sweatHi: '#d6f0fb',

  mustard: '#f2c14e',
  mustardDark: '#c48f1f',
  mint: '#6fd9ae',
  mintDark: '#2e9c72',
  paper: '#f3ecdd',
  gray: '#9a97a3',
  grayDark: '#5d5966',
  white: '#ffffff',
  red: '#e0473f',
  navy: '#2d3a66',
} as const;

export const STATE_COLOR = {
  TRABALHANDO: P.mint,
  DUVIDA: P.mustard,
  PARADO: P.gray,
} as const;
