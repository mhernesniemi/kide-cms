export {
  configureCmsRuntime,
  resetCmsRuntime,
  getCmsRuntime,
  getDb,
  closeDb,
  getStorage,
  getEmail,
  readEnv,
  trackTask,
  flushTasks,
  runWithRequestScope,
} from "./runtime";
export type { CmsRuntimeConfig, CmsStorageAdapter, CmsEmailAdapter, RequestScope } from "./runtime";

export { initSchema, getSchema, resetSchema } from "./schema";
export { getDialect, isPostgres } from "./dialect";
export { presets, standardBlocks } from "./presets";

export {
  FIELD_MODEL,
  CONTENT_AST_SCHEMA,
  describeField,
  describeBlockTypes,
  describeCollection,
  describeModel,
} from "./field-model";
export type { FieldModelEntry } from "./field-model";

export { validateDocument, validateTranslations, importDocuments, renderModelMarkdown } from "./migrate";
export type { ValidationIssue, ValidationResult, ImportItem, ImportReport } from "./migrate";

export type { DocumentRouteOptions } from "./document-route";

export {
  fields,
  defineCollection,
  defineConfig,
  documentRoute,
  withSite,
  getCollectionMap,
  getDefaultLocale,
  getTranslatableFieldNames,
  isStructuralField,
  getCollectionLabel,
  getLabelField,
  hasRole,
  resolveCollaboration,
  isApprover,
} from "./define";
export {
  customAuth,
  enforcedSsoProvider,
  enforcedSsoProviders,
  getSsoProvider,
  mfaRequiredFor,
  resolveAdminAuth,
} from "./auth-config";
export type { ResolvedAdminAuthConfig } from "./auth-config";
export type {
  CMSConfig,
  CollaborationConfig,
  DatabaseConfig,
  DatabaseDialect,
  CollaborationCollection,
  ResolvedCollaboration,
  CollectionConfig,
  CollectionFieldMap,
  FieldConfig,
  TextFieldConfig,
  SlugFieldConfig,
  EmailFieldConfig,
  NumberFieldConfig,
  BooleanFieldConfig,
  DateFieldConfig,
  SelectFieldConfig,
  RichTextFieldConfig,
  ContentFieldConfig,
  ImageFieldConfig,
  RelationFieldConfig,
  ArrayFieldConfig,
  JsonFieldConfig,
  BlocksFieldConfig,
  RichTextNode,
  RichTextDocument,
  ContentNode,
  ContentBlockNode,
  ContentDocument,
  CollectionLabels,
  LocaleConfig,
  AdminConfig,
  IntegrationsConfig,
  TaskHandler,
  TaskScheduleConfig,
  AdminAuthConfig,
  AdminAuthMfaConfig,
  AdminAuthPasswordConfig,
  AdminAuthSsoProviderConfig,
  AdminCustomAuthProvider,
  ColorOption,
  ImagePreset,
  ImagesConfig,
  AdminNavItem,
  SearchableConfig,
  WebhookConfig,
  WebhookEvent,
  WebhookContext,
  AdminFieldComponent,
  CollectionAdminConfig,
  FieldCondition,
  SeedDocument,
  CollectionViewConfig,
  AccessContext,
  AccessRule,
  CollectionAccess,
  HookContext,
  CollectionHooks,
  WithSiteOptions,
} from "./define";

export { createCms, FieldError } from "./api";
export { translatableHash } from "./api";
export type { FindOptions, LocaleState, WhereOperators } from "./api";

export { enqueueTask, drainTasks, tickSchedules, pruneTasks } from "./tasks";
export { peekRateLimit, hitRateLimit, recordRateLimit, clearRateLimit, pruneRateLimits } from "./rate-limit";
export type { RateLimitResult, RateLimitOptions } from "./rate-limit";
export type { EnqueueTaskOptions, DrainResult } from "./tasks";

/** What a project view's `load` and actions receive (src/cms/views/<name>.server.ts). */
export type CustomViewContext = {
  user: { id: string; email: string; name: string; role: string; [key: string]: unknown };
  request: Request;
  url: URL;
};

/** An action's outcome, shown as a toast; a thrown error shows a generic one and is logged. */
export type CustomViewActionResult = void | { message?: string; error?: string };

/** The exports of src/cms/views/<name>.server.ts. All optional. */
export type CustomViewServer = {
  /** Sidebar label. Defaults to the file name, humanized. */
  label: string;
  /** Lucide icon name for the sidebar. */
  icon: string;
  /** Roles that may open the view and run its actions. Defaults to ["admin"]. */
  roles: string[];
  /** Sidebar group: a built-in one (Content, Library, Team), a collection's, or a new one. Defaults to "Custom". */
  group: string;
  /** Sort order within the sidebar group. */
  weight: number;
  /** Props for the component; must be JSON-serializable. */
  load: (context: CustomViewContext) => Promise<Record<string, unknown>> | Record<string, unknown>;
  /** Run by `<form method="post" action="?/name">`, then the view reloads. */
  actions: Record<
    string,
    (context: CustomViewContext & { form: FormData }) => Promise<CustomViewActionResult> | CustomViewActionResult
  >;
};

