export type CollectionLabels = {
  singular: string;
  plural: string;
};

export type LocaleConfig = {
  default: string;
  supported: string[];
};

export type AdminFieldComponent = {
  component?: string;
  placeholder?: string;
  /** `taxonomy-select`: slug of the `taxonomies` document whose terms are offered (falls back to `placeholder`). */
  taxonomy?: string;
  position?: "content" | "sidebar";
  rows?: number;
  help?: string;
  hidden?: boolean;
  /**
   * Titled section in the edit form: consecutive fields sharing a group render
   * inside one framed panel. The object form makes the panel collapsible —
   * `collapsible: true` starts open, `"collapsed"` starts closed. Fields in
   * the same run may mix forms; the first collapsible declaration wins.
   */
  group?: string | { label: string; collapsible?: boolean | "collapsed" };
  /** Per-field colour palette for `fields.color()`; overrides the global `admin.colors`. */
  colors?: ColorOption[];
};

export type FieldCondition = {
  field: string;
  value: string | string[] | boolean;
};

type BaseFieldConfig<TType extends string, TValue = unknown> = {
  type: TType;
  label?: string;
  description?: string;
  required?: boolean;
  defaultValue?: TValue;
  unique?: boolean;
  translatable?: boolean;
  condition?: FieldCondition;
  admin?: AdminFieldComponent;
  access?: {
    read?: (context: {
      user?: { id: string; role?: string; email?: string } | null;
      doc?: Record<string, unknown> | null;
      operation: string;
      collection: string;
    }) => boolean | Promise<boolean>;
    update?: (context: {
      user?: { id: string; role?: string; email?: string } | null;
      doc?: Record<string, unknown> | null;
      operation: string;
      collection: string;
    }) => boolean | Promise<boolean>;
  };
};

export type TextFieldConfig = BaseFieldConfig<"text", string> & {
  maxLength?: number;
};

export type SlugFieldConfig = BaseFieldConfig<"slug", string> & {
  from?: string;
};

export type EmailFieldConfig = BaseFieldConfig<"email", string>;
export type NumberFieldConfig = BaseFieldConfig<"number", number>;
export type BooleanFieldConfig = BaseFieldConfig<"boolean", boolean>;
export type DateFieldConfig = BaseFieldConfig<"date", string>;

export type SelectFieldConfig = BaseFieldConfig<"select", string> & {
  options: string[];
};

export type RichTextNode = {
  type: string;
  value?: string;
  level?: number;
  children?: RichTextNode[];
  [key: string]: unknown;
};

export type RichTextDocument = {
  type: "root";
  children: RichTextNode[];
};

export type RichTextFieldConfig = BaseFieldConfig<"richText", RichTextDocument>;
export type ImageFieldConfig = BaseFieldConfig<"image", string>;

/**
 * An embedded component block inside a `content` field. Shares the same shape as
 * a `blocks` entry but lives inline in the rich-text stream, identified by `blockType`.
 */
export type ContentBlockNode = {
  type: "block";
  blockType: string;
  fields: Record<string, unknown>;
  [key: string]: unknown;
};

export type ContentNode = RichTextNode | ContentBlockNode;

/**
 * Storage shape for a `content` field: a rich-text document whose children may
 * also include inline component blocks. Compatible with RichTextDocument — plain
 * rich-text renderers simply skip the `block` nodes.
 */
export type ContentDocument = {
  type: "root";
  children: ContentNode[];
};

export type ContentFieldConfig = BaseFieldConfig<"content", ContentDocument> & {
  /** Component block types that can be embedded inline, same shape as `blocks`. Omit for pure rich text. */
  blocks?: Record<string, Record<string, FieldConfig>>;
  /**
   * Show a button that expands the editor into a distraction-free fullscreen
   * overlay (hides the sidemenu and every other field). Defaults to true; set
   * `false` to hide the button.
   */
  fullscreen?: boolean;
};

export type RelationFieldConfig = BaseFieldConfig<"relation", string | string[]> & {
  collection: string;
  hasMany?: boolean;
  /** Maximum number of selected documents (hasMany only) — enforced on save and in the admin picker. */
  maxItems?: number;
};

