import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { defineCollection, defineConfig, fields } from "../define";
import { generate } from "../generator";

// A fixture covering the field-type matrix: required, unique, defaults, translatable,
// drafts/versions, relations (single + hasMany), blocks, and camelCase → snake_case mapping.
const articles = defineCollection({
  slug: "articles",
  labels: { singular: "Article", plural: "Articles" },
  drafts: true,
  versions: { max: 5 },
  fields: {
    title: fields.text({ required: true, translatable: true }),
    slug: fields.slug({ from: "title" }),
    readingTime: fields.number({ defaultValue: 5 }),
    featured: fields.boolean({ defaultValue: false }),
    publishDate: fields.date(),
    tone: fields.select({ options: ["formal", "casual"] }),
    body: fields.richText({ translatable: true }),
    cover: fields.image(),
    author: fields.relation({ collection: "writers" }),
    related: fields.relation({ collection: "articles", hasMany: true, maxItems: 4 }),
    tags: fields.array({ of: fields.text(), maxItems: 8 }),
    moods: fields.array({ of: fields.select({ options: ["calm", "bold"] }) }),
    meta: fields.json(),
    article: fields.content({
      blocks: {
        callout: { text: fields.text({ required: true }) },
        gallery: { images: fields.array({ of: fields.image() }) },
      },
    }),
    sections: fields.blocks({
      types: {
        hero: { heading: fields.text({ required: true }), image: fields.image() },
        quote: { text: fields.text(), attribution: fields.text() },
      },
    }),
  },
});

const writers = defineCollection({
  slug: "writers",
  labels: { singular: "Writer", plural: "Writers" },
  timestamps: false,
  fields: {
    name: fields.text({ required: true }),
    contactEmail: fields.email({ unique: true }),
  },
});

const config = defineConfig({
  locales: { default: "en", supported: ["en", "fi"] },
  collections: [articles, writers],
});

describe("generate", () => {
  let outputDir: string;
  let schema: string;
  let types: string;
  let validators: string;
  let api: string;

  beforeAll(async () => {
    outputDir = mkdtempSync(path.join(tmpdir(), "kide-generator-test-"));
    await generate(config, { outputDir });
    schema = readFileSync(path.join(outputDir, "schema.ts"), "utf-8");
    types = readFileSync(path.join(outputDir, "types.ts"), "utf-8");
    validators = readFileSync(path.join(outputDir, "validators.ts"), "utf-8");
    api = readFileSync(path.join(outputDir, "api.ts"), "utf-8");
  });

  afterAll(() => {
    rmSync(outputDir, { recursive: true, force: true });
  });

  describe("schema.ts", () => {
    it("maps camelCase fields to snake_case columns", () => {
      expect(schema).toContain('readingTime: integer("reading_time")');
      expect(schema).toContain('contactEmail: text("contact_email")');
    });

    it("marks required fields notNull and unique fields unique", () => {
      expect(schema).toMatch(/title: text\("title"\)\.notNull\(\)/);
      expect(schema).toMatch(/contactEmail: text\("contact_email"\)\.unique\(\)/);
      // slug defaults to unique
      expect(schema).toMatch(/slug: text\("slug"\)\.unique\(\)/);
    });

    it("applies scalar defaults", () => {
      expect(schema).toContain(".default(5)");
      expect(schema).toContain(".default(false)");
    });

    it("adds draft columns only for draft-enabled collections", () => {
      expect(schema).toContain("cmsArticles");
      expect(schema).toMatch(/cms_articles[\s\S]*?_status/);
      // writers has no drafts and no timestamps
      const writersTable = schema.slice(schema.indexOf("cmsWriters"));
      expect(writersTable.split("export")[0]).not.toContain("_status");
      expect(writersTable.split("export")[0]).not.toContain("_created_at");
    });

    it("adds _source_locale (defaulting to the default locale) only alongside a translations table", () => {
      const tables = schema.split("export const ");
      const withTranslations = tables.filter((t) => t.includes("_source_locale"));
      expect(withTranslations.length).toBeGreaterThan(0);
      for (const table of withTranslations) {
        expect(table).toContain('text("_source_locale").notNull().default("en")');
        const name = table.slice(0, table.indexOf(" "));
        expect(schema).toContain(`${name}Translations`);
      }
    });

    it("creates a translations table only when translatable fields exist", () => {
      expect(schema).toContain("cms_articles_translations");
      expect(schema).not.toContain("cms_writers_translations");
    });

    it("creates a versions table only for versioned collections", () => {
      expect(schema).toContain("cms_articles_versions");
      expect(schema).not.toContain("cms_writers_versions");
    });

    it("matches the golden snapshot", () => {
      expect(schema).toMatchSnapshot();
    });
  });

  describe("types.ts", () => {
    it("emits document and input types per collection", () => {
      expect(types).toContain("ArticlesDocument");
      expect(types).toContain("ArticlesInput");
      expect(types).toContain("WritersDocument");
    });

    it("maps content fields to ContentDocument", () => {
      expect(types).toContain("ContentDocument");
      expect(types).toContain("article?: ContentDocument;");
    });

    it("matches the golden snapshot", () => {
      expect(types).toMatchSnapshot();
    });
  });

  describe("validators.ts", () => {
    it("emits zod validators per collection", () => {
      expect(validators).toContain("zod");
      expect(validators).toContain("articles");
    });

    it("matches the golden snapshot", () => {
      expect(validators).toMatchSnapshot();
    });
  });

  describe("api.ts", () => {
    it("wires createCms with typed collection APIs", () => {
      expect(api).toContain("createCms(config)");
      expect(api).toContain("articles:");
      expect(api).toContain("writers:");
    });

    it("matches the golden snapshot", () => {
      expect(api).toMatchSnapshot();
    });
  });
});

