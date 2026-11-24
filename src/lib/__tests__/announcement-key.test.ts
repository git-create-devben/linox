import { describe, expect, it } from 'vitest';
import { announcementKey } from '@/lib/announcement-key';

const base = { enabled: true, eyebrow: 'New', message: 'Drop 02 lands Friday', linkLabel: '', linkUrl: '' };

describe('announcementKey', () => {
  it('is stable for the same announcement', () => {
    expect(announcementKey(base)).toBe(announcementKey({ ...base }));
  });

  it('changes when the wording or link changes, so a closed banner comes back for new news', () => {
    const k = announcementKey(base);
    expect(announcementKey({ ...base, message: 'Drop 02 lands Saturday' })).not.toBe(k);
    expect(announcementKey({ ...base, eyebrow: 'Restock' })).not.toBe(k);
    expect(announcementKey({ ...base, linkUrl: '/builder' })).not.toBe(k);
  });

  it('ignores the on/off switch', () => {
    expect(announcementKey({ ...base, enabled: false })).toBe(announcementKey(base));
  });
});

describe('safeHref', () => {
  it('keeps site paths, anchors and http(s) links', async () => {
    const { safeHref } = await import('@/components/announcement/AnnouncementTag');
    expect(safeHref('/builder')).toBe('/builder');
    expect(safeHref('#rail-shirts')).toBe('#rail-shirts');
    expect(safeHref('https://linox.ng/drop')).toBe('https://linox.ng/drop');
  });

  it('drops script, data and protocol-relative links', async () => {
    const { safeHref } = await import('@/components/announcement/AnnouncementTag');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref(' JavaScript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,<b>x</b>')).toBeNull();
    expect(safeHref('//evil.test')).toBeNull();
    expect(safeHref('')).toBeNull();
  });
});
