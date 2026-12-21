import { useEditor, EditorContent } from "@tiptap/react";
import { StaticEditorContent } from "./editor-static";
import StarterKit from "@tiptap/starter-kit";
import { EditorImage } from "./EditorImage";
import Link from "@tiptap/extension-link";
import { Markdown } from "@tiptap/markdown";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  ImageIcon,
  Link as LinkIcon,
  Undo,
  Redo,
} from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { cn } from "../lib/utils";
import { toggleHeading } from "../lib/editor-commands";
import { openPreviewChannel } from "../lib/preview-channel";
import ImageBrowseDialog from "./ImageBrowseDialog";
import InternalLinkPicker, { type LinkableCollection } from "./InternalLinkPicker";
import { starterKitOptions, cmsToTiptap, tiptapToCms } from "./richtext-tiptap";

// -----------------------------------------------
// Toolbar button
// -----------------------------------------------

const ToolbarButton = ({
  onClick,
  active,
  disabled,
  children,
  title,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  title: string;
}) => (
  <button
    type="button"
    data-slot="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={cn(
      "disabled:hover:text-muted-foreground inline-flex size-8 items-center justify-center rounded-md transition-colors outline-none disabled:opacity-50 disabled:hover:bg-transparent",
      active ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-muted-strong hover:text-foreground",
    )}
  >
    {children}
  </button>
);

// -----------------------------------------------
// Link dialog
// -----------------------------------------------

