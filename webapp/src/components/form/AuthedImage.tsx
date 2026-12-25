import { Image, type ImageProps } from "@mantine/core";
import { useEffect, useState } from "react";
import { tokenStore } from "@/auth/tokenStore";
import { assetUrl, isCdnAsset } from "@/lib/api/upload";

/**
 * Renders an image from a stored `*_url` value. The bucket serving route
 * (`/cdn/<key>`) is authz-gated and 302-redirects to a short-lived presigned URL,
 * so a plain `<img src>` (which sends no Authorization header) would 401. For a
 * `/cdn` asset we fetch it WITH the bearer token and show the resulting blob; an
 * absolute external URL is rendered directly. Mirrors the mobile authed image loader.
 */
export interface AuthedImageProps extends Omit<ImageProps, "src"> {
  src?: string | null;
  alt?: string;
}

export function AuthedImage({ src, ...props }: AuthedImageProps) {
  const resolved = assetUrl(src);
  const needsAuth = resolved != null && isCdnAsset(resolved);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    // Clear any previous blob first: the prior cleanup revokes its object URL, so
    // keeping it in state would render a broken (revoked) image while the new src
    // loads — or permanently if the new fetch fails.
    setBlobUrl(null);
    if (!resolved || !needsAuth) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    (async () => {
      try {
        const token = tokenStore.getAccess();
        const res = await fetch(resolved, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok || cancelled) return;
        objectUrl = URL.createObjectURL(await res.blob());
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setBlobUrl(objectUrl);
      } catch {
        /* leave blank — Mantine Image renders its fallback */
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [resolved, needsAuth]);

  const finalSrc = needsAuth ? blobUrl : resolved;
  return <Image src={finalSrc ?? undefined} {...props} />;
}