export type ArrayFieldConfig = BaseFieldConfig<"array", unknown[]> & {
  of: FieldConfig;
  /** Maximum number of items — enforced on save. */
  maxItems?: number;
};

export type JsonFieldConfig = BaseFieldConfig<"json", unknown> & {
  /**
   * Typed repeater rows. When set together with `admin.component: "repeater"`,
   * the block editor renders each array item as these named sub-fields (text,
   * select, boolean, image, richText, …) instead of a flat string row. The
   * value is stored as an array of objects keyed by these field names.
   */
  itemFields?: Record<string, FieldConfig>;
  /** Maximum number of items when the value is an array (e.g. repeater rows) — enforced on save. */
  maxItems?: number;
};

export type BlocksFieldConfig = BaseFieldConfig<"blocks", Array<Record<string, unknown>>> & {
  types: Record<string, Record<string, FieldConfig>>;
  /** Allow this block field to insert shared section references. Defaults to true. */
  shared?: boolean;
};

export type FieldConfig =
  | TextFieldConfig
  | SlugFieldConfig
  | EmailFieldConfig
  | NumberFieldConfig
  | BooleanFieldConfig
  | DateFieldConfig
  | SelectFieldConfig
  | RichTextFieldConfig
  | ContentFieldConfig
  | ImageFieldConfig
  | RelationFieldConfig
  | ArrayFieldConfig
  | JsonFieldConfig
  | BlocksFieldConfig;

export type CollectionFieldMap = Record<string, FieldConfig>;
export type SeedDocument = Record<string, unknown>;

export type CollectionViewConfig = {
  list?: {
    columns?: string[];
    defaultSort?: { field: string; direction: "asc" | "desc" };
  };
};

export type CollectionAdminConfig = {
  /** Sidebar group label. Built-ins include Content, Library, and Team. */
  group?: string;
  /** Hide from the sidebar while keeping the collection available to APIs and relations. */
  sidebar?: boolean;
  /** Lucide icon name used in the sidebar. */
  icon?: string;
  /** Sort order inside the sidebar group. Lower values appear first. */
  weight?: number;
};

export type SearchableConfig = boolean | { fields: string[] };

export type CollectionConfig = {
  slug: string;
  labels: CollectionLabels;
  labelField?: string;
  /** URL prefix for public pages (`"blog"`), or one per locale (`{ en: "blogs", fi: "blogit" }`). */
  pathPrefix?: string | Record<string, string>;
  /** Relation field holding a document's parent page in the same collection; public paths then include the parents'
   * slugs (`/company/careers`). */
  parentField?: string;
  preview?: boolean | string;
  /** Whether documents may be picked as internal link targets in the admin.
   * Defaults to true for non-singleton collections with a `slug` field; set
   * false for slugged collections that have no public page of their own. */
  linkable?: boolean;
  timestamps?: boolean;
  drafts?: boolean;
  versions?: { max: number };
  auth?: boolean;
  singleton?: boolean;
  searchable?: SearchableConfig;
  access?: CollectionAccess;
  hooks?: CollectionHooks;
  fields: CollectionFieldMap;
  views?: CollectionViewConfig;
  admin?: CollectionAdminConfig;
};

export type AdminNavItem = {
  label: string;
  href: string;
  icon?: string;
  /** Sort order — lower values appear first (default: 0) */
  weight?: number;
  /** Sidebar group (default: "Custom") */
  group?: string;
};

export type WebhookEvent = "create" | "update" | "delete" | "publish" | "unpublish";

export type WebhookContext = {
  user?: { id: string; role?: string; email?: string } | null;
  event: WebhookEvent;
  collection: string;
  timestamp: string;
};

export type WebhookConfig = {
  /** Shown in logs, and used to route durable deliveries back to this config — must be unique. */
  name: string;
  /** URL to POST to */
  url: string;
  /** Events that trigger this webhook */
  events: WebhookEvent[];
  /** Restrict to specific collections (omit for all) */
  collections?: string[];
  /** HTTP method (default: POST) */
  method?: "POST" | "PUT" | "PATCH";
  /** Custom headers */
  headers?: Record<string, string>;
  /** Transform the payload (default: { event, collection, doc, user, timestamp }) */
  payload?: (doc: Record<string, unknown>, context: WebhookContext) => any;
};

