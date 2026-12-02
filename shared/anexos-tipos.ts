// Tipos de anexo aceitos pela sala: extensão → tipo MIME, família, teto de tamanho e a dica do que o
// Claude consegue fazer com ele. Usado pelo servidor (conferir e servir) e pela sala (aceitar e
// explicar). Nada aqui é executado: os anexos só são guardados e lidos.

export type FamiliaAnexo = 'imagem' | 'svg' | 'imagem-convertida' | 'pdf' | 'office' | 'texto' | 'codigo' | 'zip' | 'audio' | 'video';

export interface TipoAnexo {
  mime: string;
  familia: FamiliaAnexo;
}

export const MB = 1024 * 1024;
export const MAX_FILE_BYTES = 10 * MB;
/** áudio e vídeo ganham mais espaço: 10 MB é pouco para um vídeo curto de tela */
export const MAX_MEDIA_BYTES = 25 * MB;

export const TIPOS_ANEXO: Record<string, TipoAnexo> = {
  png: { mime: 'image/png', familia: 'imagem' },
  jpg: { mime: 'image/jpeg', familia: 'imagem' },
  jpeg: { mime: 'image/jpeg', familia: 'imagem' },
  webp: { mime: 'image/webp', familia: 'imagem' },
  gif: { mime: 'image/gif', familia: 'imagem' },
  bmp: { mime: 'image/bmp', familia: 'imagem-convertida' },
  heic: { mime: 'image/heic', familia: 'imagem-convertida' },
  svg: { mime: 'image/svg+xml', familia: 'svg' },
  pdf: { mime: 'application/pdf', familia: 'pdf' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', familia: 'office' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', familia: 'office' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', familia: 'office' },
  txt: { mime: 'text/plain', familia: 'texto' },
  md: { mime: 'text/markdown', familia: 'texto' },
  csv: { mime: 'text/csv', familia: 'texto' },
  json: { mime: 'application/json', familia: 'texto' },
  log: { mime: 'text/plain', familia: 'texto' },
  ts: { mime: 'text/plain', familia: 'codigo' },
  tsx: { mime: 'text/plain', familia: 'codigo' },
  js: { mime: 'text/javascript', familia: 'codigo' },
  mjs: { mime: 'text/javascript', familia: 'codigo' },
  py: { mime: 'text/x-python', familia: 'codigo' },
  sql: { mime: 'application/sql', familia: 'codigo' },
  xml: { mime: 'application/xml', familia: 'codigo' },
  yaml: { mime: 'application/yaml', familia: 'codigo' },
  yml: { mime: 'application/yaml', familia: 'codigo' },
  html: { mime: 'text/html', familia: 'codigo' },
  css: { mime: 'text/css', familia: 'codigo' },
  zip: { mime: 'application/zip', familia: 'zip' },
  mp3: { mime: 'audio/mpeg', familia: 'audio' },
  m4a: { mime: 'audio/mp4', familia: 'audio' },
  wav: { mime: 'audio/wav', familia: 'audio' },
  mp4: { mime: 'video/mp4', familia: 'video' },
  webm: { mime: 'video/webm', familia: 'video' },
};

export const EXTENSOES = Object.keys(TIPOS_ANEXO);

/** O que o Claude faz com cada família (aparece na sala e, para as menos óbvias, no texto entregue). */
export const DICA_FAMILIA: Record<FamiliaAnexo, string> = {
  imagem: 'imagem: o Claude vê com Read',
  'imagem-convertida': 'bmp/heic: o Read pode não abrir; o Claude converte para png antes (ex.: Python)',
  svg: 'svg: o Claude lê como texto (código), não vê o desenho',
  pdf: 'pdf: o Claude lê com Read (por páginas) ou com a skill de pdf',
  office: 'docx/xlsx/pptx: o Claude lê com as skills de documento',
  texto: 'texto: o Claude lê com Read',
  codigo: 'código: o Claude lê com Read; nada é executado',
  zip: 'zip: o Claude lista e extrai com Bash; nada de dentro é executado',
  audio: 'áudio: o Claude não ouve; só vê o arquivo (metadados, ou transcreve se houver ferramenta)',
  video: 'vídeo: o Claude não assiste; pode tirar quadros com ffmpeg, se houver',
};

export function extensaoDe(nome: string): string {
  const i = nome.lastIndexOf('.');
  return i > 0 ? nome.slice(i + 1).toLowerCase() : '';
}

export function tipoDe(nome: string): TipoAnexo | undefined {
  return TIPOS_ANEXO[extensaoDe(nome)];
}

export function tetoDe(familia: FamiliaAnexo): number {
  return familia === 'audio' || familia === 'video' ? MAX_MEDIA_BYTES : MAX_FILE_BYTES;
}

export function dicaDe(nome: string): string | undefined {
  const t = tipoDe(nome);
  return t ? DICA_FAMILIA[t.familia] : undefined;
}

/** Imagens que o navegador mostra sem risco (nunca svg: pode ter script). */
export const IMAGEM_SEGURA = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']);

/** Por quanto tempo um anexo fica guardado. */
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
