import { useEffect, useRef, useState } from "react";

type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> };

export const BarcodeCameraButton = (props: { onCode: (code: string) => void }): JSX.Element | null => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const supported = typeof window !== "undefined" && "BarcodeDetector" in window && Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    if (!open || !supported) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const DetectorCtor = (window as unknown as { BarcodeDetector: new (opts?: { formats: string[] }) => Detector }).BarcodeDetector;
    const detector = new DetectorCtor({ formats: ["code_128", "code_39", "ean_13", "qr_code"] });

    const start = async (): Promise<void> => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const tick = async (): Promise<void> => {
          if (stopped || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const value = codes[0]?.rawValue?.trim();
            if (value) {
              props.onCode(value);
              setOpen(false);
              return;
            }
          } catch {
            /* keep scanning */
          }
          timer = window.setTimeout(() => void tick(), 350);
        };
        void tick();
      } catch {
        setError("Camera permission is needed to scan a tube.");
      }
    };
    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open, props.onCode, supported]);

  if (!supported) return null;

  return (
    <div>
      <button type="button" className="mbtn ghost" onClick={() => setOpen((value) => !value)}>
        {open ? "Close camera" : "Scan with camera"}
      </button>
      {error ? <p className="mnote err">{error}</p> : null}
      {open ? <video ref={videoRef} muted playsInline style={{ width: "100%", marginTop: 8, borderRadius: 12 }} /> : null}
    </div>
  );
};
