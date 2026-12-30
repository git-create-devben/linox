/** The letters that pictures are drawn with, and what becomes of text that needs others. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { holdsHiddenCharacters } from '@/components/mcp/view-words';

const FOLDER = path.join(process.cwd(), 'src/lib/mcp/fonts');
/** Noto Sans has no arrows, so those four come from Geist. Both may be bundled (OFL 1.1). */
const FILES = [
  { file: 'NotoSans-Regular.ttf', name: 'Noto Sans', weight: 400 },
  { file: 'NotoSans-Bold.ttf', name: 'Noto Sans', weight: 700 },
  { file: 'Geist-Arrows.ttf', name: 'Geist Arrows', weight: 400 },
] as const;

export interface PictureFonts {
  /** As `ImageResponse` takes them. The same list every time, so that they are read only once. */
  fonts: { name: string; data: ArrayBuffer; weight: 400 | 700; style: 'normal' }[];
  canDraw: (codePoint: number) => boolean;
}

/** The characters a TrueType font has, from its `cmap` table in format 4. */
function readCharacters(data: ArrayBuffer): Set<number> {
  const view = new DataView(data);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(data, at, 4));
  const tables = Array.from({ length: view.getUint16(4) }, (_, i) => 12 + 16 * i);
  const entry = tables.find((at) => tag(at) === 'cmap');
  if (entry === undefined) throw new Error('The font has no list of characters.');
  const cmap = view.getUint32(entry + 8);
  const lists = Array.from(
    { length: view.getUint16(cmap + 2) },
    (_, i) => cmap + view.getUint32(cmap + 4 + 8 * i + 4)
  );
  const list = lists.find((at) => view.getUint16(at) === 4);
  if (list === undefined) throw new Error('The font lists its characters in an unknown form.');
  const segments = view.getUint16(list + 6) / 2;
  const characters = new Set<number>();
  for (let i = 0; i < segments; i += 1) {
    const last = view.getUint16(list + 14 + 2 * i);
    const first = view.getUint16(list + 16 + 2 * segments + 2 * i);
    // The final segment only marks the end.
    for (let char = first; char <= last && char !== 0xffff; char += 1) characters.add(char);
  }
  return characters;
}

async function load(): Promise<PictureFonts> {
  const files = await Promise.all(FILES.map(({ file }) => readFile(path.join(FOLDER, file))));
  const data = files.map((file) => new Uint8Array(file).buffer);
  const [regular, bold, arrows] = data.map(readCharacters);
  return {
    fonts: FILES.map(({ name, weight }, i) => ({ name, weight, data: data[i], style: 'normal' })),
    canDraw: (char) => (regular.has(char) && bold.has(char)) || arrows.has(char),
  };
}

let loading: Promise<PictureFonts> | undefined;

export function loadFonts(): Promise<PictureFonts> {
  loading ??= load().catch((err: unknown) => {
    loading = undefined;
    throw err;
  });
  return loading;
}

/** Stands for a character that the font lacks. */
const MISSING = '\ufffd';

/** Of one text. Empty lines are short, so the length alone does not keep a picture low. */
const MAX_LINES = 30;

/**
 * The drawing library puts loose marks in one fixed place, which is wrong for a mark above a tall
 * letter. In Ẹ̀, the letter with its accent is one character of the font, and only the dot is loose.
 */
function placeMarks(grapheme: string): string {
  const parts = grapheme.normalize('NFD');
  return parts.length > 2 && parts.includes('\u0323')
    ? `${parts.replace('\u0323', '').normalize('NFC')}\u0323`
    : grapheme;
}

export interface Pen {
  /** The text as it can be drawn. Everything in a picture must pass through here. */
  write: (text: string) => string;
  /** What the drawn text does not show, in words. */
  notes: () => string[];
}

/**
 * `next/og` downloads any letter or emoji that the font lacks, and so would tell others what the
 * picture says. That never happens to text from this pen, since every character is in the font.
 * Characters that cannot be seen or that turn the direction of text are dropped.
 */
export function createPen(canDraw: PictureFonts['canDraw'], maxLength: number): Pen {
  const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
  let [lacks, hides, cuts] = [false, false, false];
  const drawable = (part: string) =>
    [...part].every((char) => char === '\n' || canDraw(char.codePointAt(0) ?? 0));

  return {
    write: (text) => {
      if (holdsHiddenCharacters(text)) hides = true;
      const seen = text
        .normalize('NFC')
        .replace(/\r\n?|[\p{Zl}\p{Zp}]/gu, '\n')
        .replace(/\p{Default_Ignorable_Code_Point}|\p{Cf}|(?!\n)\p{Cc}/gu, (char) =>
          char === '\t' ? ' ' : ''
        )
        .replace(/\p{Zs}/gu, ' ');
      const parts = Array.from(graphemes.segment(seen), ({ segment }) => {
        if (drawable(segment)) return placeMarks(segment);
        lacks = true;
        return MISSING;
      });
      const lineEnds = parts.flatMap((part, i) => (part === '\n' ? [i] : []));
      const end = Math.min(maxLength, lineEnds[MAX_LINES - 1] ?? maxLength);
      if (parts.length <= end) return parts.join('');
      cuts = true;
      return `${parts.slice(0, end).join('').trimEnd()}…`;
    },
    notes: () => [
      ...(cuts ? ['Long text is cut short here (…). The LINØX page has all of it.'] : []),
      ...(lacks ? [`${MISSING} stands for a character that this picture cannot show.`] : []),
      ...(hides ? ['Some text holds invisible characters.'] : []),
    ],
  };
}
