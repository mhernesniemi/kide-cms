import { pushSchema } from "drizzle-kit/api";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type postgres from "postgres";

import { createPostgresClient } from "../platform/node/postgres";
import { allowDataLoss, isDestructive, isSearchIndexStatement, parseRecreate } from "./push-shared";

const isTtyPromptError = (error: unknown) => /TTY|Interactive prompts/i.test((error as Error).message);

// Kide owns the cms_* tables; an app's own tables and the runtime-managed search index stay out of
// the diff. One pattern: drizzle-kit lets a negated pattern re-include tables a positive one excluded.
const TABLES_FILTER = ["cms_!(search_index*)"];

const COMPOSITE_KEY_LOOKUP = /AND\s+connamespace = \$1::regnamespace\s+AND\s+pg_class\.relname = \$2;?/;

// The table filter doesn't reach sequences and enums, so an app's own would be dropped. Kide has none.
const UNFILTERED_OBJECTS: [RegExp, string][] = [
  [/from pg_sequences/i, "sequencename"],
  [/join pg_enum/i, "enum_name"],
];

/**
 * drizzle-kit's pushSchema introspects through `execute(sql.raw(query))`, which drops the
 * parameters of its one parameterized query: the name of a composite primary key. Kide's
 * only composite key is on cms_collaboration, so that query is answered without them.
 */
const introspectionDatabase = (client: postgres.Sql) => {
  const dialect = new PgDialect();
  return {
    execute: async (query: SQL) => {
      const text = dialect.sqlToQuery(query).sql;
      if (COMPOSITE_KEY_LOOKUP.test(text)) {
        const rows = await client.unsafe(
          text.replace(
            COMPOSITE_KEY_LOOKUP,
            "AND connamespace = 'public'::regnamespace AND array_length(conkey, 1) > 1 AND pg_class.relname LIKE 'cms\\_%';",
          ),
        );
        if (rows.length > 1) {
          throw new Error(
            `[cms:push] More than one composite primary key (${rows.map((row) => row.primary_key).join(", ")}).`,
          );
        }
        return { rows };
      }
      const rows = await client.unsafe(text);
      const owned = UNFILTERED_OBJECTS.find(([pattern]) => pattern.test(text));
      return { rows: owned ? rows.filter((row) => String(row[owned[1]]).startsWith("cms_")) : rows };
    },
  };
};

export async function pushPostgres(schema: Record<string, unknown>) {
  const client = createPostgresClient(undefined, { max: 1 });
  const fail = async (...lines: string[]): Promise<never> => {
    for (const line of lines) console.error(line);
    await client.end({ timeout: 5 });
    process.exit(1);
  };

  try {
    const recreate = parseRecreate();
    if (recreate.length) {
      if (!allowDataLoss) {
        await fail(
          `[cms:push] Refusing --recreate (drops ${recreate.join(", ")} — data loss).`,
          "[cms:push] Re-run with --allow-data-loss to apply anyway.",
        );
      }
      for (const table of recreate) await client.unsafe(`DROP TABLE IF EXISTS "${table}" CASCADE`);
      console.log(`[cms:push] dropped for recreate: ${recreate.join(", ")}`);
    }

    let diff;
    try {
      diff = await pushSchema({ ...schema }, introspectionDatabase(client) as never, ["public"], TABLES_FILTER);
    } catch (error) {
      if (!isTtyPromptError(error)) throw error;
      return await fail(
        "[cms:push] This change includes an ambiguous rename/drop that drizzle-kit\n" +
          "           can only resolve interactively (no TTY here). Either recreate the affected\n" +
          "           table (RECREATE=<collection> --allow-data-loss, data loss) or write a migration.",
      );
    }

    const { statementsToExecute, hasDataLoss } = diff;
    const statements = [...new Set(statementsToExecute)].filter((stmt) => !isSearchIndexStatement(stmt));
    const losesData = hasDataLoss || statements.some(isDestructive);

    if (statements.length === 0) {
      console.log("[cms:push] Schema already in sync.");
    } else if (losesData && !allowDataLoss) {
      await fail(
        "[cms:push] Refusing to apply — this diff loses data:",
        ...statements.map((statement) => `  ${statement.split("\n")[0]}`),
        "[cms:push] Re-run with --allow-data-loss to apply anyway.",
      );
    } else {
      // Postgres DDL is transactional: a failing statement leaves the schema as it was.
      await client.begin(async (tx) => {
        for (const statement of statements) await tx.unsafe(statement);
      });
      console.log(`[cms:push] Applied ${statements.length} statement(s)${losesData ? " (includes data loss)" : ""}.`);
      if (losesData) {
        console.log("[cms:push] Tip: run `pnpm cms:reindex` to rebuild the search index if columns changed.");
      }
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}
