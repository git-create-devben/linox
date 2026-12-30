/** Draws a view as a PNG, for apps that cannot show cards. */
import { ImageResponse } from 'next/og';
import React from 'react';
import sharp from 'sharp';
import type { Tone } from '@/components/mcp/view-words';
import { logFailure } from '@/lib/mcp/http';
import { pictureContent } from '@/lib/mcp/picture-content';
import type { Block, PictureContent } from '@/lib/mcp/picture-content';
import { createPen, loadFonts } from '@/lib/mcp/picture-font';
import type { Pen, PictureFonts } from '@/lib/mcp/picture-font';
import { loadPhotos, photoKey, TILE } from '@/lib/mcp/picture-photos';
import type { McpView } from '@/lib/mcp/view-data';

const WIDTH = 1200;
const MAX_HEIGHT = 6000;
const MAX_BYTES = 1_000_000;
const LIMIT_MS = 5000;

/** More does not fit in the height: a line is 57 pixels high and holds about 40 letters. */
const MAX_TEXT = 4200;

/** Tried in turn, until the picture is small enough. */
const SIZES = [
  { entries: 6, textLength: 1100 },
  { entries: 6, textLength: 240 },
  { entries: 3, textLength: 160 },
  { entries: 1, textLength: 100 },
];

const PAGE_PADDING = 48;
const ENTRY_PADDING = 32;
const GAP = 32;
const INNER = WIDTH - 2 * PAGE_PADDING;
/** Shown about 350 pixels wide on a phone, this is 12 pixels. */
const BODY = 42;

const INK = '#161a1c';
const MUTE = '#596368';
const LINE = '#c4d6db';
const CARD = '#ffffff';
const TONES: Record<Tone, { color: string; background: string }> = {
  ok: { color: '#1b6b45', background: '#e3f4ea' },
  warn: { color: '#7d4b00', background: '#fdf1da' },
  bad: { color: '#9e2a2b', background: '#fbe9e9' },
  plain: { color: INK, background: TILE.color },
};

const COLUMN = { display: 'flex', flexDirection: 'column' } as const;
const ROW = { display: 'flex', flexWrap: 'wrap', alignItems: 'center' } as const;

/** All text goes through here. `text` must come from a pen. */
const Text = ({ style, children }: { style?: React.CSSProperties; children: string }) => (
  <div
    style={{
      display: 'block',
      maxWidth: '100%',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      ...style,
    }}
  >
    {children}
  </div>
);

const Tile = ({ photo }: { photo: string | undefined }) => (
  <div
    style={{
      display: 'flex',
      flexShrink: 0,
      width: TILE.width,
      height: TILE.height,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 16,
      backgroundColor: TILE.color,
      color: MUTE,
      fontSize: 34,
    }}
  >
    {photo ? <img src={photo} width={TILE.width} height={TILE.height} alt="" /> : 'No photo'}
  </div>
);

function drawBlock(block: Block, key: number, photos: (string | undefined)[]): React.ReactElement {
  switch (block.type) {
    case 'heading':
      return <Text key={key} style={{ fontSize: 48, fontWeight: 700, marginTop: 20 }}>{block.text}</Text>;
    case 'strong':
      return <Text key={key} style={{ fontWeight: 700 }}>{block.text}</Text>;
    case 'text':
      return <Text key={key}>{block.text}</Text>;
    case 'mute':
      return <Text key={key} style={{ fontSize: 38, color: MUTE }}>{block.text}</Text>;
    case 'fact':
      return (
        <div key={key} style={{ ...ROW, columnGap: 14 }}>
          <Text style={{ color: MUTE }}>{`${block.label}:`}</Text>
          <Text>{block.text}</Text>
        </div>
      );
    case 'change':
      return (
        <div key={key} style={COLUMN}>
          <Text style={{ fontSize: 38, color: MUTE }}>{block.label}</Text>
          <div style={{ ...ROW, columnGap: 18 }}>
            <Text style={{ color: MUTE }}>{block.before}</Text>
            <Text>→</Text>
            <Text style={{ fontWeight: 700 }}>{block.after}</Text>
          </div>
        </div>
      );
    case 'tag':
      return (
        <div key={key} style={{ display: 'flex' }}>
          <Text
            style={{ ...TONES[block.tone], fontSize: 38, fontWeight: 700, padding: '6px 22px', borderRadius: 14 }}
          >
            {block.text}
          </Text>
        </div>
      );
    case 'banner':
      return (
        <div
          key={key}
          style={{ ...COLUMN, ...TONES[block.tone], gap: 10, padding: 28, borderRadius: 20 }}
        >
          <Text style={{ fontSize: 48, fontWeight: 700 }}>{block.title}</Text>
          {block.lines.map((text, i) => (
            <Text key={i}>{text}</Text>
          ))}
        </div>
      );
    case 'tiles':
      return (
        <div key={key} style={{ ...ROW, alignItems: 'stretch', gap: 24 }}>
          {block.tiles.map(({ label, value, tone }, i) => (
            <div
              key={i}
              style={{ ...COLUMN, ...TONES[tone], width: (INNER - 24) / 2, padding: 28, borderRadius: 20 }}
            >
              <Text style={{ fontSize: 38 }}>{label}</Text>
              <Text style={{ fontSize: 56, fontWeight: 700 }}>{value}</Text>
            </div>
          ))}
        </div>
      );
    case 'bars':
      return (
        <div key={key} style={{ ...COLUMN, gap: 16 }}>
          {block.bars.map(({ label, value, share }, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center' }}>
              <Text style={{ width: 400 }}>{label}</Text>
              <div style={{ display: 'flex', width: 540, height: 28, borderRadius: 14, backgroundColor: TILE.color }}>
                <div style={{ width: Math.round(540 * share), height: 28, borderRadius: 14, backgroundColor: INK }} />
              </div>
              <Text style={{ marginLeft: 28, fontWeight: 700 }}>{String(value)}</Text>
            </div>
          ))}
        </div>
      );
    case 'entry': {
      const inner = INNER - 2 * ENTRY_PADDING - 4;
      return (
        <div
          key={key}
          style={{ display: 'flex', gap: GAP, padding: ENTRY_PADDING, border: `2px solid ${LINE}`, borderRadius: 20 }}
        >
          {block.photo !== undefined && <Tile photo={photos[block.photo]} />}
          <div
            style={{ ...COLUMN, gap: 8, width: block.photo === undefined ? inner : inner - TILE.width - GAP }}
          >
            {block.blocks.map((part, i) => drawBlock(part, i, photos))}
          </div>
        </div>
      );
    }
  }
}