export type CustomFieldProps = {
  name: string;
  field: import("./define").FieldConfig;
  value: string;
  readOnly: boolean;
};

export {
  hashPassword,
  verifyPassword,
  hashToken,
  MIN_PASSWORD_LENGTH,
  createSession,
  validateSession,
  destroySession,
  createInvite,
  validateInvite,
  consumeInvite,
  createPasswordReset,
  validatePasswordReset,
  consumePasswordReset,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  clearSessionCookie,
} from "./auth";
export {
  ADMIN_AUTH_BASE_PATH,
  applySsoRoleMapping,
  auditActor,
  buildAdminAuthOptions,
  deleteUserAuthData,
  extensionAuthEndpoints,
  getAccountSecurity,
  getAdminAuth,
  getSessionUser,
  getSsoDenial,
  hasCredentialPassword,
  listSignInMethods,
  loadAuthUser,
  markSsoVerified,
  migrateLegacyAuth,
  passwordResetDelivery,
  registerAuthConfig,
  resetAuthEngine,
  resolveAdminSession,
  revokeUserSessions,
  setCredentialPassword,
} from "./auth-engine";
export type { AccountSecurity, AdminSession, AuthEndpointRule, SessionUser, SsoDenial } from "./auth-engine";

export { assets, folders, FolderMoveError, stripMissingAssetImages } from "./assets";
export type { AssetRecord, FolderRecord } from "./assets";
export { AssetInUseError, countAssetUsage, findAssetUsage } from "./asset-usage";
export type { AssetUsageRef, AssetUsageResult } from "./asset-usage";

export { parseBlocks, parseList, cacheTags } from "./content";
export { renderRichText, createRichTextFromPlainText, richTextToPlainText, htmlToRichText } from "./richtext";
export { resolveBlocks, resolveContent } from "./render-data";
export type { PrepareBlock, RenderBlock, RenderSegment } from "./render-data";
export {
  SHARED_BLOCK_TYPE,
  SHARED_SECTIONS_COLLECTION,
  extractSharedSectionRefsFromBlocks,
  extractSharedSectionRefsFromContent,
  extractSharedSectionRefsFromDocument,
  getSharedBlockTypes,
  getSharedSectionCacheTags,
  getSharedSectionTagsFromBlocks,
  isSharedBlockReference,
  type SharedBlockReference,
  type SharedSectionOption,
} from "./shared-sections";
export {
  cloneValue,
  decodeEntities,
  slugify,
  escapeHtml,
  safeUrl,
  resolveLinkUrl,
  serializeFieldValue,
  contentSegments,
  contentBlocks,
  contentToPlainText,
} from "./values";
export type { StoredLink } from "./values";
export type { ContentSegment } from "./values";
export { cmsImageUrl, cmsSrcset, transformImage, DEFAULT_PRESETS, resolveImagePreset } from "./image";
export type { CropOptions, TransformOptions } from "./image";

export {
  initDateFormat,
  formatDate,
  getDateSettings,
  languageName,
  resolveAdminRoute,
  humanize,
  formatFieldValue,
  formatPagePath,
  getPageHref,
  getListColumns,
  getFieldGroups,
  getFieldSets,
} from "./admin";
export type { AdminRoute } from "./admin";

export { acquireLock, releaseLock } from "./locks";

export {
  readLimitedFormData,
  readLimitedText,
  publicOrigin,
  isPublicUploadPath,
  headerMatchesType,
  PayloadTooLargeError,
} from "./http";

export { recordAudit, logAudit, pruneAuditLog, auditRequestMeta, tokenReference } from "./audit";
export type { AuditEvent, AuditActor } from "./audit";
export {
  collaboration,
  OPEN_REVIEW_STATES,
  removeCollaborationFor,
  REVIEW_STATES,
  isReviewState,
} from "./collaboration";
export type { ReviewState, CollaborationState, CommentRecord, ActivityRecord } from "./collaboration";

export {
  search,
  indexDocument,
  removeDocument,
  reindexAll,
  ensureSearchSchema,
  isCollectionSearchable,
} from "./search";
export type { SearchResult, SearchOptions, SearchSort } from "./search";

export { isAiEnabled, getAiModel, streamAltText, streamSeoDescription, streamTranslation } from "./ai";

export { generate } from "./generator";
export { seedDatabase } from "./seed";
export { createAdminUser } from "./create-admin";