export function LinkDialog({
  open,
  onOpenChange,
  linkType,
  onLinkTypeChange,
  linkUrl,
  onLinkUrlChange,
  linkOptions,
  isEditing,
  onApply,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  linkType: "internal" | "external";
  onLinkTypeChange: (type: "internal" | "external") => void;
  linkUrl: string;
  onLinkUrlChange: (url: string) => void;
  linkOptions: LinkableCollection[];
  isEditing: boolean;
  onApply: () => void;
  onRemove: () => void;
}) {
  const [picked, setPicked] = useState<{ href: string; title: string } | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit link" : "Insert link"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="link-type"
                checked={linkType === "internal"}
                onChange={() => {
                  onLinkTypeChange("internal");
                  onLinkUrlChange("");
                }}
                className="size-4"
              />
              Internal
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="link-type"
                checked={linkType === "external"}
                onChange={() => {
                  onLinkTypeChange("external");
                  onLinkUrlChange("");
                }}
                className="size-4"
              />
              External
            </label>
          </div>

          {linkType === "external" ? (
            <div className="grid gap-2">
              <Label htmlFor="link-url">URL</Label>
              <Input
                id="link-url"
                value={linkUrl}
                onChange={(e) => onLinkUrlChange(e.target.value)}
                placeholder="https://example.com"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    onApply();
                  }
                }}
              />
            </div>
          ) : (
            <div className="grid gap-2">
              <Label>Page</Label>
              <InternalLinkPicker
                editHref={linkUrl}
                editTitle={picked?.href === linkUrl ? picked.title : undefined}
                collections={linkOptions}
                onSelect={(item) => {
                  onLinkUrlChange(item.href);
                  setPicked({ href: item.href, title: item.label });
                }}
              />
            </div>
          )}
        </div>
        <DialogFooter>
          {isEditing && (
            <Button variant="ghost" className="mr-auto" onClick={onRemove}>
              Remove link
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onApply} disabled={!linkUrl}>
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// -----------------------------------------------
// Editor component
// -----------------------------------------------

type Props = {
  name: string;
  initialValue?: string;
  rows?: number;
  onChange?: (value: string) => void;
  linkOptions?: LinkableCollection[];
};

export default function RichTextEditor({ name, initialValue, rows = 10, onChange, linkOptions = [] }: Props) {
  const hiddenRef = useRef<HTMLInputElement>(null);
  const previewChannelRef = useRef<BroadcastChannel | null>(null);
  const [imageBrowseOpen, setImageBrowseOpen] = useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkType, setLinkType] = useState<"internal" | "external">("internal");
  const [linkUrl, setLinkUrl] = useState("");

  const [markdownMode, setMarkdownMode] = useState(false);
  const [markdownText, setMarkdownText] = useState("");

  const [cmsJson, setCmsJson] = useState<string>(() => {
    if (!initialValue) return JSON.stringify({ type: "root", children: [] });
    try {
      const parsed = JSON.parse(initialValue);
      if (parsed?.type === "root") return initialValue;
    } catch {}
    return JSON.stringify({ type: "root", children: [] });
  });

  // Counter to force re-renders on selection/transaction changes
  const [, setTick] = useState(0);
  const forceTick = useCallback(() => setTick((t) => t + 1), []);

  const parsedInitial = (() => {
    try {
      return JSON.parse(cmsJson);
    } catch {
      return { type: "root", children: [] };
    }
  })();

  // The form value only moves when the content really differs from the editor's
  // own serialisation of the initial document. A no-op transaction (a click,
  // TrailingNode appending its paragraph) re-serialises with normalised keys,
  // which would otherwise read as an unsaved change.
  const [initialJson] = useState(cmsJson);
  const [baseline, setBaseline] = useState<string | null>(null);
  const formValue = cmsJson === baseline ? initialJson : cmsJson;

  // Notify the form of value changes so UnsavedGuard detects them
  const prevFormValueRef = useRef(formValue);
  useEffect(() => {
    if (prevFormValueRef.current !== formValue) {
      prevFormValueRef.current = formValue;
      hiddenRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, [formValue]);

  // Replay the current value when a preview tab opened after edits announces itself
  useEffect(() => {
    if (!previewChannelRef.current) previewChannelRef.current = openPreviewChannel();
    const channel = previewChannelRef.current;
    if (!channel) return;
    channel.onmessage = (e: MessageEvent) => {
      if (e.data?.type === "preview-ready") {
        channel.postMessage({ field: name, value: cmsJson, render: "richText" });
      }
    };
  }, [cmsJson, name]);

  const editor = useEditor({
    immediatelyRender: false,
    onCreate: ({ editor }) => {
      setBaseline(JSON.stringify(tiptapToCms(editor.getJSON())));
    },
    extensions: [
      StarterKit.configure(starterKitOptions),
      EditorImage,
      Markdown,
      Link.configure({
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
        HTMLAttributes: { class: "text-primary underline cursor-text pointer-events-none" },
      }),
    ],
    content: cmsToTiptap(parsedInitial),
    onUpdate: ({ editor }) => {
      const tiptapJson = editor.getJSON();
      const cmsDoc = tiptapToCms(tiptapJson);
      const json = JSON.stringify(cmsDoc);
      setCmsJson(json);
      onChange?.(json);
      // Live preview: broadcast for server-side rendering
      if (!previewChannelRef.current) previewChannelRef.current = openPreviewChannel();
      previewChannelRef.current?.postMessage({ field: name, value: json, render: "richText" });
    },
    onSelectionUpdate: forceTick,
    onTransaction: forceTick,
    editorProps: {
      attributes: {
        class: "prose prose-sm max-w-none text-base focus:outline-none",
        style: `min-height: ${rows * 1.5}rem; padding: 0.625rem 0.75rem`,
      },
      handleDOMEvents: {
        mousedown(_view, event) {
          const target = event.target as HTMLElement;
          if (target.tagName === "A" || target.closest("a")) {
            event.preventDefault();
          }
        },
        click(_view, event) {
          const target = event.target as HTMLElement;
          if (target.tagName === "A" || target.closest("a")) {
            event.preventDefault();
            event.stopPropagation();
            return true;
          }
        },
      },
    },
  });

  // Listen for external content updates (e.g. AI translate)
  useEffect(() => {
    const hidden = hiddenRef.current;
    if (!hidden) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail !== "string") return;
      try {
        const parsed = JSON.parse(detail);
        if (parsed?.type === "root") {
          setCmsJson(detail);
          if (editor) {
            editor.commands.setContent(cmsToTiptap(parsed));
          }
        }
      } catch {}
    };
    hidden.addEventListener("cms:set-value", handler);
    return () => hidden.removeEventListener("cms:set-value", handler);
  });

  const minHeight = `${rows * 1.5}rem`;

  return (
    <div
      data-slot="editor"
      className="border-input hover:border-foreground/20 overflow-hidden rounded-lg border transition-colors"
    >
      <input ref={hiddenRef} type="hidden" name={name} value={formValue} />

      {/* Toolbar */}
      <div className="bg-field flex flex-wrap items-center gap-0.5 border-b px-2 py-1.5">
        <ToolbarButton
          onClick={() => editor?.chain().focus().toggleBold().run()}
          active={editor?.isActive("bold")}
          disabled={!editor || markdownMode || editor.isActive("heading")}
          title="Bold"
        >
          <Bold className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          active={editor?.isActive("italic")}
          disabled={!editor || markdownMode}
          title="Italic"
        >
          <Italic className="size-4" />
        </ToolbarButton>

        <div className="bg-border mx-1 h-5 w-px" />

        <ToolbarButton
          onClick={() => editor && toggleHeading(editor, 2)}
          active={editor?.isActive("heading", { level: 2 })}
          disabled={!editor || markdownMode}
          title="Heading 2"
        >
          <Heading2 className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor && toggleHeading(editor, 3)}
          active={editor?.isActive("heading", { level: 3 })}
          disabled={!editor || markdownMode}
          title="Heading 3"
        >
          <Heading3 className="size-4" />
        </ToolbarButton>

        <div className="bg-border mx-1 h-5 w-px" />

        <ToolbarButton
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          active={editor?.isActive("bulletList")}
          disabled={!editor || markdownMode}
          title="Bullet list"
        >
          <List className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          active={editor?.isActive("orderedList")}
          disabled={!editor || markdownMode}
          title="Ordered list"
        >
          <ListOrdered className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          active={editor?.isActive("blockquote")}
          disabled={!editor || markdownMode}
          title="Blockquote"
        >
          <Quote className="size-4" />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => {
            const href = editor?.getAttributes("link").href ?? "";
            setLinkUrl(href);
            const isExternal = href.startsWith("http://") || href.startsWith("https://");
            setLinkType(href && !isExternal ? "internal" : href ? "external" : "internal");
            setLinkDialogOpen(true);
          }}
          active={editor?.isActive("link")}
          disabled={!editor || markdownMode}
          title="Link"
        >
          <LinkIcon className="size-4" />
        </ToolbarButton>

        <div className="bg-border mx-1 h-5 w-px" />

        <ToolbarButton onClick={() => setImageBrowseOpen(true)} disabled={!editor || markdownMode} title="Insert image">
          <ImageIcon className="size-4" />
        </ToolbarButton>
        <div className="bg-border mx-1 h-5 w-px" />

        <ToolbarButton
          onClick={() => editor?.chain().focus().undo().run()}
          disabled={!editor?.can().undo() || markdownMode}
          title="Undo"
        >
          <Undo className="size-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor?.chain().focus().redo().run()}
          disabled={!editor?.can().redo() || markdownMode}
          title="Redo"
        >
          <Redo className="size-4" />
        </ToolbarButton>

        <div className="ml-auto" />

        <ToolbarButton
          onClick={() => {
            if (!editor) return;
            if (!markdownMode) {
              setMarkdownText(editor.getMarkdown());
              setMarkdownMode(true);
            } else {
              editor.commands.setContent(markdownText, { contentType: "markdown" });
              setMarkdownMode(false);
            }
          }}
          active={markdownMode}
          disabled={!editor}
          title={markdownMode ? "Switch to editor" : "Switch to Markdown"}
        >
          <span className="text-xs leading-none font-semibold">MD</span>
        </ToolbarButton>
      </div>

      {/* Editor area */}
      {markdownMode ? (
        <textarea
          className="w-full resize-none bg-transparent px-3 py-2.5 font-mono text-sm focus:outline-none"
          style={{ minHeight }}
          value={markdownText}
          onChange={(e) => {
            setMarkdownText(e.target.value);
            // Update CMS JSON from markdown so the form stays in sync
            if (editor) {
              editor.commands.setContent(e.target.value, { contentType: "markdown" });
            }
          }}
        />
      ) : editor ? (
        <EditorContent editor={editor} />
      ) : (
        <StaticEditorContent
          value={cmsJson}
          className="tiptap prose prose-sm max-w-none text-base"
          style={{ minHeight, padding: "0.625rem 0.75rem" }}
        />
      )}

      <ImageBrowseDialog
        open={imageBrowseOpen}
        onOpenChange={setImageBrowseOpen}
        onSelect={(asset) => {
          editor
            ?.chain()
            .focus()
            .setImage({ src: asset.url, alt: asset.alt ?? "" })
            .run();
        }}
      />

      <LinkDialog
        open={linkDialogOpen}
        onOpenChange={setLinkDialogOpen}
        linkType={linkType}
        onLinkTypeChange={setLinkType}
        linkUrl={linkUrl}
        onLinkUrlChange={setLinkUrl}
        linkOptions={linkOptions}
        isEditing={!!editor?.isActive("link")}
        onApply={() => {
          if (linkUrl) {
            const isExternal = linkUrl.startsWith("http://") || linkUrl.startsWith("https://");
            editor
              ?.chain()
              .focus()
              .setLink({ href: linkUrl, target: isExternal ? "_blank" : null })
              .run();
          }
          setLinkDialogOpen(false);
        }}
        onRemove={() => {
          editor?.chain().focus().unsetLink().run();
          setLinkDialogOpen(false);
        }}
      />
    </div>
  );
}
