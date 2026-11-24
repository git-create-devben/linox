import type { HomeAnnouncementConfig } from '@/types/homepage';

/**
 * Identifies one announcement's content. A visitor who closes the tag stores this key,
 * so the tag stays closed until the admin changes the wording or link.
 */
export function announcementKey(a: HomeAnnouncementConfig): string {
  const text = [a.eyebrow, a.message, a.linkLabel, a.linkUrl].join('\u0000');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `a${(h >>> 0).toString(36)}`;
}
