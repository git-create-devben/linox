'use client';

import React, { type MutableRefObject } from 'react';
import {
  getProductThumbStyle,
  MAISON_AR_ROOM_URL,
  MAISON_CAT_NAMES,
  MAISON_CAT_ORDER,
  MAISON_PRODUCT_MAP,
  type MaisonCategoryKey,
  type MaisonLookState,
  type MaisonProduct,
  type MaisonTabFilter,
  type StudioGender,
} from '@/lib/maison-data';
import type { StudioProduct, StudioSpinFrame } from '@/lib/studio-types';
import { BuilderModelPicker } from './BuilderModelPicker';
import {
  BuilderPhotoStage,
  type BuilderPhotoStageHandle,
  type InstantSlotOverlay,
} from './BuilderPhotoStage';
import { GlbSpinViewer } from './three/GlbSpinViewer';
import type {
  CameraPresetKey,
  StageViewMode,
  TryOnQualityMode,
} from './three/studio-3d-types';

interface BuilderStageProps {
  photoStageRef: React.Ref<BuilderPhotoStageHandle>;
  gender: StudioGender;
  influencerId: string;
  influencerName: string;
  customModelDataUrl: string | null;
  useInstantFemaleMasks: boolean;
  photoSrc: string;
  isLiveOutput: boolean;
  spinFrames?: StudioSpinFrame[];
  instantOverlays?: InstantSlotOverlay[];
  renderBadge?: string;
  look: MaisonLookState;
  productMap?: Record<string, StudioProduct | MaisonProduct>;
  activeGlbUrl: string | null;
  viewMode: StageViewMode;
  photoZoomed: boolean;
  cameraPreset: CameraPresetKey;
  cameraPresetTick: number;
  autoSpin3d: boolean;
  qualityMode: TryOnQualityMode;
  autoTryOn: boolean;
  studioReady: boolean;
  studioProvider: 'hf-free' | 'fal';
  providerLabel: string;
  hasHfToken: boolean;
  falSetupOpen: boolean;
  aiBusy: 'tryon' | '3d' | null;
  aiStatusText: string;
  pickerOpen: boolean;
  arMode: boolean;
  arScanSeq: number;
  canUndo: boolean;
  activeTab: MaisonTabFilter;
  stylistActive: boolean;
  hoveredCat: MaisonCategoryKey | null;
  lastChangedCat: MaisonCategoryKey | null;
  swapTick: number;
  onSelectGender: (gender: StudioGender) => void;
  onSelectInfluencer: (id: string) => void;
  onUploadCustomPhoto: (dataUrl: string) => void;
  onClearCustomPhoto: () => void;
  onChangeQuality: (mode: TryOnQualityMode) => void;
  onToggleAutoTryOn: (next: boolean) => void;
  onTogglePicker: () => void;
  onTriggerTryOn: () => void;
  onTriggerConvert3D: () => void;
  onCancelAi: () => void;
  onDismissFalSetup: () => void;
  onSetViewMode: (mode: StageViewMode) => void;
  onTogglePhotoZoom: () => void;
  onCameraPreset: (preset: CameraPresetKey) => void;
  onToggleAutoSpin3d: () => void;
  onGlbError: (msg: string) => void;
  onToggleAr: (next: boolean) => void;
  onUndo: () => void;
  onCycleCategory: (cat: MaisonCategoryKey, syncTab: boolean) => void;
  onRunAiStylist: () => void;
  onHoverCat: (cat: MaisonCategoryKey | null) => void;
  stripSlotRefs: MutableRefObject<Record<MaisonCategoryKey, HTMLButtonElement | null>>;
}

const CAMERA_BAR: { key: CameraPresetKey; label: string }[] = [
  { key: 'front', label: 'Front' },
  { key: 'side', label: 'Side' },
  { key: 'back', label: 'Back' },
  { key: 'closeup', label: 'Zoom' },
];

