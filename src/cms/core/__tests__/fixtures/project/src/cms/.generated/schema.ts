// auto-generated — do not edit
import { sqliteTable, text, integer, real, unique, index, primaryKey } from "drizzle-orm/sqlite-core";

export const cmsUsers = sqliteTable(
  "cms_users",
  {
    _id: text("_id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    role: text("role").default("editor"),
    password: text("password"),
    _authEmailVerified: integer("_auth_email_verified", { mode: "boolean" }).default(false),
    _authImage: text("_auth_image"),
    _authTwoFactorEnabled: integer("_auth_two_factor_enabled", { mode: "boolean" }).default(false),
    _createdAt: text("_created_at").notNull(),
    _updatedAt: text("_updated_at").notNull(),
  },
  (table) => ({
    updatedIdx: index("cms_users_updated_idx").on(table._updatedAt),
  }),
);

export const cmsAuthors = sqliteTable(
  "cms_authors",
  {
    _id: text("_id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    slug: text("slug").unique(),
    title: text("title"),
    avatar: text("avatar"),
    status: text("status"),
    _sourceLocale: text("_source_locale").notNull().default("en"),
    _createdAt: text("_created_at").notNull(),
    _updatedAt: text("_updated_at").notNull(),
  },
  (table) => ({
    updatedIdx: index("cms_authors_updated_idx").on(table._updatedAt),
  }),
);

export const cmsAuthorsTranslations = sqliteTable(
  "cms_authors_translations",
  {
    _id: text("_id").primaryKey(),
    _entityId: text("_entity_id")
      .notNull()
      .references(() => cmsAuthors._id, { onDelete: "cascade" }),
    _languageCode: text("_language_code").notNull(),
    _updatedAt: text("_updated_at"),
    _sourceHash: text("_source_hash"),
    description: text("description"),
  },
  (table) => ({
    uniqueLocale: unique().on(table._entityId, table._languageCode),
  }),
);

export const cmsPosts = sqliteTable(
  "cms_posts",
  {
    _id: text("_id").primaryKey(),
    title: text("title").notNull(),
    slug: text("slug").unique(),
    excerpt: text("excerpt"),
    image: text("image"),
    body: text("body"),
    category: text("category"),
    author: text("author"),
    seoDescription: text("seo_description"),
    listed: integer("listed", { mode: "boolean" }).default(false),
    readingTime: integer("reading_time"),
    _sourceLocale: text("_source_locale").notNull().default("en"),
    _status: text("_status").notNull().default("draft"),
    _publishedAt: text("_published_at"),
    _publishAt: text("_publish_at"),
    _unpublishAt: text("_unpublish_at"),
    _published: text("_published"),
    _createdAt: text("_created_at").notNull(),
    _updatedAt: text("_updated_at").notNull(),
  },
  (table) => ({
    publishIdx: index("cms_posts_publish_idx").on(table._status, table._publishAt),
    unpublishIdx: index("cms_posts_unpublish_idx").on(table._status, table._unpublishAt),
    pendingIdx: index("cms_posts_pending_idx").on(table._published),
    updatedIdx: index("cms_posts_updated_idx").on(table._updatedAt),
  }),
);

export const cmsPostsTranslations = sqliteTable(
  "cms_posts_translations",
  {
    _id: text("_id").primaryKey(),
    _entityId: text("_entity_id")
      .notNull()
      .references(() => cmsPosts._id, { onDelete: "cascade" }),
    _languageCode: text("_language_code").notNull(),
    _status: text("_status").notNull().default("published"),
    _published: text("_published"),
    _updatedAt: text("_updated_at"),
    _sourceHash: text("_source_hash"),
    title: text("title"),
    slug: text("slug"),
    excerpt: text("excerpt"),
    body: text("body"),
    seoDescription: text("seo_description"),
    listed: integer("listed", { mode: "boolean" }),
  },
  (table) => ({
    uniqueLocale: unique().on(table._entityId, table._languageCode),
  }),
);

export const cmsPostsVersions = sqliteTable("cms_posts_versions", {
  _id: text("_id").primaryKey(),
  _docId: text("_doc_id")
    .notNull()
    .references(() => cmsPosts._id, { onDelete: "cascade" }),
  _version: integer("_version").notNull(),
  _snapshot: text("_snapshot").notNull(),
  _createdAt: text("_created_at").notNull(),
});

export const cmsPages = sqliteTable(
  "cms_pages",
  {
    _id: text("_id").primaryKey(),
    title: text("title").notNull(),
    slug: text("slug").unique(),
    summary: text("summary"),
    image: text("image"),
    relatedPosts: text("related_posts"),
    parent: text("parent"),
    seoDescription: text("seo_description"),
    blocks: text("blocks"),
    _sourceLocale: text("_source_locale").notNull().default("en"),
    _status: text("_status").notNull().default("draft"),
    _publishedAt: text("_published_at"),
    _publishAt: text("_publish_at"),
    _unpublishAt: text("_unpublish_at"),
    _published: text("_published"),
    _createdAt: text("_created_at").notNull(),
    _updatedAt: text("_updated_at").notNull(),
  },
  (table) => ({
    publishIdx: index("cms_pages_publish_idx").on(table._status, table._publishAt),
    unpublishIdx: index("cms_pages_unpublish_idx").on(table._status, table._unpublishAt),
    pendingIdx: index("cms_pages_pending_idx").on(table._published),
    updatedIdx: index("cms_pages_updated_idx").on(table._updatedAt),
  }),
);

export const cmsPagesTranslations = sqliteTable(
  "cms_pages_translations",
  {
    _id: text("_id").primaryKey(),
    _entityId: text("_entity_id")
      .notNull()
      .references(() => cmsPages._id, { onDelete: "cascade" }),
    _languageCode: text("_language_code").notNull(),
    _status: text("_status").notNull().default("published"),
    _published: text("_published"),
    _updatedAt: text("_updated_at"),
    _sourceHash: text("_source_hash"),
    title: text("title"),
    slug: text("slug"),
    summary: text("summary"),
    seoDescription: text("seo_description"),
    blocks: text("blocks"),
  },
  (table) => ({
    uniqueLocale: unique().on(table._entityId, table._languageCode),
  }),
);

export const cmsPagesVersions = sqliteTable("cms_pages_versions", {
  _id: text("_id").primaryKey(),
  _docId: text("_doc_id")
    .notNull()
    .references(() => cmsPages._id, { onDelete: "cascade" }),
  _version: integer("_version").notNull(),
  _snapshot: text("_snapshot").notNull(),
  _createdAt: text("_created_at").notNull(),
});

export const cmsAssets = sqliteTable(
  "cms_assets",
  {
    _id: text("_id").primaryKey(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    width: integer("width"),
    height: integer("height"),
    focalX: real("focal_x"),
    focalY: real("focal_y"),
    alt: text("alt"),
    folder: text("folder"),
    storagePath: text("storage_path").notNull(),
    hash: text("hash"),
    _createdAt: text("_created_at").notNull(),
  },
  (table) => ({
    storagePathIdx: index("cms_assets_storage_path_idx").on(table.storagePath),
    hashIdx: index("cms_assets_hash_idx").on(table.hash),
    folderIdx: index("cms_assets_folder_idx").on(table.folder),
  }),
);

export const cmsAssetFolders = sqliteTable("cms_asset_folders", {
  _id: text("_id").primaryKey(),
  name: text("name").notNull(),
  parent: text("parent"),
  _createdAt: text("_created_at").notNull(),
});

export const cmsLocks = sqliteTable(
  "cms_locks",
  {
    _id: text("_id").primaryKey(),
    collection: text("collection").notNull(),
    documentId: text("document_id").notNull(),
    userId: text("user_id").notNull(),
    userEmail: text("user_email").notNull(),
    lockedAt: text("locked_at").notNull(),
  },
  (table) => ({
    docIdx: index("cms_locks_doc_idx").on(table.collection, table.documentId),
  }),
);

export const cmsSessions = sqliteTable("cms_sessions", {
  _id: text("_id").primaryKey(),
  userId: text("user_id").notNull(),
  expiresAt: text("expires_at").notNull(),
});

export const cmsPasswordResets = sqliteTable("cms_password_resets", {
  _id: text("_id").primaryKey(),
  userId: text("user_id").notNull(),
  token: text("token").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
});

export const cmsInvites = sqliteTable("cms_invites", {
  _id: text("_id").primaryKey(),
  userId: text("user_id").notNull(),
  token: text("token").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
});

export const cmsRateLimits = sqliteTable(
  "cms_rate_limits",
  {
    _id: text("_id").primaryKey(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => ({
    expiryIdx: index("cms_rate_limits_expiry_idx").on(table.expiresAt),
  }),
);

export const cmsAuditLog = sqliteTable(
  "cms_audit_log",
  {
    _id: text("_id").primaryKey(),
    timestamp: integer("timestamp").notNull(),
    actorId: text("actor_id"),
    actorEmail: text("actor_email"),
    actorRole: text("actor_role"),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceCollection: text("resource_collection"),
    resourceId: text("resource_id"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
  },
  (table) => ({
    timestampIdx: index("cms_audit_timestamp_idx").on(table.timestamp),
    actorIdx: index("cms_audit_actor_idx").on(table.actorId),
    resourceIdx: index("cms_audit_resource_idx").on(table.resourceType, table.resourceCollection, table.resourceId),
  }),
);

export const cmsOutbox = sqliteTable(
  "cms_outbox",
  {
    _id: text("_id").primaryKey(),
    type: text("type").notNull(),
    payload: text("payload"),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    dedupeKey: text("dedupe_key"),
    lastError: text("last_error"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => ({
    dueIdx: index("cms_outbox_due_idx").on(table.status, table.nextAttemptAt),
    dedupeIdx: index("cms_outbox_dedupe_idx").on(table.dedupeKey),
  }),
);

export const cmsCollaboration = sqliteTable(
  "cms_collaboration",
  {
    collection: text("collection").notNull(),
    documentId: text("document_id").notNull(),
    reviewState: text("review_state").notNull(),
    editor: text("editor"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.collection, table.documentId] }),
    editorIdx: index("cms_collaboration_editor_idx").on(table.editor),
    reviewStateIdx: index("cms_collaboration_review_state_idx").on(table.reviewState),
  }),
);

export const cmsComments = sqliteTable(
  "cms_comments",
  {
    _id: text("_id").primaryKey(),
    collection: text("collection").notNull(),
    documentId: text("document_id").notNull(),
    field: text("field"),
    body: text("body").notNull(),
    authorId: text("author_id"),
    authorEmail: text("author_email"),
    resolved: integer("resolved", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    editedAt: text("edited_at"),
  },
  (table) => ({
    docIdx: index("cms_comments_doc_idx").on(table.collection, table.documentId),
  }),
);

export const cmsAuthSessions = sqliteTable(
  "cms_auth_sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: text("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    userIdIdx: index("cms_auth_sessions_user_id_idx").on(table.userId),
  }),
);

export const cmsAuthAccounts = sqliteTable(
  "cms_auth_accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: text("access_token_expires_at"),
    refreshTokenExpiresAt: text("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    userIdIdx: index("cms_auth_accounts_user_id_idx").on(table.userId),
  }),
);

export const cmsAuthVerifications = sqliteTable(
  "cms_auth_verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    identifierIdx: index("cms_auth_verifications_identifier_idx").on(table.identifier),
  }),
);

export const cmsAuthTwoFactors = sqliteTable(
  "cms_auth_two_factors",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id").notNull(),
    verified: integer("verified", { mode: "boolean" }).default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: text("locked_until"),
  },
  (table) => ({
    secretIdx: index("cms_auth_two_factors_secret_idx").on(table.secret),
    userIdIdx: index("cms_auth_two_factors_user_id_idx").on(table.userId),
  }),
);

export const cmsAuthPasskeys = sqliteTable(
  "cms_auth_passkeys",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id").notNull(),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: integer("backed_up", { mode: "boolean" }).notNull(),
    transports: text("transports"),
    createdAt: text("created_at"),
    aaguid: text("aaguid"),
  },
  (table) => ({
    userIdIdx: index("cms_auth_passkeys_user_id_idx").on(table.userId),
    credentialIDIdx: index("cms_auth_passkeys_credential_id_idx").on(table.credentialID),
  }),
);

export const cmsTables = {
  users: { main: cmsUsers },
  authors: { main: cmsAuthors, translations: cmsAuthorsTranslations },
  posts: { main: cmsPosts, translations: cmsPostsTranslations, versions: cmsPostsVersions },
  pages: { main: cmsPages, translations: cmsPagesTranslations, versions: cmsPagesVersions },
};

export const dialect = "sqlite";
