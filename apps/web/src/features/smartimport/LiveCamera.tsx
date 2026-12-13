import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n/translate';
import { ANALYSIS_WIDTH, analyseFrame, type Hint, hintFor } from './cameraGuide';

/** True when this browser can show a live camera (needs a secure page and a camera). */
export function liveCameraSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

const AUTO_KEY = 'pp.autoShutter';
/** How often the picture is checked, and how long it must look good before the photo is taken. */
const CHECK_EVERY_MS = 250;
const HOLD_MS = 1200;
/** A hint is shown only when two checks in a row agree, so the text does not flicker. */
const SETTLE_CHECKS = 2;

function readAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
}

function writeAuto(on: boolean): void {
  try {
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
  } catch {
    // Without storage the choice is simply not remembered.
  }
}

interface Props {
  /** The person took a picture. */
  onCapture: (file: File) => void;
  /** The camera could not be opened (no permission, no camera). The caller shows the fallback. */
  onUnavailable: () => void;
  /** Content drawn over the picture: the top bar and the bottom controls. */
  children: React.ReactNode;
  /** Receives a function that takes the picture; lets the bottom controls hold the shutter. */
  shutterRef: React.RefObject<(() => void) | null>;
}

/**
 * The live camera of the scan screen. The picture never leaves the phone: a still is cut from the
 * video, handed on as a file, and the camera is switched off when this component goes away.
 *
 * While it is open the camera looks at the picture a few times a second and says what to fix
 * (too dark, glare, a finger on the paper, out of focus...). When the bill is lit, sharp and still
 * for a moment, the photo is taken by itself; the shutter button always works too.
 */
export function LiveCamera({ onCapture, onUnavailable, children, shutterRef }: Props) {
  const { t } = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const [hold, setHold] = useState(0);
  const [auto, setAuto] = useState(readAuto);
  const autoRef = useRef(auto);
  useEffect(() => {
    autoRef.current = auto;
  }, [auto]);
  const taken = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices
      // Without a size the browser opens a small preview stream (often 640 px), too blurry to read
      // receipt print from. Ask for the sharpest the camera gives; it falls back on its own.
      .getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
        audio: false,
      })
      .then((opened) => {
        if (cancelled) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        if (video.current) video.current.srcObject = opened;
      })
      .catch(() => {
        if (!cancelled) onUnavailable();
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onUnavailable]);

  const takePicture = useCallback(() => {
    const element = video.current;
    if (!element || !element.videoWidth || taken.current) return;
    taken.current = true;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext('2d')?.drawImage(element, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) onCapture(new File([blob], 'bill.jpg', { type: 'image/jpeg' }));
        else taken.current = false;
      },
      'image/jpeg',
      0.92,
    );
  }, [onCapture]);

  useEffect(() => {
    shutterRef.current = takePicture;
    const ref = shutterRef;
    return () => {
      ref.current = null;
    };
  }, [takePicture, shutterRef]);

  // Looks at the picture a few times a second. Browsers without canvas pixels (and the test
  // environment) simply get no hints and the plain button.
  useEffect(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext?.('2d', { willReadFrequently: true });
    if (!context) return;
    let previous: Float32Array | null = null;
    let seen: Hint | null = null;
    let streak = 0;
    let shown: Hint | null = null;
    let goodSince: number | null = null;
    let bad = 0;
    const timer = window.setInterval(() => {
      const element = video.current;
      if (!element || !element.videoWidth || taken.current) return;
      const width = ANALYSIS_WIDTH;
      const height = Math.max(1, Math.round((element.videoHeight / element.videoWidth) * width));
      canvas.width = width;
      canvas.height = height;
      let pixels: ImageData;
      try {
        context.drawImage(element, 0, 0, width, height);
        pixels = context.getImageData(0, 0, width, height);
      } catch {
        return;
      }
      const { stats, grey } = analyseFrame(pixels.data, width, height, previous);
      previous = grey;
      const now = hintFor(stats);

      streak = now === seen ? streak + 1 : 1;
      seen = now;
      if (streak >= SETTLE_CHECKS && shown !== now) {
        shown = now;
        setHint(now);
      }

      // A single odd frame does not reset the countdown; two in a row do.
      if (now === 'good') {
        bad = 0;
        goodSince ??= performance.now();
      } else if (++bad >= 2) {
        goodSince = null;
      }
      const progress = goodSince === null ? 0 : (performance.now() - goodSince) / HOLD_MS;
      setHold(Math.min(1, progress));
      if (progress >= 1 && autoRef.current) takePicture();
    }, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [takePicture]);

  const ready = hint === 'good';
  const problem = hint !== null && !ready;
  const corner = ready ? 'border-emerald-400' : problem ? 'border-amber-400' : 'border-emerald-500';
  const text =
    hint === null
      ? t('scan.frameHint')
      : ready && auto && hold > 0
        ? t('scan.hint.good')
        : t(`scan.hint.${hint}` as const);

  return (
    <div className="fixed inset-0 z-40 bg-black text-white" data-testid="live-camera">
      <video
        ref={video}
        autoPlay
        playsInline
        muted
        aria-label={t('scan.frameHint')}
        className="absolute inset-0 size-full object-cover"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-11 top-28 bottom-56 sm:inset-x-[20%]"
      >
        <span
          className={`absolute top-0 left-0 size-9 rounded-tl-xl border-t-4 border-l-4 ${corner}`}
        />
        <span
          className={`absolute top-0 right-0 size-9 rounded-tr-xl border-t-4 border-r-4 ${corner}`}
        />
        <span
          className={`absolute bottom-0 left-0 size-9 rounded-bl-xl border-b-4 border-l-4 ${corner}`}
        />
        <span
          className={`absolute right-0 bottom-0 size-9 rounded-br-xl border-r-4 border-b-4 ${corner}`}
        />
      </div>
      <button
        type="button"
        aria-pressed={auto}
        aria-label={auto ? t('scan.autoOn') : t('scan.autoOff')}
        onClick={() => {
          writeAuto(!auto);
          setAuto(!auto);
        }}
        className={`absolute top-16 right-3 min-h-10 rounded-full px-3 text-xs font-semibold ${
          auto ? 'bg-emerald-500 text-black' : 'bg-black/60 text-white'
        }`}
      >
        {t('scan.auto')}
      </button>
      <p
        role="status"
        aria-live="polite"
        className="pointer-events-none absolute inset-x-0 bottom-44 flex flex-col items-center gap-2 px-6"
      >
        <span
          className={`rounded-full px-4 py-2 text-center text-sm ${
            problem ? 'bg-amber-400 font-medium text-black' : 'bg-black/60'
          }`}
        >
          {text}
        </span>
        {auto && ready && (
          <span className="h-1 w-28 overflow-hidden rounded-full bg-white/30">
            <span
              className="block h-full bg-emerald-400"
              style={{ width: `${Math.round(hold * 100)}%` }}
            />
          </span>
        )}
      </p>
      {children}
    </div>
  );
}
