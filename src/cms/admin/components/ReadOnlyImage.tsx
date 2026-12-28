import { useAsset } from "../lib/use-asset";
import { focalPointStyle, thumbnail } from "../lib/utils";

export function ReadOnlyImage({ name, value, placeholder }: { name: string; value?: string; placeholder?: string }) {
  const src = value || placeholder;
  const [asset] = useAsset(src);
  return (
    <>
      <input type="hidden" name={name} value={value ?? ""} />
      {src ? (
        <img
          src={thumbnail(src)}
          alt=""
          className="size-40 rounded-lg border object-cover"
          style={asset ? focalPointStyle(asset) : undefined}
        />
      ) : (
        <p className="text-muted-foreground text-sm">No image</p>
      )}
    </>
  );
}
