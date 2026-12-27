import { thumbnail } from "../lib/utils";

export function ReadOnlyImage({ name, value, placeholder }: { name: string; value?: string; placeholder?: string }) {
  const src = value || placeholder;
  return (
    <>
      <input type="hidden" name={name} value={value ?? ""} />
      {src ? (
        <img src={thumbnail(src)} alt="" className="size-40 rounded-lg border object-cover" />
      ) : (
        <p className="text-muted-foreground text-sm">No image</p>
      )}
    </>
  );
}
