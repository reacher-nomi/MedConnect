import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';

/**
 * Profile photo cropper.
 *
 * WHY THIS EXISTS
 * The old flow was `<input type="file">` → straight to the server. Whatever
 * the phone camera produced got stored and then squeezed into a 20px circle
 * by CSS. A 4000×3000 landscape photo became an unrecognisable centre crop,
 * and the user had no way to fix it short of editing the file themselves.
 *
 * HOW IT WORKS
 * The preview is a plain <img> with a CSS transform. On save, the *same*
 * transform is replayed onto a canvas. That's the whole trick: because both
 * paths use one set of numbers in one order, what you see is what gets
 * uploaded. Any cropper that computes the preview and the output separately
 * will drift, usually only at some rotations, which is miserable to debug.
 *
 * The transform is `translate(offset) rotate(θ) scale(zoom)` in both places.
 * CSS and canvas compose transforms the same way (each new one is applied in
 * the coordinate space of the previous), so the order must match exactly.
 *
 * Output is a square JPEG. The circle is only a display mask — storing a
 * circular PNG would lock the shape in forever, and every avatar in this app
 * is already round by CSS.
 */

/** On-screen size of the crop stage, in CSS pixels. */
const STAGE = 288;
/** Size of the stored image. 512 stays sharp on a 2× display at 256px. */
const OUTPUT = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

interface Props {
  open: boolean;
  /** Object URL or data URL of the image being cropped. */
  src: string | null;
  onCancel: () => void;
  onSave: (blob: Blob) => Promise<void> | void;
  saving?: boolean;
}

interface Point { x: number; y: number }