/**
 * Every string in the content, through the pen. Doing it here means that none can be missed.
 * `length` counts what was written.
 */
function writeAll(blocks: Block[], pen: Pen): { blocks: Block[]; length: number } {
  let length = 0;
  const words = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const written = pen.write(value);
      length += written.length;
      return written;
    }
    if (Array.isArray(value)) return value.map(words);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, words(part)]));
  };
  return { blocks: words(blocks) as Block[], length };
}

/** Null when the text alone would make it too tall, since drawing that takes seconds. */
async function draw(
  content: PictureContent,
  photos: Map<string, string>,
  { fonts, canDraw }: PictureFonts,
  textLength: number
): Promise<Buffer | null> {
  const pen = createPen(canDraw, textLength);
  const title = pen.write(content.title);
  const { blocks, length } = writeAll(content.blocks, pen);
  if (length > MAX_TEXT) return null;
  const tiles = content.photos.map((ref) => photos.get(photoKey(ref)));
  const notes = [...pen.notes(), 'The link to the LINØX page is in the chat.'];
  const picture = new ImageResponse(
    (
      <div
        style={{
          ...COLUMN,
          gap: 24,
          width: WIDTH,
          padding: PAGE_PADDING,
          backgroundColor: CARD,
          color: INK,
          fontFamily: 'Noto Sans, Geist Arrows',
          fontSize: BODY,
          lineHeight: 1.35,
        }}
      >
        <Text style={{ fontSize: 60, fontWeight: 700, lineHeight: 1.2 }}>{title}</Text>
        {blocks.map((block, i) => drawBlock(block, i, tiles))}
        {notes.map((note, i) => (
          <Text key={`note ${i}`} style={{ fontSize: 38, color: MUTE }}>
            {note}
          </Text>
        ))}
      </div>
    ),
    // Without a height, the picture is as tall as what it holds. Leaving it out would mean 630.
    { width: WIDTH, height: undefined, fonts }
  );
  return Buffer.from(await picture.arrayBuffer());
}

async function shrink(png: Buffer): Promise<Buffer> {
  return png.byteLength <= MAX_BYTES
    ? png
    : sharp(png).png({ palette: true, quality: 80, compressionLevel: 9 }).toBuffer();
}

async function drawToFit(
  view: McpView,
  site: string | undefined,
  isTimeUp: () => boolean
): Promise<Buffer | null> {
  const fonts = await loadFonts();
  const photos = await loadPhotos(pictureContent(view, SIZES[0].entries).photos, site);
  for (const { entries, textLength } of SIZES) {
    if (isTimeUp()) return null;
    const png = await draw(pictureContent(view, entries), photos, fonts, textLength);
    if (!png) continue;
    // Its height stands at a fixed place at the start of the file.
    if (png.readUInt32BE(20) > MAX_HEIGHT) continue;
    const small = await shrink(png);
    if (small.byteLength <= MAX_BYTES) return small;
  }
  return null;
}

interface Options {
  /** The LINØX site, which photos may come from. Without it there are none. */
  site?: string;
  limitMs?: number;
}

/**
 * The view as a PNG, or null if it cannot be drawn well and in time. Never throws: the text of the
 * answer says the same. A proposal must come in its kept form, without contact details.
 */
export async function renderPicture(
  view: McpView,
  { site, limitMs = LIMIT_MS }: Options = {}
): Promise<Buffer | null> {
  let isUp = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeIsUp = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      isUp = true;
      resolve(null);
    }, limitMs);
  });
  const drawing = drawToFit(view, site, () => isUp).catch((err: unknown) => {
    logFailure('Picture', err);
    return null;
  });
  try {
    return await Promise.race([drawing, timeIsUp]);
  } finally {
    clearTimeout(timer);
  }
}