/** Durable task handler. Throw to retry with backoff; return to complete. */
export type TaskHandler = (payload: unknown, context: { config: CMSConfig }) => void | Promise<void>;

export type TaskScheduleConfig = {
  /** Task type to enqueue — must have a handler in `integrations.tasks`. */
  task: string;
  /** Payload passed to the handler; also part of the schedule's identity. */
  payload?: unknown;
  /** Minimum minutes between runs, evaluated on each cron tick. */
  everyMinutes: number;
};

export type IntegrationsConfig = {
  /**
   * Handlers for durable background tasks (cms_outbox), keyed by task type.
   * Inbound webhooks arrive as `webhook.<provider>` tasks. Delivery is
   * at-least-once — handlers must tolerate re-runs.
   */
  tasks?: Record<string, TaskHandler>;
  /** Recurring tasks enqueued by the `/api/cms/cron/tasks` tick. */
  schedules?: TaskScheduleConfig[];
};

export type AdminUploadConfig = {
  /** Allowed MIME types (default: images, PDF, video) */
  allowedTypes?: string[];
  /** Max file size in bytes (default: 50 MB) */
  maxFileSize?: number;
};

export type AdminRateLimitConfig = {
  /** Max login attempts before blocking (default: 5) */
  maxAttempts?: number;
  /** Time window in milliseconds (default: 15 minutes) */
  windowMs?: number;
};

export type AdminAuthPasswordConfig = {
  /** Enable email/password sign-in. Default true. */
  enabled?: boolean;
  /** Enable the forgot-password email flow. Default true. */
  forgotPassword?: boolean;
};

export type AdminAuthMfaConfig = {
  /** Let password users enable an authenticator app (TOTP) with backup codes. Default false. */
  totp?: boolean;
  /** Let users register passkeys and sign in with them. Default false. */
  passkeys?: boolean;
  /**
   * Require password users to enroll TOTP before using the admin: `true` for everyone,
   * or a list of roles. SSO users are exempt — their identity provider enforces MFA.
   */
  require?: boolean | string[];
};

type AdminAuthSsoProviderBase = {
  /** Stable id used in URLs (`/api/cms/auth/sso/<id>/start`). Letters, digits, dashes. */
  id: string;
  /** Button label on the login screen, e.g. "Microsoft". Rendered as "Continue with <label>". */
  label: string;
  /** Defaults to env `KIDE_SSO_<ID>_CLIENT_ID` (id uppercased, dashes → underscores). */
  clientId?: string;
  /** Defaults to env `KIDE_SSO_<ID>_CLIENT_SECRET`. Prefer the env var over a literal. */
  clientSecret?: string;
  scopes?: string[];
  /**
   * Email domains this identity provider is authoritative for. Emails at these domains
   * are trusted for linking to existing Kide users even when the provider omits
   * `email_verified` (Entra does), and `"jit"` provisioning is limited to them.
   */
  allowedDomains?: string[];
  /**
   * "invite-only" (default): only users that already exist in Kide can sign in.
   * "jit": create a Kide user on first sign-in (requires `allowedDomains`).
   */
  provisioning?: "invite-only" | "jit";
  /** Role for users created by `"jit"` provisioning. Default "editor". */
  role?: string;
  /**
   * Users with an email at `allowedDomains` must sign in through this provider: password
   * sign-in and password reset are refused for them, and every session they hold lasts
   * only while the provider keeps vouching for them. Default true (when `allowedDomains`
   * is set). Keep a break-glass admin outside these domains (`pnpm cms:admin`).
   */
  enforce?: boolean;
  /**
   * Map ID-token claims to a Kide role, on every sign-in and every background re-check
   * (e.g. Entra app roles or groups). Return a role to set it, or null/undefined to leave
   * the current role unchanged.
   */
  mapRole?: (claims: Record<string, unknown>) => string | null | undefined;
};

