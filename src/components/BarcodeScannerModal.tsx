import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import JsBarcode from 'jsbarcode';
import {
  Camera,
  CheckCircle2,
  Download,
  PackageSearch,
  RefreshCw,
  ScanBarcode,
  ShoppingBag,
  StopCircle,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type { CompatibilityBreakdown, CompatibleModelRef, Product } from '../types.ts';
import { apiFetch, formatPrice } from '../lib/api.ts';
import { ProductVisual } from './ProductVisual.tsx';
import { BarcodeGraphic } from './BarcodeGraphic.tsx';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddProduct: (productId: number) => void;
  onBuyNowProduct: (productId: number) => void;
  onAddCombo: (bundleId: number) => void;
  onSelectProduct: (productId: number) => void;
  onSelectModel: (modelId: number) => void;
}

interface ScanLookupResult {
  found: boolean;
  kind?: 'accessory' | 'phone';
  barcode?: string;
  message?: string;
  product?: Product;
  compatibleModels?: CompatibleModelRef[];
  compatibility?: CompatibilityBreakdown | null;
}

interface SampleBarcode {
  id: number;
  name: string;
  barcode: string;
  model_number: string;
  item_type: 'accessory' | 'phone';
  brand_name: string;
}

type NativeBarcodeDetectorCtor = new (opts?: { formats?: string[] }) => {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

function createConfiguredReader(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

function getNativeDetector(): InstanceType<NativeBarcodeDetectorCtor> | null {
  try {
    const win = window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor };
    if (!win.BarcodeDetector) return null;
    return new win.BarcodeDetector({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'],
    });
  } catch {
    return null;
  }
}

async function decodeCanvasMultiPass(
  sourceCanvas: HTMLCanvasElement,
  reader: BrowserMultiFormatReader,
  nativeDetector: InstanceType<NativeBarcodeDetectorCtor> | null
): Promise<string | null> {
  // 1. Native BarcodeDetector if supported
  if (nativeDetector) {
    try {
      const hits = await nativeDetector.detect(sourceCanvas);
      const val = hits.find((h) => h.rawValue && h.rawValue.trim())?.rawValue?.trim();
      if (val) return val;
    } catch {
      // fall through to ZXing
    }
  }

  // 2. ZXing full frame with white quiet-zone border
  const pad = 24;
  const padded = document.createElement('canvas');
  padded.width = sourceCanvas.width + pad * 2;
  padded.height = sourceCanvas.height + pad * 2;
  const pCtx = padded.getContext('2d');
  if (pCtx) {
    pCtx.fillStyle = '#FFFFFF';
    pCtx.fillRect(0, 0, padded.width, padded.height);
    pCtx.drawImage(sourceCanvas, pad, pad);
    try {
      const res = reader.decodeFromCanvas(padded);
      const txt = res.getText().trim();
      if (txt) return txt;
    } catch {
      // continue
    }
  }

  // 3. Center horizontal strip crop (greatly improves 1D EAN-13 / Code 128 detection on noisy scenes)
  if (sourceCanvas.width >= 160 && sourceCanvas.height >= 120) {
    const stripW = Math.floor(sourceCanvas.width * 0.85);
    const stripH = Math.floor(sourceCanvas.height * 0.45);
    const sx = Math.floor((sourceCanvas.width - stripW) / 2);
    const sy = Math.floor((sourceCanvas.height - stripH) / 2);
    const stripCanvas = document.createElement('canvas');
    stripCanvas.width = stripW + pad * 2;
    stripCanvas.height = stripH + pad * 2;
    const sCtx = stripCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#FFFFFF';
      sCtx.fillRect(0, 0, stripCanvas.width, stripCanvas.height);
      sCtx.drawImage(sourceCanvas, sx, sy, stripW, stripH, pad, pad, stripW, stripH);
      try {
        const res = reader.decodeFromCanvas(stripCanvas);
        const txt = res.getText().trim();
        if (txt) return txt;
      } catch {
        // continue
      }
    }
  }

  return null;
}

