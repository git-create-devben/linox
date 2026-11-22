export type CameraPresetKey = 'front' | 'side' | 'back' | 'closeup';
export type TryOnQualityMode = 'performance' | 'balanced' | 'quality';
export type StageViewMode = 'photo' | '3d';

export interface CameraPresetSpec {
  key: CameraPresetKey;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: Record<CameraPresetKey, CameraPresetSpec> = {
  front: { key: 'front', label: 'Front', position: [0, 1.05, 3.05], target: [0, 0.88, 0] },
  side: { key: 'side', label: 'Side', position: [2.85, 1.05, 0.45], target: [0, 0.88, 0] },
  back: { key: 'back', label: 'Back', position: [0.06, 1.05, -3.05], target: [0, 0.88, 0] },
  closeup: { key: 'closeup', label: 'Zoom', position: [0.22, 1.24, 1.65], target: [0, 1.12, 0] },
};