export type AdminAuthSsoProviderConfig =
  | (AdminAuthSsoProviderBase & {
      /** Microsoft Entra ID, single tenant. */
      type: "microsoft";
      /** Directory (tenant) GUID. Multi-tenant endpoints are not supported. */
      tenantId: string;
    })
  | (AdminAuthSsoProviderBase & {
      /** Google Workspace / Google accounts. */
      type: "google";
      /** Restrict the Google account chooser to this Workspace domain (`hd`). */
      hostedDomain?: string;
    })
  | (AdminAuthSsoProviderBase & {
      /** Any OpenID Connect provider (Okta, Keycloak, Auth0, Authentik, Idura, …). */
      type: "oidc";
      /** Issuer URL; discovery is read from `<issuer>/.well-known/openid-configuration`. */
      issuer: string;
    });

export type AdminCustomAuthProvider = {
  kind: "custom";
  getSession: (request: Request) => Promise<Record<string, unknown> | null>;
  loginUrl?: string;
  logoutUrl?: string;
};

export type AdminAuthConfig = {
  /**
   * "local" (default) is Kide's built-in auth, powered by Better Auth: password,
   * forgot-password, SSO, TOTP and passkeys as configured below. A custom provider
   * replaces it entirely — Kide then only reads the session through `getSession`.
   */
  provider?: "local" | AdminCustomAuthProvider;
  password?: AdminAuthPasswordConfig;
  mfa?: AdminAuthMfaConfig;
  sso?: {
    providers?: AdminAuthSsoProviderConfig[];
    /**
     * How often an SSO user's standing is re-checked with their provider, in minutes
     * (default 60). The check refreshes the provider's token in the background; a provider
     * that refuses (user disabled or deleted) ends all of the user's sessions.
     */
    verifyEveryMinutes?: number;
  };
  /** Session lifetime in days. Default 30. */
  sessionDays?: number;
  /**
   * Escape hatch: adjust the generated Better Auth options (add plugins, providers, …).
   * Tables that added plugins need are picked up by `cms:generate` like any other.
   */
  betterAuth?: (options: Record<string, any>) => Record<string, any>;
};

/** A named colour offered by `fields.color()` pickers. */
export type ColorOption = { label: string; value: string };

export type AdminConfig = {
  /** BCP-47 locale for admin date/time display (e.g. "en-US", "en-GB", "fi-FI"). Default "en-GB". Edits within the last day show as relative time. */
  dateFormat?: string;
  /** IANA time zone for admin date/time display (e.g. "Europe/Helsinki"). Overrides the browser's zone. */
  timeZone?: string;
  /**
   * Overrides for how admin dates/times are rendered, merged over the defaults
   * (short month name + 2-digit hour/minute). Use e.g. `{ hour12: false }` for 24-hour time,
   * `{ second: "2-digit" }` to show seconds, or `{ hour: undefined, minute: undefined }` for date-only.
   */
  dateTimeFormat?: Intl.DateTimeFormatOptions;
  /**
   * Explicit render pattern; when set it wins over `dateFormat`/`dateTimeFormat`.
   * Tokens: `yyyy yy MM M dd d HH H hh h mm m ss s a`. Wrap literal text in single
   * quotes, e.g. `"d.M.yyyy 'klo' HH:mm"` → `1.7.2026 klo 14:30`. `timeZone` still applies.
   */
  dateTimePattern?: string;
  nav?: AdminNavItem[];
  /** "Edit this page" chip on public pages for logged-in editors (default: true). */
  editBar?: boolean;
  uploads?: AdminUploadConfig;
  rateLimit?: AdminRateLimitConfig;
  auth?: AdminAuthConfig;
  /** Webhooks fired on content events */
  webhooks?: WebhookConfig[];
  /** Predefined palette offered by every `fields.color()` picker. */
  colors?: ColorOption[];
};

export type ImagePreset = {
  /** Aspect ratio as "W/H" (e.g. "21/9"). Omit for width-only resizing (no crop). */
  aspect?: string;
  /** Candidate widths for srcset (should stay within the pipeline's allowed widths). */
  widths: number[];
  /** Output formats, most-preferred first. Defaults to ["avif", "webp"]. */
  formats?: Array<"webp" | "avif" | "jpeg" | "png">;
  /** Default `sizes` attribute for this rendition. */
  sizes?: string;
};

