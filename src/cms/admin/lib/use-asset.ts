import { useEffect, useState } from "react";

export type AssetRef = { _id: string; focalX?: number | null; focalY?: number | null };

/** The asset record behind an image field's stored URL; null until loaded or when there is none. */
export function useAsset(url?: string) {
  const [asset, setAsset] = useState<AssetRef | null>(null);

  useEffect(() => {
    if (!url) return;
    let stale = false;
    fetch(`/api/cms/assets?url=${encodeURIComponent(url)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((found) => {
        if (!stale && found?._id) setAsset(found);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [url]);

  return [asset, setAsset] as const;
}
