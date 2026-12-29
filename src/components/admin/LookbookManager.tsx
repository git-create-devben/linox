'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import {
  deriveLookTitleFromFilename,
  getDefaultLookbookConfig,
  listLookbookCollections,
} from '@/lib/lookbook-normalize';
import { LOOKBOOK_PHOTO_ACCEPT, prepareLookbookPhoto } from '@/lib/lookbook-photo';
import { filterPublicHomePageConfig } from '@/lib/product-availability';
import { listStoreProductOptions } from '@/lib/store-products';
import type { HomePageConfig } from '@/types/homepage';
import type { LookbookConfig, LookbookEntry, LookbookImageFit } from '@/types/lookbook';
import { LookbookEntryEditor } from './LookbookEntryEditor';

interface LookbookManagerProps {
  active: boolean;
  /** Published store content, so looks can only link to products shoppers can open. */
  homepage: HomePageConfig;
  onDirtyChange: (dirty: boolean) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export interface UploadedLookPhoto {
  url: string;
  width: number;
  height: number;
  suggestedFit: LookbookImageFit;
}

/** The server refused a save because someone else saved first. */
class SaveConflict extends Error {}

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

/** Upload, arrange and publish the photos on the public /lookbook page. */
export function LookbookManager({ active, homepage, onDirtyChange, onNotify }: LookbookManagerProps) {
  const { getIdToken } = useAuth();
  const [published, setPublished] = useState<LookbookConfig | null>(null);
  const [draft, setDraft] = useState<LookbookConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [loadingLatest, setLoadingLatest] = useState(false);
  const [uploadsLeft, setUploadsLeft] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const store = useMemo(() => filterPublicHomePageConfig(homepage), [homepage]);
  const productOptions = useMemo(() => listStoreProductOptions(store), [store]);

  const dirty = draft !== published;
  const uploading = uploadsLeft > 0;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty && !uploading) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, uploading]);

  const requestConfig = useCallback(
    async (init?: RequestInit): Promise<LookbookConfig> => {
      const res = await adminFetch(getIdToken, '/api/admin/lookbook', init);
      const data = (await res.json()) as { config?: LookbookConfig; message?: string };
      if (res.status === 409) {
        throw new SaveConflict(data.message ?? 'Someone else changed the Lookbook.');
      }
      if (!res.ok || !data.config) throw new Error(data.message ?? 'The request failed.');
      return data.config;
    },
    [getIdToken]
  );

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const config = await requestConfig({ cache: 'no-store' });
      setPublished(config);
      setDraft(config);
    } catch (err) {
      setLoadError(errorText(err, 'The request failed.'));
    }
  }, [requestConfig]);

  const needsLoad = active && !published && !loadError;
  useEffect(() => {
    if (needsLoad) void load();
  }, [needsLoad, load]);

  const patchDraft = (patch: Partial<LookbookConfig>) =>
    setDraft((prev) => prev && { ...prev, ...patch });

  const updateEntries = (updater: (entries: LookbookEntry[]) => LookbookEntry[]) =>
    setDraft((prev) => prev && { ...prev, entries: updater(prev.entries) });

  const patchEntry = (id: string, patch: Partial<LookbookEntry>) =>
    updateEntries((entries) => entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const moveEntry = (index: number, delta: 1 | -1) =>
    updateEntries((entries) => {
      const next = [...entries];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });

  /** Upload one photo. Reports its own failure and returns null so a batch can carry on. */
  const uploadPhoto = async (file: File): Promise<UploadedLookPhoto | null> => {
    setUploadsLeft((n) => n + 1);
    try {
      const body = new FormData();
      body.append('file', await prepareLookbookPhoto(file));
      const res = await adminFetch(getIdToken, '/api/admin/lookbook/upload', {
        method: 'POST',
        body,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<UploadedLookPhoto> & {
        message?: string;
      };
      if (!res.ok || !data.url) {
        throw new Error(data.message ?? `${file.name} failed to upload. Try it again.`);
      }
      return data as UploadedLookPhoto;
    } catch (err) {
      onNotify(errorText(err, `${file.name} failed to upload. Try it again.`), 'error');
      return null;
    } finally {
      setUploadsLeft((n) => n - 1);
    }
  };

  const addPhotos = async (files: File[]) => {
    if (!draft || files.length === 0) return;
    const firstNumber = draft.entries.filter((e) => !e.isPlaceholder).length + 1;
    let added = 0;
    for (const [i, file] of files.entries()) {
      const photo = await uploadPhoto(file);
      if (!photo) continue;
      const entry: LookbookEntry = {
        id: `look-${crypto.randomUUID().slice(0, 8)}`,
        title: deriveLookTitleFromFilename(file.name, firstNumber + i),
        caption: '',
        collection: 'New Drop',
        imageUrl: photo.url,
        width: photo.width,
        height: photo.height,
        fit: photo.suggestedFit,
        pieces: [],
        published: true,
        createdAt: new Date().toISOString(),
      };
      // New photos go first, in the order they were picked.
      const at = added++;
      updateEntries((entries) => [...entries.slice(0, at), entry, ...entries.slice(at)]);
    }
    if (added > 0) {
      onNotify(`${added} ${added === 1 ? 'photo' : 'photos'} added. Publish to show them live.`);
    }
  };

  const publish = async () => {
    setSaving(true);
    try {
      const config = await requestConfig({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, baseUpdatedAt: published?.updatedAt }),
      });
      setPublished(config);
      setDraft(config);
      setConflict(null);
      onNotify('Lookbook published.');
    } catch (err) {
      if (err instanceof SaveConflict) setConflict(err.message);
      else onNotify(errorText(err, 'Lookbook failed to publish. Try again.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDraft(published);
    setConflict(null);
  };

  const loadLatest = async () => {
    if (!window.confirm('Load the latest version? Your unpublished changes will be lost.')) return;
    setLoadingLatest(true);
    try {
      const config = await requestConfig({ cache: 'no-store' });
      setPublished(config);
      setDraft(config);
      setConflict(null);
    } catch (err) {
      onNotify(
        `The latest version couldn't be loaded. ${errorText(err, '')} Your changes are still here.`,
        'error'
      );
    } finally {
      setLoadingLatest(false);
    }
  };

  if (!active) return null;

  if (loadError) {
    return (
      <div className="adm-empty-state" role="alert">
        <p>The Lookbook couldn&apos;t be loaded. {loadError}</p>
        <button type="button" className="adm-btn" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }
  if (!draft) {
    return (
      <div className="adm-empty-state" role="status">
        <span className="adm-upload-spinner" aria-hidden="true" />
        <p>Loading Lookbook…</p>
      </div>
    );
  }

  const { entries } = draft;
  const sampleCount = entries.filter((e) => e.isPlaceholder).length;
  const collections = listLookbookCollections(entries);

  return (
    <fieldset className="adm-lb" disabled={saving || loadingLatest} aria-label="Lookbook">
      <section className="adm-panel">
        <div
          className={`adm-multi-dropzone${dragging ? ' is-drag' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            fileInputRef.current?.click();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!saving && !loadingLatest) void addPhotos([...e.dataTransfer.files]);
          }}
        >
          <span className="adm-dropzone-icon" aria-hidden="true">
            {uploading ? <span className="adm-upload-spinner" /> : '+'}
          </span>
          <span className="adm-dropzone-copy" aria-live="polite">
            <strong>{uploading ? 'Uploading photos…' : 'Add model photos'}</strong>
            <span>Pick several at once or drop them here. JPG, PNG or WebP.</span>
          </span>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept={LOOKBOOK_PHOTO_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void addPhotos(files);
          }}
        />
        {sampleCount > 0 && (
          <div className="adm-lb-samples">
            <p>
              {sampleCount} sample {sampleCount === 1 ? 'look is' : 'looks are'} filling the page
              until your own photos are ready.
            </p>
            <button
              type="button"
              className="adm-btn adm-btn--sm"
              onClick={() => updateEntries((list) => list.filter((e) => !e.isPlaceholder))}
            >
              Remove samples
            </button>
          </div>
        )}
      </section>

      <section className="adm-panel">
        <div className="adm-panel-head">
          <h2>Looks</h2>
          <a href="/lookbook" target="_blank" rel="noreferrer" className="adm-btn adm-btn--sm">
            View page
          </a>
        </div>
        {entries.length > 0 ? (
          <ul className="adm-lb-list">
            {entries.map((entry, index) => (
              <LookbookEntryEditor
                key={entry.id}
                entry={entry}
                store={store}
                productOptions={productOptions}
                isFirst={index === 0}
                isLast={index === entries.length - 1}
                isOpen={openId === entry.id}
                onToggle={() => setOpenId(openId === entry.id ? null : entry.id)}
                onChange={(patch) => patchEntry(entry.id, patch)}
                onMove={(delta) => moveEntry(index, delta)}
                onRemove={() => updateEntries((list) => list.filter((e) => e.id !== entry.id))}
                onUpload={uploadPhoto}
              />
            ))}
          </ul>
        ) : (
          <div className="adm-empty-state">
            <p>No looks yet. Add model photos above, or use the samples while you wait.</p>
            <button
              type="button"
              className="adm-btn"
              onClick={() => patchDraft({ entries: getDefaultLookbookConfig().entries })}
            >
              Use sample looks
            </button>
          </div>
        )}
        <datalist id="adm-lb-collections">
          {collections.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </section>

      <section className="adm-panel adm-form">
        <div className="adm-panel-head">
          <h2>Page heading</h2>
        </div>
        <label className="adm-field">
          <span className="adm-field-label">Title</span>
          <input
            className="adm-input"
            maxLength={90}
            value={draft.title}
            onChange={(e) => patchDraft({ title: e.target.value })}
          />
        </label>
        <label className="adm-field">
          <span className="adm-field-label">Intro</span>
          <textarea
            className="adm-textarea"
            rows={2}
            maxLength={280}
            value={draft.subtitle}
            onChange={(e) => patchDraft({ subtitle: e.target.value })}
          />
        </label>
      </section>

      {dirty && (
        <div className="adm-save-dock" role="region" aria-label="Unsaved Lookbook changes">
          <div className={`adm-save-dock-inner${conflict ? ' has-alert' : ''}`}>
            {conflict && (
              <p className="adm-save-dock-alert" role="alert">
                {conflict}
              </p>
            )}
            <div className="adm-save-dock-copy">
              <span className="adm-save-dot" aria-hidden="true" />
              <strong>Unsaved Lookbook changes</strong>
            </div>
            <div className="adm-save-dock-actions">
              {conflict && (
                <button
                  type="button"
                  className="adm-btn adm-btn--sm"
                  disabled={uploading}
                  onClick={() => void loadLatest()}
                >
                  {loadingLatest ? 'Loading…' : 'Load latest version'}
                </button>
              )}
              <button
                type="button"
                className="adm-btn adm-btn--sm"
                disabled={uploading}
                onClick={discard}
              >
                Discard
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--primary"
                disabled={uploading}
                onClick={() => void publish()}
              >
                {saving ? 'Publishing…' : 'Publish Lookbook'}
              </button>
            </div>
          </div>
        </div>
      )}
    </fieldset>
  );
}