describe("field types", () => {
  it("types an array of select options as an array of the union", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "kide-generator-test-"));
    try {
      await generate(config, { outputDir: dir });
      expect(readFileSync(path.join(dir, "types.ts"), "utf-8")).toContain('moods?: Array<"calm" | "bold">;');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(["status", "locale", "availability"])(
    "rejects a field named %s, which findOne reads as an option",
    async (name) => {
      const listings = defineCollection({
        slug: "listings",
        labels: { singular: "Listing", plural: "Listings" },
        fields: { [name]: fields.text() },
      });
      const dir = mkdtempSync(path.join(tmpdir(), "kide-generator-test-"));
      try {
        await expect(generate(defineConfig({ collections: [listings] }), { outputDir: dir })).rejects.toThrow(
          `"listings.${name}" uses a reserved name`,
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});

describe("admin auth tables", () => {
  const users = defineCollection({
    slug: "users",
    labels: { singular: "User", plural: "Users" },
    auth: true,
    fields: {
      name: fields.text({ required: true }),
      email: fields.email({ required: true, unique: true }),
      role: fields.select({ options: ["admin", "editor"], defaultValue: "editor" }),
    },
  });

  const generateSchema = async (authConfig: Parameters<typeof defineConfig>[0]) => {
    const dir = mkdtempSync(path.join(tmpdir(), "kide-generator-auth-"));
    try {
      await generate(defineConfig(authConfig), { outputDir: dir });
      return readFileSync(path.join(dir, "schema.ts"), "utf-8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("adds Better Auth's user columns as _auth system columns and emits its tables", async () => {
    const schema = await generateSchema({ collections: [users] });
    // Nullable with a default: drizzle-kit would empty a populated users table to add a NOT NULL column.
    expect(schema).toContain(
      '_authEmailVerified: integer("_auth_email_verified", { mode: "boolean" }).default(false),',
    );
    for (const table of ["cms_auth_sessions", "cms_auth_accounts", "cms_auth_verifications"]) {
      expect(schema).toContain(`"${table}"`);
    }
    expect(schema).not.toContain("cms_auth_two_factors");
  });

  it("adds plugin tables when MFA is enabled", async () => {
    const schema = await generateSchema({
      admin: { auth: { mfa: { totp: true, passkeys: true } } },
      collections: [users],
    });
    expect(schema).toContain('"cms_auth_two_factors"');
    expect(schema).toContain('"cms_auth_passkeys"');
    expect(schema).toContain("_authTwoFactorEnabled");
  });

  it("rejects a collection that would share a table with auth", async () => {
    const clash = defineCollection({ slug: "auth-sessions", labels: { singular: "S", plural: "S" }, fields: {} });
    await expect(generateSchema({ collections: [users, clash] })).rejects.toThrow(/share the table cms_auth_sessions/);
  });
});

describe("generated imports", () => {
  it("imports only what a simple model uses, so generated files lint clean", async () => {
    const notes = defineCollection({
      slug: "notes",
      labels: { singular: "Note", plural: "Notes" },
      fields: { title: fields.text({ required: true }) },
    });
    const dir = mkdtempSync(path.join(tmpdir(), "kide-generator-imports-"));
    try {
      await generate(defineConfig({ collections: [notes] }), { outputDir: dir });
      const schema = readFileSync(path.join(dir, "schema.ts"), "utf-8");
      const types = readFileSync(path.join(dir, "types.ts"), "utf-8");
      const imported = schema.match(/import \{ (.*) \} from "drizzle-orm\/sqlite-core"/)?.[1].split(", ") ?? [];
      for (const name of imported) {
        expect(schema, name).toMatch(new RegExp(`(?<![.\\w])${name}\\(`));
      }
      expect(imported).not.toContain("unique");
      expect(types).not.toContain("import type");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