export function BuilderStage({
  photoStageRef,
  gender,
  influencerId,
  influencerName,
  customModelDataUrl,
  useInstantFemaleMasks,
  photoSrc,
  isLiveOutput,
  spinFrames = [],
  instantOverlays = [],
  renderBadge,
  look,
  productMap,
  activeGlbUrl,
  viewMode,
  photoZoomed,
  cameraPreset,
  cameraPresetTick,
  autoSpin3d,
  qualityMode,
  autoTryOn,
  studioReady,
  studioProvider,
  providerLabel,
  hasHfToken,
  falSetupOpen,
  aiBusy,
  aiStatusText,
  pickerOpen,
  arMode,
  arScanSeq,
  canUndo,
  activeTab,
  stylistActive,
  hoveredCat,
  lastChangedCat,
  swapTick,
  onSelectGender,
  onSelectInfluencer,
  onUploadCustomPhoto,
  onClearCustomPhoto,
  onChangeQuality,
  onToggleAutoTryOn,
  onTogglePicker,
  onTriggerTryOn,
  onTriggerConvert3D,
  onCancelAi,
  onDismissFalSetup,
  onSetViewMode,
  onTogglePhotoZoom,
  onCameraPreset,
  onToggleAutoSpin3d,
  onGlbError,
  onToggleAr,
  onUndo,
  onCycleCategory,
  onRunAiStylist,
  onHoverCat,
  stripSlotRefs,
}: BuilderStageProps) {
  const show3D = viewMode === '3d' && Boolean(activeGlbUrl);

  const resolveProduct = (key: string) => productMap?.[key] ?? MAISON_PRODUCT_MAP[key];
  const topProd = resolveProduct(look.t);
  const bottomProd = resolveProduct(look.k);
  const shoeProd = resolveProduct(look.s);
  const bagProd = resolveProduct(look.g);

  return (
    <div className={`me-stage${arMode ? ' is-ar' : ''}`}>
      <div className="me-ar-bg" aria-hidden={!arMode}>
        <img src={MAISON_AR_ROOM_URL} alt="Fitting room backdrop" className="me-ar-photo" />
        <span className="me-ar-corner me-ar-tl" />
        <span className="me-ar-corner me-ar-tr" />
        <span className="me-ar-corner me-ar-bl" />
        <span className="me-ar-corner me-ar-br" />
        {arMode && <div className="me-ar-scan" key={`scan-${arScanSeq}`} />}
        <div className="me-ar-label">
          <span className="me-ar-dot" />
          AR preview · your room
        </div>
      </div>

      {/* Top-Left Gender Switcher Pill */}
      <div className="me-gender-pill" role="group" aria-label="Select model gender">
        <span
          className="me-gender-slider"
          style={{ transform: gender === 'male' ? 'translateX(100%)' : 'translateX(0%)' }}
          aria-hidden="true"
        />
        <button
          type="button"
          className={gender === 'female' ? 'is-on' : ''}
          aria-pressed={gender === 'female'}
          onClick={() => onSelectGender('female')}
        >
          Female
        </button>
        <button
          type="button"
          className={gender === 'male' ? 'is-on' : ''}
          aria-pressed={gender === 'male'}
          onClick={() => onSelectGender('male')}
        >
          Male
        </button>
      </div>

      <div className="me-rail" role="toolbar" aria-label="Try-on controls">
        <button
          type="button"
          className="me-rail-btn"
          disabled={!canUndo}
          aria-label="Undo last piece"
          onClick={onUndo}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
          <span className="me-rail-tip">Undo</span>
        </button>

        <button
          type="button"
          className={`me-rail-btn${pickerOpen ? ' is-on' : ''}`}
          aria-label="Choose AI influencer or upload photo"
          aria-expanded={pickerOpen}
          onClick={onTogglePicker}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="5.5" r="2.2" />
            <path d="M7.5 10.5c1.5-.8 7.5-.8 9 0l-1.5 6v5M10.5 16.5v5M9 10.5l-1.5 5" />
          </svg>
          <span className="me-rail-tip">AI Models &amp; Photo</span>
        </button>

        <button
          type="button"
          className={`me-rail-btn${activeTab === 't' ? ' is-on' : ''}`}
          aria-label={`Cycle top (${topProd?.name ?? 'Top'})`}
          onClick={() => onCycleCategory('t', true)}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M8.5 4.5a3.5 3.5 0 0 0 7 0L20 7l-2 4.5-2.5-.8V20h-7v-9.3L6 11.5 4 7l4.5-2.5z" />
          </svg>
          <span className="me-rail-tip">Tops · {topProd?.name ?? 'Top'}</span>
        </button>

        <button
          type="button"
          className={`me-rail-btn${activeTab === 'k' ? ' is-on' : ''}`}
          aria-label={`Cycle bottom (${bottomProd?.name ?? 'Bottom'})`}
          onClick={() => onCycleCategory('k', true)}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M7.5 5h9l2.5 14H5L7.5 5z" />
          </svg>
          <span className="me-rail-tip">Bottoms · {bottomProd?.name ?? 'Bottom'}</span>
        </button>

        <button
          type="button"
          className={`me-rail-btn${activeTab === 's' ? ' is-on' : ''}`}
          aria-label={`Cycle shoes (${shoeProd?.name ?? 'Shoes'})`}
          onClick={() => onCycleCategory('s', true)}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 15.5V19h16v-2c-3 0-5.2-1.8-6.8-4.2L11 9.5 7 12l-3 3.5z" />
          </svg>
          <span className="me-rail-tip">Shoes · {shoeProd?.name ?? 'Shoes'}</span>
        </button>

        <button
          type="button"
          className={`me-rail-btn${activeTab === 'g' ? ' is-on' : ''}`}
          aria-label={`Cycle bag (${bagProd?.name ?? 'Bag'})`}
          onClick={() => onCycleCategory('g', true)}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 9h12l1 11H5L6 9zM9 9V7a3 3 0 0 1 6 0v2" />
          </svg>
          <span className="me-rail-tip">Bags · {bagProd?.name ?? 'Bag'}</span>
        </button>

        <button
          type="button"
          className={`me-rail-btn${stylistActive ? ' is-on' : ''}`}
          aria-label="AI stylist — surprise me"
          onClick={onRunAiStylist}
        >
          <span className="me-sparkle" aria-hidden="true">
            ✦
          </span>
          <span className="me-rail-tip">AI stylist · surprise me</span>
        </button>
      </div>

      <BuilderModelPicker
        open={pickerOpen}
        gender={gender}
        influencerId={influencerId}
        customModelDataUrl={customModelDataUrl}
        qualityMode={qualityMode}
        autoTryOn={autoTryOn}
        studioReady={studioReady}
        studioProvider={studioProvider}
        providerLabel={providerLabel}
        hasHfToken={hasHfToken}
        onSelectGender={onSelectGender}
        onSelectInfluencer={onSelectInfluencer}
        onUploadCustomPhoto={onUploadCustomPhoto}
        onClearCustomPhoto={onClearCustomPhoto}
        onChangeQuality={onChangeQuality}
        onToggleAutoTryOn={onToggleAutoTryOn}
        onClose={onTogglePicker}
      />

      {/* Studio / AR Fitting Room Toggle */}
      <div className="me-mode-pill" role="group" aria-label="Backdrop mode">
        <span
          className="me-mode-slider"
          style={{ transform: arMode ? 'translateX(100%)' : 'translateX(0%)' }}
          aria-hidden="true"
        />
        <button type="button" className={!arMode ? 'is-on' : ''} onClick={() => onToggleAr(false)}>
          Studio
        </button>
        <button type="button" className={arMode ? 'is-on' : ''} onClick={() => onToggleAr(true)}>
          AR
        </button>
      </div>

      <div className="me-strip" aria-label="Currently worn pieces">
        {MAISON_CAT_ORDER.map((cat) => {
          const p = resolveProduct(look[cat]);
          if (!p) return null;
          const isChanged = lastChangedCat === cat;

          return (
            <button
              key={`${cat}-${isChanged ? swapTick : 0}`}
              type="button"
              ref={(el) => {
                stripSlotRefs.current[cat] = el;
              }}
              className={`me-strip-slot pt${hoveredCat === cat ? ' is-hi' : ''}${isChanged ? ' is-pop' : ''}`}
              style={getProductThumbStyle(p, 537)}
              aria-label={`Swap ${MAISON_CAT_NAMES[cat]} (${p.name})`}
              onMouseEnter={() => onHoverCat(cat)}
              onMouseLeave={() => onHoverCat(null)}
              onClick={() => onCycleCategory(cat, true)}
            />
          );
        })}
      </div>

      {/* Main Photorealistic Influencer Stage or Live 3D .GLB Viewer */}
      {show3D && activeGlbUrl ? (
        <div id="figure" className="me-figure me-figure--3d">
          <GlbSpinViewer
            glbUrl={activeGlbUrl}
            cameraPreset={cameraPreset}
            cameraPresetTick={cameraPresetTick}
            autoSpin={autoSpin3d}
            arMode={arMode}
            onError={onGlbError}
          />
        </div>
      ) : (
        <BuilderPhotoStage
          stageRef={photoStageRef}
          figureAlt={`${influencerName} wearing ${topProd?.name ?? 'top'} and ${bottomProd?.name ?? 'bottom'}`}
          useInstantFemaleMasks={useInstantFemaleMasks}
          look={look}
          lastChangedCat={lastChangedCat}
          swapTick={swapTick}
          photoSrc={photoSrc}
          isLiveOutput={isLiveOutput}
          spinFrames={spinFrames}
          instantOverlays={instantOverlays}
          renderBadge={renderBadge}
          zoomed={photoZoomed}
          aiBusy={aiBusy}
          aiStatusText={aiStatusText}
          onCancelAi={onCancelAi}
        />
      )}

      {/* Dismissible fal.ai Setup Card when user triggers live AI in fal mode without FAL_KEY */}
      {falSetupOpen && studioProvider === 'fal' && (
        <div className="me-fal-setup" role="dialog" aria-label="Connect fal.ai API key">
          <div className="me-fal-setup-head">
            <strong>Connect fal.ai for Live Try-On &amp; 3D Spin</strong>
            <button
              type="button"
              className="me-cust-close"
              aria-label="Dismiss fal.ai setup"
              onClick={onDismissFalSetup}
            >
              ×
            </button>
          </div>
          <p className="me-fal-setup-copy">
            Add your <code>FAL_KEY</code> to <code>.env.local</code> in the project root and restart{' '}
            <code>pnpm dev</code> to dress any photo via <strong>FASHN v1.6</strong> +{' '}
            <strong>Nano Banana</strong> and orbit it in 3D via <strong>Trellis-2</strong>:
          </p>
          <pre className="me-fal-setup-code">FAL_KEY=your_fal_api_key_here</pre>
        </div>
      )}

      {/* Bottom Stage Controls */}
      {show3D ? (
        <div className="me-3d-hud" role="group" aria-label="3D GLB camera controls">
          <button
            type="button"
            className="me-3d-hud-btn"
            onClick={() => onSetViewMode('photo')}
          >
            ← AI Photo
          </button>
          <span className="me-3d-hud-sep" aria-hidden="true" />
          {CAMERA_BAR.map((cam) => (
            <button
              key={cam.key}
              type="button"
              className={`me-3d-hud-btn${cameraPreset === cam.key ? ' is-on' : ''}`}
              onClick={() => onCameraPreset(cam.key)}
            >
              {cam.label}
            </button>
          ))}
          <span className="me-3d-hud-sep" aria-hidden="true" />
          <button
            type="button"
            className={`me-3d-hud-btn${autoSpin3d ? ' is-on' : ''}`}
            aria-pressed={autoSpin3d}
            onClick={onToggleAutoSpin3d}
          >
            {autoSpin3d ? 'Stop spin' : 'Auto-spin'}
          </button>
        </div>
      ) : (
        <div className="me-3d-hud" role="group" aria-label="AI studio actions">
          <button
            type="button"
            className={`me-3d-hud-btn${isLiveOutput ? ' is-on' : ''}`}
            disabled={aiBusy !== null}
            onClick={onTriggerTryOn}
          >
            {aiBusy === 'tryon' ? 'Dressing…' : isLiveOutput ? '✓ AI Dressed' : '✦ AI Try-On'}
          </button>
          <button
            type="button"
            className={`me-3d-hud-btn${photoZoomed ? ' is-on' : ''}`}
            aria-pressed={photoZoomed}
            onClick={onTogglePhotoZoom}
          >
            Zoom
          </button>
          <span className="me-3d-hud-sep" aria-hidden="true" />
          <button
            type="button"
            className="me-3d-hud-btn me-3d-hud-primary"
            disabled={aiBusy !== null}
            onClick={() => {
              if (activeGlbUrl) {
                onSetViewMode('3d');
              } else {
                onTriggerConvert3D();
              }
            }}
          >
            {aiBusy === '3d'
              ? 'Generating 3D…'
              : activeGlbUrl
                ? '3D Spin (.glb)'
                : 'Convert to 3D Spin (.glb)'}
          </button>
        </div>
      )}
    </div>
  );
}