export type ImagesConfig = {
  /** Named renditions, merged over the built-in defaults in core/image.ts. */
  presets?: Record<string, ImagePreset>;
  /**
   * How public-page renditions are produced on the Cloudflare target.
   *
   * - `"worker"` (default): `/api/cms/img` URLs, resized in the Worker with the
   *   Images binding and cached at the edge. No setup — works in `astro dev`, on
   *   `*.workers.dev` and on custom domains alike.
   * - `"cdn-cgi"`: `/cdn-cgi/image` URLs handled entirely by Cloudflare's edge,
   *   never invoking the Worker. Requires a custom domain with Image
   *   Transformations enabled for the zone; `astro dev` still uses the Worker route.
   */
  cloudflare?: "worker" | "cdn-cgi";
};

// A collection opts into collaboration by appearing in `collections` — either as a
// bare slug, or as an object that overrides the group defaults for that collection.
export type CollaborationCollection = string | { slug: string; requireApproval?: boolean };

export type CollaborationConfig = {
  // Default publish gate for the listed collections. When true, publishing a
  // draft-enabled document is blocked until its review is "approved" (approvers
  // bypass). A per-collection entry can override this.
  requireApproval?: boolean;
  // User roles allowed to approve / request changes. Defaults to ["admin"].
  approverRoles?: string[];
  // Which collections get editorial collaboration (review workflow, assignee,
  // comments, activity). Presence in this list is the on switch — a collection
  // absent from it has no review UI, list columns, or gate.
  collections?: CollaborationCollection[];
};

export type ResolvedCollaboration = { enabled: boolean; requireApproval: boolean };

// Resolve collaboration settings for a single collection: whether it's enabled,
// and whether publishing requires approval (per-collection override → group default).
export const resolveCollaboration = (config: CMSConfig, collectionSlug: string): ResolvedCollaboration => {
  const collab = config.collaboration;
  const entry = collab?.collections?.find((c) => (typeof c === "string" ? c : c.slug) === collectionSlug);
  if (!entry) return { enabled: false, requireApproval: false };
  const override = typeof entry === "object" ? entry.requireApproval : undefined;
  return { enabled: true, requireApproval: override ?? collab?.requireApproval ?? false };
};

// Whether a user role can approve content (approve / request changes) and bypass
// the publish gate. Defaults to admins only.
export const isApprover = (config: CMSConfig, role: string | null | undefined): boolean => {
  const roles = config.collaboration?.approverRoles ?? ["admin"];
  return !!role && roles.includes(role);
};

export type DatabaseDialect = "sqlite" | "postgres";

export type DatabaseConfig = {
  /**
   * SQL dialect the schema is generated for. `sqlite` (default) covers local SQLite and
   * Cloudflare D1; `postgres` needs the Node Postgres adapter in `src/cms/adapters/db.ts`.
   */
  dialect?: DatabaseDialect;
};

export type CMSConfig = {
  database?: DatabaseConfig;
  locales?: LocaleConfig;
  admin?: AdminConfig;
  images?: ImagesConfig;
  integrations?: IntegrationsConfig;
  collaboration?: CollaborationConfig;
  collections: CollectionConfig[];
};

export type AccessContext = {
  user?: {
    id: string;
    role?: string;
    email?: string;
    [key: string]: unknown;
  } | null;
  doc?: Record<string, unknown> | null;
  operation: string;
  collection: string;
};

export type AccessRule = (context: AccessContext) => boolean | Promise<boolean>;

export type CollectionAccess = Partial<
  Record<"read" | "create" | "update" | "delete" | "publish" | "schedule", AccessRule>
>;

export const hasRole =
  (...roles: string[]): AccessRule =>
  ({ user }) =>
    !!user?.role && roles.includes(user.role);

export type HookContext = {
  user?: AccessContext["user"];
  operation: string;
  collection: string;
  timestamp: string;
  cache?: {
    invalidate: (opts: { tags: string[] }) => void;
  };
};

