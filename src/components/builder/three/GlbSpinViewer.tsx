'use client';

import { loadGlbBuffer } from '@/lib/glb-buffer-cache';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CAMERA_PRESETS, type CameraPresetKey } from './studio-3d-types';

interface GlbSpinViewerProps {
  glbUrl: string;
  cameraPreset: CameraPresetKey;
  cameraPresetTick: number;
  autoSpin: boolean;
  arMode: boolean;
  onLoaded?: () => void;
  onError?: (msg: string) => void;
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        for (const val of Object.values(m)) {
          if (val && typeof val === 'object' && 'isTexture' in val) {
            (val as THREE.Texture).dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

function makeTurntableDeckTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    const cx = 256;
    const cy = 256;
    const grad = ctx.createRadialGradient(cx, cy - 28, 12, cx, cy, 246);
    grad.addColorStop(0, '#F7F8FA');
    grad.addColorStop(0.66, '#EEF2F5');
    grad.addColorStop(1, '#DCE4E9');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(22, 26, 28, 0.14)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(22, 26, 28, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 242, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(22, 26, 28, 0.45)';
    ctx.font = '600 18px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('←  360° GLB  →', cx, 444);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function GlbSpinViewer({
  glbUrl,
  cameraPreset,
  cameraPresetTick,
  autoSpin,
  arMode,
  onLoaded,
  onError,
}: GlbSpinViewerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const loadModelRef = useRef<((url: string) => void) | null>(null);
  const autoSpinRef = useRef(autoSpin);
  autoSpinRef.current = autoSpin;
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const camTargetPosRef = useRef<THREE.Vector3 | null>(null);
  const camTargetLookRef = useRef<THREE.Vector3 | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const spec = CAMERA_PRESETS[cameraPreset];
    if (!spec) return;
    camTargetPosRef.current = new THREE.Vector3(...spec.position);
    camTargetLookRef.current = new THREE.Vector3(...spec.target);
  }, [cameraPreset, cameraPresetTick]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    setLoading(true);
    let disposed = false;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = 'me-3d-canvas';
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D GLB fashion look');
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.72;

    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 360);
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    camera.position.set(...CAMERA_PRESETS.front.position);
    renderer.setSize(width, height, false);

    // 3-point soft editorial studio lighting
    const hemi = new THREE.HemisphereLight('#F7FAFC', '#B6C4CB', 0.55);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFFDF9', 1.45);
    keyLight.position.set(2.1, 3.8, 2.7);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 12;
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 2.4;
    keyLight.shadow.camera.bottom = -0.3;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.015;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#D9E8F0', 0.65);
    fillLight.position.set(-2.6, 2.1, 1.9);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFFFFF', 0.75);
    rimLight.position.set(-1.3, 2.8, -3.1);
    scene.add(rimLight);

    // Matte turntable plinth flush at y = 0
    const turntableGroup = new THREE.Group();
    const deckTex = makeTurntableDeckTexture();
    const plinthTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.68, 0.024, 64),
      new THREE.MeshStandardMaterial({
        color: '#F2F5F7',
        map: deckTex,
        roughness: 0.76,
        metalness: 0.04,
      })
    );
    plinthTop.position.y = -0.012;
    plinthTop.receiveShadow = true;
    turntableGroup.add(plinthTop);

    const plinthBevel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.685, 0.705, 0.036, 64),
      new THREE.MeshStandardMaterial({
        color: '#C7D3D9',
        roughness: 0.62,
        metalness: 0.12,
      })
    );
    plinthBevel.position.y = -0.042;
    turntableGroup.add(plinthBevel);
    scene.add(turntableGroup);

    const modelRoot = new THREE.Group();
    scene.add(modelRoot);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.front.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.minDistance = 1.25;
    controls.maxDistance = 4.6;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI * 0.51;
    controls.autoRotateSpeed = 2.6;
    controls.update();

    const onControlStart = () => {
      camTargetPosRef.current = null;
      camTargetLookRef.current = null;
    };
    controls.addEventListener('start', onControlStart);

    const loader = new GLTFLoader();
    let loadSequence = 0;
    loadModelRef.current = (url) => {
    const sequence = ++loadSequence;
    setLoading(true);
    loadGlbBuffer(url)
      .then((buffer) => new Promise<GLTF>((resolve, reject) => loader.parse(
        buffer, new URL('.', new URL(url, window.location.href)).href, resolve, reject
      )))
      .then((gltf) => {
        if (disposed || sequence !== loadSequence) {
          disposeObject3D(gltf.scene);
          return;
        }
        const loaded = gltf.scene;
        const box = new THREE.Box3().setFromObject(loaded);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxH = Math.max(size.y, 0.001);
        const normScale = Math.min(1.74 / maxH, 1.3 / Math.max(size.x, 0.001));
        loaded.scale.setScalar(normScale);
        loaded.updateMatrixWorld(true);

        const scaledBox = new THREE.Box3().setFromObject(loaded);
        const scaledCenter = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        const scaledHeight = scaledBox.max.y - scaledBox.min.y;
        const verticalLift = Math.max(0, (1.28 - scaledHeight) * 0.45);
        loaded.position.x -= scaledCenter.x;
        loaded.position.z -= scaledCenter.z;
        loaded.position.y += verticalLift - scaledBox.min.y;

        loaded.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });

        for (const previous of [...modelRoot.children]) {
          modelRoot.remove(previous);
          disposeObject3D(previous);
        }
        modelRoot.add(loaded);
        setLoading(false);
        onLoadedRef.current?.();
      },
      (err) => {
        if (disposed || sequence !== loadSequence) return;
        setLoading(false);
        const msg = err instanceof Error ? err.message : 'Unable to load 3D GLB model';
        onErrorRef.current?.(msg);
      }
    );

    };

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect || rect.width < 10 || rect.height < 10) return;
            camera.aspect = rect.width / rect.height;
            camera.updateProjectionMatrix();
            renderer.setSize(rect.width, rect.height, false);
          })
        : null;
    ro?.observe(host);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);

      if (camTargetPosRef.current && camTargetLookRef.current) {
        camera.position.lerp(camTargetPosRef.current, 0.12);
        controls.target.lerp(camTargetLookRef.current, 0.12);
        if (
          camera.position.distanceTo(camTargetPosRef.current) < 0.015 &&
          controls.target.distanceTo(camTargetLookRef.current) < 0.015
        ) {
          camera.position.copy(camTargetPosRef.current);
          controls.target.copy(camTargetLookRef.current);
          camTargetPosRef.current = null;
          camTargetLookRef.current = null;
        }
      }

      controls.autoRotate = autoSpinRef.current;
      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      loadModelRef.current = null;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      disposeObject3D(modelRoot);
      disposeObject3D(turntableGroup);
      pmrem.dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    loadModelRef.current?.(glbUrl);
  }, [glbUrl]);

  return (
    <div ref={hostRef} className={`me-3d-host${arMode ? ' is-ar' : ''}`}>
      {loading && (
        <div className="me-3d-loading" role="status" aria-live="polite">
          <span className="me-ai-spinner" aria-hidden="true" />
          <span>Loading interactive 3D mesh…</span>
        </div>
      )}
      {!loading && (
        <div className="me-3d-drag-hint" aria-hidden="true">
          Drag to orbit 360° · Scroll to zoom · Right-drag to pan
        </div>
      )}
    </div>
  );
}