export function AvatarCropper({ open, src: rawSrc, onCancel, onSave, saving = false }: Props) {
  // Only accept blob: URLs made by the caller from a local file. Anything else
  // (a remote URL, javascript:, data: with markup) is refused outright.
  const src = rawSrc && rawSrc.startsWith('blob:') ? rawSrc : null;
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });

  const dragStart = useRef<{ pointer: Point; offset: Point } | null>(null);

  // --- load ----------------------------------------------------------------
  useEffect(() => {
    if (!src) { setImage(null); return; }
    setLoadError(false);
    const img = new Image();
    // The source is always a blob: URL created by the caller, never a remote
    // URL. That is deliberate — loading a cross-origin image would taint the
    // canvas and make toBlob() throw a SecurityError at the very last step.
    img.onload = () => setImage(img);
    img.onerror = () => setLoadError(true);
    img.src = src;
    return () => { img.onload = null; img.onerror = null; };
  }, [src]);

  // Reset the controls whenever a different image comes in, so the previous
  // photo's zoom doesn't silently apply to the new one.
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  }, [src]);

  const rad = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));

  /**
   * Scale at which the image just covers the stage at zoom 1, accounting for
   * rotation. Without the rotation term, turning a photo 45° would pull the
   * corners inward and expose background inside the crop.
   */
  const baseScale = image
    ? Math.max(
        STAGE / (image.naturalWidth * cos + image.naturalHeight * sin),
        STAGE / (image.naturalWidth * sin + image.naturalHeight * cos),
      )
    : 1;

  /**
   * How far the image may be dragged before a gap appears. Uses the rotated
   * bounding box, which is slightly generous at odd angles — but the crop is
   * a circle inscribed in the stage, so the corners it's generous about are
   * never visible anyway.
   */
  const clamp = useCallback((next: Point, z: number, r: number): Point => {
    if (!image) return { x: 0, y: 0 };
    const rr = (r * Math.PI) / 180;
    const c = Math.abs(Math.cos(rr));
    const s = Math.abs(Math.sin(rr));
    const bs = Math.max(
      STAGE / (image.naturalWidth * c + image.naturalHeight * s),
      STAGE / (image.naturalWidth * s + image.naturalHeight * c),
    );
    const w = image.naturalWidth * bs * z;
    const h = image.naturalHeight * bs * z;
    const maxX = Math.max(0, (w * c + h * s - STAGE) / 2);
    const maxY = Math.max(0, (w * s + h * c - STAGE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    };
  }, [image]);

  // Re-clamp after zoom or rotation changes, otherwise zooming out can leave
  // the image parked outside its own bounds with a visible gap.
  const applyZoom = (z: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    setZoom(next);
    setOffset((o) => clamp(o, next, rotation));
  };
  const applyRotation = (r: number) => {
    setRotation(r);
    setOffset((o) => clamp(o, zoom, r));
  };

  // --- dragging ------------------------------------------------------------
  // Pointer events rather than mouse events, so a finger on a phone works
  // without a separate touch code path.
  const onPointerDown = (e: React.PointerEvent) => {
    if (!image) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    dragStart.current = { pointer: { x: e.clientX, y: e.clientY }, offset };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const start = dragStart.current;
    if (!start) return;
    setOffset(clamp({
      x: start.offset.x + (e.clientX - start.pointer.x),
      y: start.offset.y + (e.clientY - start.pointer.y),
    }, zoom, rotation));
  };

  const endDrag = () => { dragStart.current = null; };

  const onWheel = (e: React.WheelEvent) => {
    if (!image) return;
    applyZoom(zoom - e.deltaY * 0.002);
  };

  /** Arrow keys nudge, so this is usable without a pointing device at all. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 5;
    const moves: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    setOffset((o) => clamp({ x: o.x + move.x, y: o.y + move.y }, zoom, rotation));
  };

  // --- export --------------------------------------------------------------
  const handleSave = async () => {
    if (!image) return;
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT;
    canvas.height = OUTPUT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Screen pixels → output pixels. Every distance below is multiplied by
    // this, which is what keeps the export identical to the preview.
    const k = OUTPUT / STAGE;

    // JPEG has no alpha. Without this, a transparent PNG exports with black
    // corners instead of white ones.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUTPUT, OUTPUT);

    ctx.imageSmoothingQuality = 'high';
    ctx.translate(OUTPUT / 2, OUTPUT / 2);
    ctx.translate(offset.x * k, offset.y * k);
    ctx.rotate(rad);
    ctx.scale(zoom, zoom);

    const dw = image.naturalWidth * baseScale * k;
    const dh = image.naturalHeight * baseScale * k;
    ctx.drawImage(image, -dw / 2, -dh / 2, dw, dh);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9),
    );
    if (blob) await onSave(blob);
  };

  const transform =
    `translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${zoom})`;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onCancel()}
      title="Edit photo"
      description="Drag to reposition. Use the sliders to zoom and straighten."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSave}
            loading={saving}
            disabled={!image}
          >
            Save photo
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        {/* ------------------------------------------------------- stage */}
        <div
          role="application"
          aria-label="Photo crop area. Drag, or use the arrow keys, to reposition."
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onWheel={onWheel}
          onKeyDown={onKeyDown}
          className="relative mx-auto shrink-0 cursor-grab touch-none select-none overflow-hidden
            rounded-card bg-surface-3 active:cursor-grabbing
            focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
          style={{ width: STAGE, height: STAGE }}
        >
          {image && (
            <img
              src={src ?? ''}
              alt=""
              draggable={false}
              className="absolute left-1/2 top-1/2 max-w-none"
              style={{
                width: image.naturalWidth * baseScale,
                height: image.naturalHeight * baseScale,
                // -50% centres the image on the stage; the rest is the
                // user's transform, applied in the same order as the canvas.
                transform: `translate(-50%, -50%) ${transform}`,
                transformOrigin: 'center',
              }}
            />
          )}

          {/*
            The circular mask. A huge box-shadow spread is the cheapest way to
            dim everything outside a circle without a second element or an SVG
            clip path. pointer-events-none so it never swallows a drag.
          */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/90"
            style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)' }}
          />

          {loadError && (
            <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-fg-muted">
              That file could not be read as an image.
            </p>
          )}
        </div>

        {/* ----------------------------------------------------- controls */}
        <div className="flex-1 space-y-6">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="avatar-zoom" className="text-sm font-medium text-fg-default">
                Zoom
              </label>
              <span className="tabular text-caption text-fg-subtle">
                {zoom.toFixed(1)}×
              </span>
            </div>
            <div className="flex items-center gap-3">
              <ZoomOut className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
              <input
                id="avatar-zoom"
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                onChange={(e) => applyZoom(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface-3 accent-accent-600"
              />
              <ZoomIn className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="avatar-rotate" className="text-sm font-medium text-fg-default">
                Straighten
              </label>
              <span className="tabular text-caption text-fg-subtle">{rotation}°</span>
            </div>
            <input
              id="avatar-rotate"
              type="range"
              min={-180}
              max={180}
              step={1}
              value={rotation}
              onChange={(e) => applyRotation(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface-3 accent-accent-600"
            />
            <div className="mt-3 flex gap-2">
              <Button
                size="sm"
                aria-label="Rotate left 90 degrees"
                onClick={() => applyRotation(((rotation - 90 + 180 + 360) % 360) - 180)}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                90°
              </Button>
              <Button
                size="sm"
                aria-label="Rotate right 90 degrees"
                onClick={() => applyRotation(((rotation + 90 + 180) % 360) - 180)}
              >
                <RotateCw className="h-4 w-4" aria-hidden="true" />
                90°
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => { setZoom(1); setRotation(0); setOffset({ x: 0, y: 0 }); }}
              >
                Reset
              </Button>
            </div>
          </div>

          <p className="rounded-control bg-surface-3 px-3 py-2 text-caption leading-relaxed text-fg-muted">
            Your photo is visible to researchers you accept contact requests from,
            and to members of communities you post in. It is cropped and re-saved
            in your browser, so location data from your camera is not uploaded.
          </p>
        </div>
      </div>
    </Dialog>
  );
}

export default AvatarCropper;