export type CollectionHooks = {
  beforeCreate?: (
    data: Record<string, unknown>,
    context: HookContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  afterCreate?: (doc: Record<string, unknown>, context: HookContext) => void | Promise<void>;
  beforeUpdate?: (
    data: Record<string, unknown>,
    existing: Record<string, unknown>,
    context: HookContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  afterUpdate?: (doc: Record<string, unknown>, context: HookContext) => void | Promise<void>;
  /** Runs on `upsertTranslation`, which writes translatable fields directly and does not
   * go through `beforeCreate`/`beforeUpdate` — validate/transform translated field values here. */
  beforeUpsertTranslation?: (
    data: Record<string, unknown>,
    locale: string,
    existing: Record<string, unknown>,
    context: HookContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  beforeDelete?: (doc: Record<string, unknown>, context: HookContext) => void | Promise<void>;
  afterDelete?: (doc: Record<string, unknown>, context: HookContext) => void | Promise<void>;
  beforePublish?: (
    doc: Record<string, unknown>,
    context: HookContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  afterPublish?: (doc: Record<string, unknown>, context: HookContext) => void | Promise<void>;
  beforeUnpublish?: (
    doc: Record<string, unknown>,
    context: HookContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  afterUnpublish?: (doc: Record<string, unknown>, context: HookContext) => void | Promise<void>;
  beforeSchedule?: (
    doc: Record<string, unknown>,
    context: HookContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  afterSchedule?: (doc: Record<string, unknown>, context: HookContext) => void | Promise<void>;
};

const createField = <T extends FieldConfig>(type: T["type"], options?: Omit<T, "type">): T =>
  ({ type, ...(options ?? {}) }) as T;

export const fields = {
  text: (options?: Omit<TextFieldConfig, "type">) => createField<TextFieldConfig>("text", options),
  slug: (options?: Omit<SlugFieldConfig, "type">) =>
    // Slugs default to unique: true since they're almost always used as URL identifiers.
    // Pass `unique: false` explicitly to opt out.
    createField<SlugFieldConfig>("slug", { unique: true, ...(options ?? {}) }),
  email: (options?: Omit<EmailFieldConfig, "type">) => createField<EmailFieldConfig>("email", options),
  number: (options?: Omit<NumberFieldConfig, "type">) => createField<NumberFieldConfig>("number", options),
  boolean: (options?: Omit<BooleanFieldConfig, "type">) => createField<BooleanFieldConfig>("boolean", options),
  date: (options?: Omit<DateFieldConfig, "type">) => createField<DateFieldConfig>("date", options),
  select: (options: Omit<SelectFieldConfig, "type">) => createField<SelectFieldConfig>("select", options),
  richText: (options?: Omit<RichTextFieldConfig, "type">) => createField<RichTextFieldConfig>("richText", options),
  content: (options?: Omit<ContentFieldConfig, "type">) => createField<ContentFieldConfig>("content", options),
  image: (options?: Omit<ImageFieldConfig, "type">) => createField<ImageFieldConfig>("image", options),
  /**
   * A palette colour picker. Stored as a hex text string ('' = inherit). Editors choose
   * from `admin.colors` in cms.config.ts, or a per-field `colors` palette passed here.
   */
  color: (options?: Omit<TextFieldConfig, "type"> & { colors?: ColorOption[] }) => {
    const { colors, ...rest } = options ?? {};
    return createField<TextFieldConfig>("text", {
      ...rest,
      admin: { ...(rest.admin ?? {}), component: "color", ...(colors ? { colors } : {}) },
    });
  },
  /** A structured link control. Stored as JSON { type, url, label, newTab }. */
  link: (options?: Omit<JsonFieldConfig, "type">) =>
    createField<JsonFieldConfig>("json", {
      ...(options ?? {}),
      admin: { ...(options?.admin ?? {}), component: "link" },
    }),
  /**
   * Term picker over a `taxonomies` document. Stores the term slug, or an array of slugs
   * with `hasMany`. Mark it `translatable` when terms differ per locale.
   */
  taxonomy: (
    options: { taxonomy: string; hasMany?: boolean } & Omit<TextFieldConfig, "type" | "defaultValue">,
  ): TextFieldConfig | JsonFieldConfig => {
    const { taxonomy, hasMany, ...rest } = options;
    const admin = {
      ...(rest.admin ?? {}),
      component: "taxonomy-select",
      taxonomy,
      placeholder: rest.admin?.placeholder ?? taxonomy,
    };
    return hasMany
      ? createField<JsonFieldConfig>("json", { ...(rest as Omit<JsonFieldConfig, "type">), admin })
      : createField<TextFieldConfig>("text", { ...rest, admin });
  },
  relation: (options: Omit<RelationFieldConfig, "type">) => createField<RelationFieldConfig>("relation", options),
  array: (options: Omit<ArrayFieldConfig, "type">) => createField<ArrayFieldConfig>("array", options),
  json: (options?: Omit<JsonFieldConfig, "type">) => createField<JsonFieldConfig>("json", options),
  blocks: (options: Omit<BlocksFieldConfig, "type">) => createField<BlocksFieldConfig>("blocks", options),
};

export const defineCollection = (collection: CollectionConfig): CollectionConfig => collection;
export const defineConfig = (config: CMSConfig): CMSConfig => config;

export type WithSiteOptions = {
  /** Field name added to the collection. Defaults to "site". */
  field?: string;
  /** Site collection slug. Defaults to "sites". */
  collection?: string;
  /** Whether every document must choose a site. Defaults to true. */
  required?: boolean;
  /** Override admin options for the injected relation field. */
  admin?: AdminFieldComponent;
};

export const withSite = (collection: CollectionConfig, options: WithSiteOptions = {}): CollectionConfig => {
  const fieldName = options.field ?? "site";

  if (collection.fields[fieldName]) {
    throw new Error(`withSite() cannot add "${fieldName}" to "${collection.slug}" because that field already exists.`);
  }

  return {
    ...collection,
    fields: {
      [fieldName]: fields.relation({
        collection: options.collection ?? "sites",
        required: options.required ?? true,
        admin: { position: "sidebar", ...(options.admin ?? {}) },
      }),
      ...collection.fields,
    },
  };
};

export const assertParentFields = (config: CMSConfig) => {
  for (const { slug, parentField, fields } of config.collections) {
    if (!parentField) continue;
    const field = fields[parentField];
    if (field?.type !== "relation" || field.hasMany || field.collection !== slug) {
      throw new Error(`parentField "${parentField}" of "${slug}" must be a single relation to "${slug}".`);
    }
  }
};

export const getCollectionMap = (config: CMSConfig) =>
  Object.fromEntries(config.collections.map((collection) => [collection.slug, collection]));

export const getDefaultLocale = (config: CMSConfig) => config.locales?.default ?? null;

/**
 * Public path of a document: `/<locale>/<prefix>/<slug>`. The default locale has no locale
 * segment, the prefix can differ per locale, and a prefix-less `home` slug is the site root.
 */
export const documentRoute = (
  collection: Pick<CollectionConfig, "pathPrefix">,
  doc: Record<string, unknown>,
  locale?: string | null,
  defaultLocale?: string | null,
): string => {
  const { pathPrefix } = collection;
  const raw =
    typeof pathPrefix === "string"
      ? pathPrefix
      : pathPrefix
        ? (pathPrefix[locale ?? ""] ?? pathPrefix[defaultLocale ?? ""] ?? "")
        : "";
  const prefix = raw.replace(/^\/+|\/+$/g, "");
  const slug = String(doc.slug ?? "");
  const localeSegment = locale && locale !== defaultLocale ? `/${locale}` : "";
  const path = prefix ? `/${prefix}/${slug}` : slug === "home" ? "" : `/${slug}`;
  return `${localeSegment}${path}` || "/";
};

export const getTranslatableFieldNames = (collection: CollectionConfig) =>
  Object.entries(collection.fields)
    .filter(([, field]) => field.translatable)
    .map(([name]) => name);

export const isStructuralField = (field: FieldConfig) =>
  ["number", "boolean", "relation", "image", "date"].includes(field.type);

export const getCollectionLabel = (collection: CollectionConfig) => collection.labels.plural;

export const getLabelField = (collection: CollectionConfig): string => {
  if (collection.labelField && collection.labelField in collection.fields) return collection.labelField;
  if ("title" in collection.fields) return "title";
  if ("name" in collection.fields) return "name";
  const firstTextField = Object.entries(collection.fields).find(([, field]) => field.type === "text");
  return firstTextField ? firstTextField[0] : Object.keys(collection.fields)[0];
};
