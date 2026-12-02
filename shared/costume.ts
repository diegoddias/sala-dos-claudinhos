// Escolha automática de fantasia a partir do título e da pasta da sessão.

export const COSTUMES = [
  'maquininha',
  'headset',
  'antena',
  'capacete',
  'gravata',
  'gorro',
  'chapeu-festa',
  'cartola',
  'boina',
  'bone',
  'coroa',
  'nenhuma',
] as const;

export type Costume = (typeof COSTUMES)[number];

export const COSTUME_LABELS: Record<Costume, string> = {
  maquininha: 'Maquininha de cartão',
  headset: 'Headset de atendimento',
  antena: 'Antena de robô',
  capacete: 'Capacete de obra',
  gravata: 'Gravata',
  gorro: 'Gorro',
  'chapeu-festa': 'Chapéu de festa',
  cartola: 'Cartola',
  boina: 'Boina',
  bone: 'Boné',
  coroa: 'Coroa',
  nenhuma: 'Sem fantasia',
};

const RULES: Array<[RegExp, Costume]> = [
  [/pinpad|cielo|maquininha|pagamento|estorno/, 'maquininha'],
  [/atendimento|opatendimento|whatsapp|\bsac\b|chat/, 'headset'],
  [/rpa|rob[oô]|automa[cç]/, 'antena'],
  [/chamado/, 'capacete'],
  [/portal|agente/, 'gravata'],
];

const RANDOM_HATS: Costume[] = ['gorro', 'chapeu-festa', 'cartola', 'boina', 'bone', 'coroa'];

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Título pesa mais que a pasta: "Pinpad integração portal" vira maquininha, não gravata. */
export function autoCostume(id: string, title: string, cwd = ''): Costume {
  for (const text of [title, cwd]) {
    const t = text.toLowerCase();
    for (const [re, c] of RULES) if (re.test(t)) return c;
  }
  return RANDOM_HATS[hashString(id) % RANDOM_HATS.length];
}

export function isCostume(v: unknown): v is Costume {
  return typeof v === 'string' && (COSTUMES as readonly string[]).includes(v);
}