export function BarcodeScannerModal({
  isOpen,
  onClose,
  onAddProduct,
  onBuyNowProduct,
  onAddCombo,
  onSelectProduct,
  onSelectModel,
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const busyFrameRef = useRef(false);

  const [scanning, setScanning] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lastScannedCode, setLastScannedCode] = useState<string | null>(null);
  const [result, setResult] = useState<ScanLookupResult | null>(null);
  const [samples, setSamples] = useState<SampleBarcode[]>([]);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    busyFrameRef.current = false;

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    setScanning(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    apiFetch<{ samples: SampleBarcode[] }>('/api/barcodes/samples', { authMode: 'none' })
      .then((d) => setSamples(d.samples || []))
      .catch(() => {});

    return () => {
      stopCamera();
    };
  }, [isOpen, stopCamera]);

  const lookupBarcode = useCallback(async (rawBarcode: string) => {
    const clean = rawBarcode.replace(/\s+/g, '').trim();
    if (!clean) return;
    setLoadingLookup(true);
    setLastScannedCode(clean);
    setCameraError(null);
    try {
      const data = await apiFetch<ScanLookupResult>(
        `/api/barcode/${encodeURIComponent(clean)}`,
        { authMode: 'none' }
      );
      setResult(data);
    } catch (err) {
      const apiErr = err as Error & { status?: number; payload?: { message?: string } };
      if (apiErr.status === 404) {
        setResult({
          found: false,
          barcode: clean,
          message:
            apiErr.payload?.message ||
            'Product Not Found. This barcode is not available in MobileMart.',
        });
      } else {
        setResult({
          found: false,
          barcode: clean,
          message: apiErr.message || 'Unable to verify barcode right now.',
        });
      }
    } finally {
      setLoadingLookup(false);
    }
  }, []);

  const startCamera = useCallback(
    async (overrideDeviceId?: string) => {
      setCameraError(null);
      setResult(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Camera access requires HTTPS or localhost. Use Scan Image or Enter Exact Barcode below.'
        );
        return;
      }

      try {
        stopCamera();
        const targetId = overrideDeviceId ?? selectedDeviceId;
        const constraints: MediaStreamConstraints = {
          video: targetId
            ? { deviceId: { exact: targetId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        // Populate camera switcher list once permission is granted
        try {
          const allDevs = await navigator.mediaDevices.enumerateDevices();
          const cams = allDevs.filter((d) => d.kind === 'videoinput');
          setDevices(cams);
          if (!targetId && cams.length > 0) {
            const activeTrack = stream.getVideoTracks()[0];
            const activeId = activeTrack?.getSettings()?.deviceId || '';
            if (activeId) setSelectedDeviceId(activeId);
          }
        } catch {
          // ignore enumeration failures
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          stopCamera();
          return;
        }

        videoEl.srcObject = stream;
        await new Promise<void>((resolve) => {
          if (videoEl.readyState >= 1) {
            resolve();
            return;
          }
          videoEl.onloadedmetadata = () => resolve();
        });
        await videoEl.play();
        setScanning(true);

        const reader = createConfiguredReader();
        const nativeDetector = getNativeDetector();
        const frameCanvas = document.createElement('canvas');

        scanTimerRef.current = window.setInterval(async () => {
          if (busyFrameRef.current) return;
          const v = videoRef.current;
          if (!v || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return;

          busyFrameRef.current = true;
          try {
            frameCanvas.width = v.videoWidth;
            frameCanvas.height = v.videoHeight;
            const ctx = frameCanvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return;
            ctx.drawImage(v, 0, 0, frameCanvas.width, frameCanvas.height);

            const code = await decodeCanvasMultiPass(frameCanvas, reader, nativeDetector);
            if (code) {
              stopCamera();
              setManualCode(code);
              await lookupBarcode(code);
            }
          } finally {
            busyFrameRef.current = false;
          }
        }, 160);
      } catch (err) {
        stopCamera();
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
          setCameraError(
            'Camera permission was denied. Enable camera access in browser settings, or upload a barcode image / enter a barcode below.'
          );
        } else {
          setCameraError(
            'No active camera stream available in this browser session. Use Scan Image or click a Sample Test Barcode below.'
          );
        }
      }
    },
    [lookupBarcode, selectedDeviceId, stopCamera]
  );

  const handleImageFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Invalid image file'));
        img.src = objectUrl;
      });

      const reader = createConfiguredReader();
      const nativeDetector = getNativeDetector();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);

      let code = await decodeCanvasMultiPass(canvas, reader, nativeDetector);

      // Fallback 90-degree rotation pass for vertical barcodes
      if (!code) {
        const rot = document.createElement('canvas');
        rot.width = canvas.height;
        rot.height = canvas.width;
        const rCtx = rot.getContext('2d');
        if (rCtx) {
          rCtx.fillStyle = '#FFFFFF';
          rCtx.fillRect(0, 0, rot.width, rot.height);
          rCtx.translate(rot.width / 2, rot.height / 2);
          rCtx.rotate(Math.PI / 2);
          rCtx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
          code = await decodeCanvasMultiPass(rot, reader, nativeDetector);
        }
      }

      if (!code) {
        setCameraError(
          'Could not detect an EAN-13, EAN-8, UPC-A, UPC-E, or Code 128 barcode in that image. Ensure the barcode bars are clear and uncropped.'
        );
        return;
      }

      setManualCode(code);
      await lookupBarcode(code);
    } catch {
      setCameraError('Unable to process that image file.');
    } finally {
      URL.revokeObjectURL(objectUrl);
      e.target.value = '';
    }
  };

  const downloadTestBarcodePng = (barcode: string) => {
    const canvas = document.createElement('canvas');
    const isEan13 = /^\d{13}$/.test(barcode);
    try {
      JsBarcode(canvas, barcode, {
        format: isEan13 ? 'EAN13' : 'CODE128',
        lineColor: '#000000',
        background: '#FFFFFF',
        width: 3,
        height: 90,
        displayValue: true,
        margin: 24,
      });
      const link = document.createElement('a');
      link.download = `mobilemart-test-barcode-${barcode}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch {
      // ignore
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#070D1D]/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="MobileMart Smart Barcode Scanner"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#0B132B] px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <ScanBarcode className="h-5 w-5 text-orange-400" />
            <div>
              <h2 className="text-base font-semibold">Smart Barcode Scanner</h2>
              <p className="text-xs text-slate-300">
                Supports EAN-13, EAN-8, UPC-A, UPC-E, and Code 128 · Exact SKU verification
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close scanner"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
          {/* Left: Camera & Manual Entry */}
          <div className="space-y-4 lg:col-span-5">
            <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-slate-800 bg-[#070D1D]">
              {/* Always keep video element rendered (never display:none) so frames decode reliably */}
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className={`h-full w-full object-cover transition-opacity duration-200 ${
                  scanning ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {!scanning && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-300">
                  <Camera className="mb-3 h-10 w-10 text-slate-400" strokeWidth={1.5} />
                  <p className="text-sm font-medium text-white">Camera Preview Standby</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Click Start Scan to activate your rear camera. Frames are processed locally and never stored.
                  </p>
                </div>
              )}

              {/* Scanning frame reticle */}
              {scanning && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                  <div className="relative h-32 w-full max-w-[270px] rounded-lg border-2 border-orange-500/90 shadow-[0_0_0_9999px_rgba(7,13,29,0.45)]">
                    <div className="animate-scanline absolute inset-x-2 top-2 h-0.5 bg-orange-400" />
                  </div>
                </div>
              )}
            </div>

            {/* Camera Device Switcher when multiple cameras available */}
            {devices.length > 1 && (
              <div className="flex items-center gap-2">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <select
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedDeviceId(nextId);
                    if (scanning) {
                      void startCamera(nextId);
                    }
                  }}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  {devices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Camera Control Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {!scanning ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-orange-700"
                >
                  <Camera className="h-4 w-4" />
                  Start Scan
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                >
                  <StopCircle className="h-4 w-4" />
                  Stop Scan
                </button>
              )}

              <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50">
                <Upload className="h-4 w-4" />
                Scan Image
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageFileScan}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onClose();
                }}
                className="rounded-lg border border-slate-300 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>

            {cameraError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                {cameraError}
              </div>
            )}

            {/* Exact Manual / USB Scanner Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lookupBarcode(manualCode);
              }}
              className="space-y-2 border-t border-slate-200 pt-4"
            >
              <label htmlFor="manual-barcode-input" className="block text-xs font-semibold text-slate-700">
                Enter or USB-Scan Exact Barcode Number
              </label>
              <div className="flex gap-2">
                <input
                  id="manual-barcode-input"
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="e.g. 2001000000017"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#0B132B] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Verify
                </button>
              </div>
            </form>

            {/* Sample Test Barcodes with Download PNG for Camera/Image testing */}
            {samples.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>Sample Test Barcodes (Click to Lookup or Download PNG)</span>
                </div>
                <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                  {samples.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setManualCode(s.barcode);
                          void lookupBarcode(s.barcode);
                        }}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left hover:text-orange-600"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900">{s.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.item_type === 'phone' ? 'Phone Reference' : s.brand_name} · {s.model_number}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-blue-700">
                          {s.barcode}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadTestBarcodePng(s.barcode)}
                        title={`Download scannable PNG for ${s.barcode}`}
                        className="shrink-0 rounded border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-orange-400 hover:text-orange-600"
                        aria-label={`Download test barcode ${s.barcode}`}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Exact Barcode Verification Result */}
          <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-5 lg:col-span-7">
            {loadingLookup && (
              <div className="flex flex-1 items-center justify-center py-12 text-sm text-slate-500">
                Verifying exact barcode against MobileMart catalog...
              </div>
            )}

            {!loadingLookup && !result && (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
                <PackageSearch className="mb-3 h-10 w-10 text-slate-400" strokeWidth={1.5} />
                <h3 className="text-sm font-semibold text-slate-900">Ready for Exact Verification</h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
                  Start the live camera, upload a barcode image, or select a sample test barcode to inspect exact model specs, stock, and verified compatibility matches.
                </p>
              </div>
            )}

            {!loadingLookup && result && !result.found && (
              <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600">
                  <X className="h-6 w-6" />
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  Product Not Found. This barcode is not available in MobileMart.
                </h3>
                {lastScannedCode && (
                  <p className="mt-2 font-mono text-xs text-slate-500">
                    Scanned Code: {lastScannedCode}
                  </p>
                )}
                <p className="mt-2 max-w-md text-xs text-slate-600">
                  MobileMart strictly enforces exact barcode matching and never substitutes similar or unverified products.
                </p>
              </div>
            )}

            {!loadingLookup && result && result.found && result.product && (
              <div className="space-y-5">
                <div className="flex flex-col gap-4 sm:flex-row">
                  <div className="h-36 w-full shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white sm:w-44">
                    <ProductVisual
                      src={result.product.image}
                      alt={result.product.name}
                      categorySlug={result.product.categorySlug}
                      itemType={result.product.itemType}
                      brandName={result.product.brandName}
                      modelNumber={result.product.modelNumber}
                      className="h-full w-full"
                    />
                  </div>

                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">{result.product.brandName}</span>
                      <span aria-hidden="true">·</span>
                      <span>Model {result.product.modelNumber}</span>
                      {result.product.isOriginalBrand && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Original Brand
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="text-lg font-bold text-slate-900">{result.product.name}</h3>

                    <div className="flex flex-wrap items-center gap-4">
                      <span className="font-mono text-xl font-bold text-[#0B132B] tabular-nums">
                        {formatPrice(result.product.price)}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          result.product.inStock ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {result.product.inStock
                          ? `In Stock (${result.product.stockQuantity} units)`
                          : 'Out of Stock'}
                      </span>
                    </div>

                    <div className="pt-1">
                      <BarcodeGraphic value={result.product.barcode} height={32} width={1.3} />
                      {result.product.isTestBarcode && (
                        <span className="mt-1 block text-[11px] text-slate-500">
                          Sample Test Barcode · Exact Catalog Match
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Specifications */}
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  {Object.entries(result.product.specifications).map(([k, v]) => (
                    <div key={k} className="space-y-0.5">
                      <div className="text-[11px] font-medium text-slate-500">{k}</div>
                      <div className="font-medium text-slate-900">{v}</div>
                    </div>
                  ))}
                </div>

                {/* Actions for Accessory */}
                {result.kind === 'accessory' && (
                  <>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        disabled={!result.product.inStock}
                        onClick={() => onAddProduct(result.product!.id)}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#0B132B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                      >
                        <ShoppingBag className="h-4 w-4" />
                        Add to Cart
                      </button>
                      <button
                        type="button"
                        disabled={!result.product.inStock}
                        onClick={() => {
                          stopCamera();
                          onBuyNowProduct(result.product!.id);
                          onClose();
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-400"
                      >
                        <Zap className="h-4 w-4" />
                        Buy Now
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          stopCamera();
                          onSelectProduct(result.product!.id);
                          onClose();
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Full Details &amp; Combos
                      </button>
                    </div>

                    <div className="space-y-2 border-t border-slate-200 pt-4">
                      <h4 className="text-xs font-semibold text-slate-800">
                        Verified Compatible Mobile Models
                      </h4>
                      {result.compatibleModels && result.compatibleModels.length > 0 ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {result.compatibleModels.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                stopCamera();
                                onSelectModel(m.id);
                                onClose();
                              }}
                              className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs hover:border-blue-400"
                            >
                              <div>
                                <div className="font-semibold text-slate-900">{m.model_name}</div>
                                <div className="text-[11px] text-slate-500">{m.verification_source}</div>
                              </div>
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600" />
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500">Compatibility Not Verified.</p>
                      )}
                    </div>
                  </>
                )}

                {/* Phone Barcode -> Full Compatibility & Combos */}
                {result.kind === 'phone' && result.compatibility && (
                  <div className="space-y-4 border-t border-slate-200 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          Verified Accessories &amp; Combos for {result.compatibility.mobileModel.modelName}
                        </h4>
                        <p className="text-xs text-slate-600">
                          {result.compatibility.originalAccessories.length} Original Brand ·{' '}
                          {result.compatibility.thirdPartyAccessories.length} Third-Party Compatible ·{' '}
                          {result.compatibility.combos.length} Exclusive Combos
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          stopCamera();
                          onSelectModel(result.compatibility!.mobileModel.id);
                          onClose();
                        }}
                        className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                      >
                        Explore All Compatible Gear
                      </button>
                    </div>

                    {result.compatibility.combos.slice(0, 2).map((combo) => (
                      <div
                        key={combo.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900">{combo.name}</div>
                          <div className="truncate text-[11px] text-slate-500">
                            {combo.items.map((i) => i.name).join(' + ')}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <div className="text-right">
                            <div className="font-mono text-sm font-bold text-[#0B132B] tabular-nums">
                              {formatPrice(combo.finalPrice)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400 line-through">
                              {formatPrice(combo.regularTotal)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onAddCombo(combo.id)}
                            className="rounded-lg bg-[#0B132B] px-3 py-2 text-xs font-semibold text-white hover:bg-orange-600"
                          >
                            Add Combo
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
