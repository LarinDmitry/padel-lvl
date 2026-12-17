import { useEffect, useRef, useState } from 'react';

// Съёмка с камеры устройства: фронтальная камера на телефоне, веб-камера на компьютере.
// Кадр отдаётся как Blob, дальше его можно обрезать в PhotoCropper.

interface Props {
  onCapture: (blob: Blob) => void;
  onCancel: () => void;
}

export function CameraCapture({ onCapture, onCancel }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Браузер не дає доступу до камери. Завантажте фото файлом.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      })
      .catch((e: DOMException) => {
        setError(
          e.name === 'NotAllowedError'
            ? 'Доступ до камери заборонено. Дозвольте його в налаштуваннях браузера або завантажте фото файлом.'
            : 'Не вдалося увімкнути камеру. Завантажте фото файлом.',
        );
      });
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const shoot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d')!;
    // Зеркалим, чтобы снимок совпадал с тем, что человек видел в превью.
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0);
    canvas.toBlob((b) => b && onCapture(b), 'image/jpeg', 0.92);
  };

  return (
    <div className="camera">
      {error ? (
        <p className="error">{error}</p>
      ) : (
        <div className="camera__frame">
          <video ref={videoRef} playsInline muted onLoadedMetadata={() => setReady(true)} />
          <div className="camera__mask" aria-hidden />
        </div>
      )}
      <p className="hint">Дивіться в камеру, обличчя в колі, без окулярів і кепки.</p>
      <div className="row gap">
        {!error && (
          <button type="button" className="btn btn--primary" onClick={shoot} disabled={!ready}>
            Зробити знімок
          </button>
        )}
        <button type="button" className="btn" onClick={onCancel}>
          Скасувати
        </button>
      </div>
    </div>
  );
}
