import { ActionIcon, Button, Modal, Text } from "@mantine/core";
import { IconScan } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";

/** The part of the browser's Shape Detection API this uses (Chrome on Android, Edge, desktop Chrome on macOS). */
interface DetectedCode {
  rawValue: string;
}
interface CodeDetector {
  detect: (source: HTMLVideoElement) => Promise<DetectedCode[]>;
}
type CodeDetectorClass = new (options?: { formats?: string[] }) => CodeDetector;

const detectorClass = (): CodeDetectorClass | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { BarcodeDetector?: CodeDetectorClass }).BarcodeDetector;

/**
 * Whether this browser can read a barcode from the camera by itself: the Shape Detection API's
 * `BarcodeDetector` and a camera to ask for. Safari and Firefox have neither today; a screen then offers only the
 * typed field.
 */
export function canScanCodes(): boolean {
  return (
    detectorClass() !== undefined &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

/** How often the camera's picture is read while the scanner is open. */
const READ_EVERY_MS = 250;

/**
 * A button that reads a barcode or QR code with the camera (the rear one on a phone) and hands over what it read,
 * through the browser's own `BarcodeDetector`: no library, nothing sent anywhere. Where the browser cannot
 * (`canScanCodes()` is false) it renders nothing, so the field beside it stays a plain typed field.
 *
 * Pressed, it opens a dialog with the camera's picture and reads it a few times a second; the first code read
 * closes the dialog and calls `onScan`. The camera is released when the dialog closes, whatever closed it. A
 * camera that is refused or missing is said in the dialog.
 */
export function ScanCodeButton({
  onScan,
  label,
  formats,
  variant = "icon",
}: {
  onScan: (code: string) => void;
  /** The dialog's title and the button's name: "Scan the tracking number". */
  label?: string;
  /** The code formats to look for ("code_128", "qr_code"); the browser's own list when left out. */
  formats?: string[];
  /** An icon inside a field's right edge, or a labelled button. */
  variant?: "icon" | "button";
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!canScanCodes()) return null;
  const name = label ?? t("shared.scan.title");
  return (
    <>
      {variant === "icon" ? (
        <ActionIcon
          variant="subtle"
          color="gray"
          size={36}
          radius="xl"
          aria-label={name}
          onClick={() => setOpen(true)}
        >
          <IconScan size={18} stroke={1.6} />
        </ActionIcon>
      ) : (
        <Button
          variant="default"
          leftSection={<IconScan size={16} stroke={1.6} />}
          onClick={() => setOpen(true)}
        >
          {t("shared.scan.button")}
        </Button>
      )}
      <Modal opened={open} onClose={() => setOpen(false)} title={name} centered>
        {open ? (
          <Scanner
            formats={formats}
            onRead={(code) => {
              setOpen(false);
              onScan(code);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

function Scanner({ formats, onRead }: { formats?: string[]; onRead: (code: string) => void }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const read = useRef(onRead);
  read.current = onRead;

  // biome-ignore lint/correctness/useExhaustiveDependencies: opens the camera once per dialog; the formats are fixed while it is open
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let done = false;
    const Detector = detectorClass();

    (async () => {
      try {
        if (!Detector) throw new Error("no detector");
        const detector = new Detector(formats ? { formats } : undefined);
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (done) return;
        const element = video.current;
        if (element) {
          element.srcObject = stream;
          await element.play().catch(() => undefined);
        }
        timer = setInterval(async () => {
          if (done || !video.current) return;
          try {
            const found = (await detector.detect(video.current)).find((c) => c.rawValue.trim());
            if (found && !done) {
              done = true;
              read.current(found.rawValue.trim());
            }
          } catch {
            // A frame that cannot be read yet (the camera is still starting): try the next one.
          }
        }, READ_EVERY_MS);
      } catch {
        if (!done) setFailed(true);
      }
    })();

    return () => {
      done = true;
      if (timer) clearInterval(timer);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, []);

  if (failed) {
    return (
      <Text role="alert" fz={14}>
        {t("shared.scan.failed")}
      </Text>
    );
  }
  return (
    <div>
      <video
        ref={video}
        muted
        playsInline
        aria-label={t("shared.scan.camera")}
        style={{ width: "100%", borderRadius: 12, background: "#000", aspectRatio: "4 / 3" }}
      />
      <Text fz={13} c="var(--bb-dim)" mt={8}>
        {t("shared.scan.hint")}
      </Text>
    </div>
  );
}
