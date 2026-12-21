type SchemaModule = {
  /** Written by the generator; absent in schemas generated before Postgres support (SQLite). */
  dialect?: "sqlite" | "postgres";
  cmsTables: Record<string, { main: any; translations?: any; versions?: any }>;
  cmsAssets: any;
  cmsAssetFolders: any;
  cmsAuthSessions: any;
  cmsAuthAccounts: any;
  cmsAuthVerifications: any;
  cmsLocks: any;
  cmsInvites: any;
  cmsRateLimits: any;
  cmsAuditLog: any;
  cmsOutbox: any;
  cmsCollaboration: any;
  cmsComments: any;
  [key: string]: any;
};

let schema: SchemaModule | null = null;

export const initSchema = (nextSchema: SchemaModule) => {
  schema = nextSchema;
};

export const resetSchema = () => {
  schema = null;
};

export const getSchema = (): SchemaModule => {
  if (!schema) {
    throw new Error("../core schema not initialized. Call initSchema(...) from your app before using runtime APIs.");
  }

  return schema;
};
