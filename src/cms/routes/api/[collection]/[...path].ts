import type { CmsLocals, CmsRoute } from "../../context";

import config from "virtual:kide/config";
import { cms } from "virtual:kide/api";
import { collaboration } from "virtual:kide/runtime";
import { FieldError, formatPagePath, getPageHref, isApprover, languageName, resolveCollaboration } from "../../../core";
import { loadSharedSectionUsageCounts } from "../../../admin/lib/edit-data";

export const prerender = false;

const cmsRuntime = cms as Record<string, any> & { meta: typeof cms.meta };

// Editorial gate: when the collection requires approval, publishing/scheduling a
// draft-enabled document is blocked until its review is approved. Approvers bypass.
const publishAllowed = async (
  collection: { slug: string; drafts?: boolean },
  documentId: string,
  locals: CmsLocals,
): Promise<boolean> => {
  const { enabled, requireApproval } = resolveCollaboration(config, collection.slug);
  if (!enabled || !requireApproval || !collection.drafts) return true;
  if (isApprover(config, locals.user?.role)) return true;
  const { reviewState } = await collaboration.getState(collection.slug, documentId);
  return reviewState === "approved";
};

const getSegments = (path: string | undefined) => (path ?? "").split("/").filter(Boolean);

const isFormRequest = (request: Request) => {
  const contentType = request.headers.get("content-type") ?? "";
  return contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data");
};

// Append _toast and _msg params so the layout can render a server-side toast
const redirect = (location: string, toast?: { status: "success" | "error"; msg: string; field?: string }) => {
  let target = location;
  if (toast) {
    const sep = target.includes("?") ? "&" : "?";
    target += `${sep}_toast=${toast.status}&_msg=${encodeURIComponent(toast.msg)}`;
    // The admin uses this to focus and mark the offending input.
    if (toast.field) target += `&_field=${encodeURIComponent(toast.field)}`;
  }
  return new Response(null, { status: 303, headers: { Location: target } });
};

const camelCaseColumn = (column: string) => column.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

const stripToastParams = (url: string) => {
  const [path, query] = url.split("?");
  if (!query) return url;
  const params = new URLSearchParams(query);
  params.delete("_toast");
  params.delete("_msg");
  return params.size ? `${path}?${params}` : path;
};

const parseJsonQuery = (value: string | null) => {
  if (!value) {
    return undefined;
  }

  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};

const unknownCollection = (slug: string) =>
  config.collections.some((entry) => entry.slug === slug)
    ? null
    : Response.json({ error: `Unknown collection "${slug}".` }, { status: 404 });

const getCollection = (slug: string) => {
  const collection = config.collections.find((entry) => entry.slug === slug);
  if (!collection) {
    throw new Error(`Unknown collection "${slug}".`);
  }

  return collection;
};

const extractDataFromForm = async (request: Request) => {
  const formData = await request.formData();
  const entries = [...formData.entries()];

  return {
    action: String(formData.get("_action") ?? "create"),
    intent: String(formData.get("_intent") ?? "save"),
    // Strip stale toast params from redirectTo (they persist in the hidden input
    // because the server renders the form before the client-side URL cleanup runs)
    redirectTo: stripToastParams(String(formData.get("redirectTo") ?? "/admin")),
    locale: formData.get("locale") ? String(formData.get("locale")) : undefined,
    version: formData.get("version") ? Number(formData.get("version")) : undefined,
    data: Object.fromEntries(
      entries.filter(
        ([key]) =>
          (!key.startsWith("_") || key === "_publishAt" || key === "_unpublishAt" || key === "_sourceLocale") &&
          key !== "redirectTo" &&
          key !== "locale" &&
          key !== "version",
      ),
    ),
  };
};

const handleHtmlMutation = async (
  collectionSlug: string,
  documentId: string | undefined,
  request: Request,
  locals: CmsLocals,
  cache?: { invalidate: (opts: { tags: string[] }) => void | Promise<void> },
) => {
  const { action, data, intent, redirectTo, locale, version } = await extractDataFromForm(request);
  const collectionApi = cmsRuntime[collectionSlug];
  const collection = getCollection(collectionSlug);
  const ctx = getRuntimeContext(locals, cache);

  const name = collection.labels.singular;

  try {
    if (action === "create") {
      const created = await collectionApi.create(data, ctx);
      const wantsGoLive = collection.drafts && (intent === "publish" || (intent === "schedule" && data._publishAt));
      const blocked = wantsGoLive && !(await publishAllowed(collection, created._id, locals));
      if (collection.drafts && intent === "publish" && !blocked) {
        await collectionApi.publish(created._id, ctx);
      } else if (collection.drafts && intent === "schedule" && data._publishAt && !blocked) {
        await collectionApi.schedule(
          created._id,
          String(data._publishAt),
          data._unpublishAt ? String(data._unpublishAt) : null,
          ctx,
        );
      }
      const CREATE_MESSAGES: Record<string, string> = {
        publish: `${name} created and published`,
        schedule: `${name} scheduled`,
      };
      const msg = blocked
        ? `${name} saved as draft — needs review approval before publishing`
        : (CREATE_MESSAGES[intent] ?? `${name} created`);
      return redirect(`/admin/${collectionSlug}/${created._id}`, { status: blocked ? "error" : "success", msg });
    }

    if (!documentId) {
      throw new Error("A document id is required for this action.");
    }

    if (action === "update") {
      await collectionApi.update(documentId, data, ctx);
      const wantsGoLive = collection.drafts && (intent === "publish" || (intent === "schedule" && data._publishAt));
      const blocked = wantsGoLive && !(await publishAllowed(collection, documentId, locals));
      if (collection.drafts && intent === "publish" && !blocked) {
        await collectionApi.publish(documentId, ctx);
      } else if (collection.drafts && intent === "unpublish") {
        await collectionApi.unpublish(documentId, ctx);
      } else if (collection.drafts && intent === "schedule" && data._publishAt && !blocked) {
        await collectionApi.schedule(
          documentId,
          String(data._publishAt),
          data._unpublishAt ? String(data._unpublishAt) : null,
          ctx,
        );
      } else if (intent === "submit-review" && resolveCollaboration(config, collectionSlug).enabled) {
        // Save the draft (above) and move the review to "ready for review".
        const actor = locals.user ? { id: locals.user.id, email: locals.user.email, role: locals.user.role } : null;
        await collaboration.submitForReview(collectionSlug, documentId, actor);
      }
      const UPDATE_MESSAGES: Record<string, string> = {
        publish: `${name} published`,
        unpublish: `${name} unpublished`,
        schedule: `${name} scheduled`,
        "submit-review": "Saved and submitted for review",
      };
      const msg = blocked
        ? `Saved — needs review approval before publishing`
        : (UPDATE_MESSAGES[intent] ?? (collection.drafts ? `${name} saved as draft` : `${name} saved`));
      return redirect(redirectTo, { status: blocked ? "error" : "success", msg });
    }

    if (action === "delete") {
      await collectionApi.delete(documentId, ctx);
      return redirect(`/admin/${collectionSlug}`, { status: "success", msg: `${name} deleted` });
    }

    if (action === "publish") {
      if (!(await publishAllowed(collection, documentId, locals))) {
        return redirect(redirectTo, { status: "error", msg: `${name} needs review approval before publishing` });
      }
      await collectionApi.publish(documentId, ctx);
      return redirect(redirectTo, { status: "success", msg: `${name} published` });
    }

    if (action === "unpublish") {
      await collectionApi.unpublish(documentId, ctx);
      return redirect(redirectTo, { status: "success", msg: `${name} unpublished` });
    }

    if (action === "discard-draft") {
      await collectionApi.discardDraft(documentId, ctx);
      return redirect(redirectTo, { status: "success", msg: `Changes discarded` });
    }

    if (action === "restore" && version) {
      await collectionApi.restore(documentId, version, ctx);
      return redirect(redirectTo, { status: "success", msg: `Version ${version} restored` });
    }

    if (locale && action.endsWith("-translation")) {
      const language = languageName(locale);
      if (action === "save-translation") {
        const blocked =
          collection.drafts && intent === "publish" && !(await publishAllowed(collection, documentId, locals));
        const publish = collection.drafts && intent === "publish" && !blocked;
        await collectionApi.upsertTranslation(
          documentId,
          locale,
          { ...data, ...(publish ? { _status: "published" } : {}) },
          ctx,
        );
        if (blocked)
          return redirect(redirectTo, { status: "error", msg: `Saved — needs review approval before publishing` });
        const msg = publish
          ? `${language} translation published`
          : `${language} translation saved${collection.drafts ? " as draft" : ""}`;
        return redirect(redirectTo, { status: "success", msg });
      }
      if (action === "publish-translation") {
        if (!(await publishAllowed(collection, documentId, locals))) {
          return redirect(redirectTo, { status: "error", msg: `Needs review approval before publishing` });
        }
        await collectionApi.publishTranslation(documentId, locale, ctx);
        return redirect(redirectTo, { status: "success", msg: `${language} translation published` });
      }
      if (action === "unpublish-translation") {
        await collectionApi.unpublishTranslation(documentId, locale, ctx);
        return redirect(redirectTo, { status: "success", msg: `${language} translation unpublished` });
      }
      if (action === "discard-translation") {
        await collectionApi.discardTranslationDraft(documentId, locale, ctx);
        return redirect(redirectTo, { status: "success", msg: `Changes discarded` });
      }
      if (action === "confirm-translation") {
        await collectionApi.markTranslationCurrent(documentId, locale, ctx);
        return redirect(redirectTo, { status: "success", msg: `${language} translation marked as up to date` });
      }
      if (action === "delete-translation") {
        await collectionApi.deleteTranslation(documentId, locale, ctx);
        const base = redirectTo.split("?")[0];
        return redirect(base, { status: "success", msg: `${language} translation deleted` });
      }
    }

    return redirect(redirectTo);
  } catch (error) {
    let msg = error instanceof Error ? error.message : `Failed to ${action}`;
    // Structured where we raise it ourselves; parsed only where SQLite is the source.
    let field = error instanceof FieldError ? error.field : undefined;
    if (msg.toLowerCase().includes("unique constraint failed")) {
      const match = msg.match(/unique constraint failed:\s*\S+\.(\w+)/i);
      const column = match ? match[1] : null;
      field = column ? camelCaseColumn(column) : undefined;
      msg = `A document with this ${column ?? "field"} already exists`;
    } else if (msg.startsWith("Failed query:")) {
      msg = `Failed to ${action} ${collection.labels.singular.toLowerCase()}`;
    }
    const fallback = documentId ? redirectTo : redirectTo || `/admin/${collectionSlug}/new`;
    return redirect(fallback, { status: "error", msg, field });
  }
};

const getRuntimeContext = (
  locals: CmsLocals,
  cache?: { invalidate: (opts: { tags: string[] }) => void | Promise<void> },
) => {
  const user = locals.user;
  return {
    ...(user ? { user } : {}),
    ...(cache ? { cache } : {}),
  };
};

export const GET: CmsRoute = async ({ params, url, locals }) => {
  const collectionSlug = params.collection;
  if (!collectionSlug) {
    return Response.json({ error: "Collection is required." }, { status: 400 });
  }
  const unknown = unknownCollection(collectionSlug);
  if (unknown) return unknown;

  const ctx = getRuntimeContext(locals);
  const pathSegments = getSegments(params.path);
  const documentId = pathSegments[0];
  const locale = url.searchParams.get("locale") ?? undefined;
  const status = (url.searchParams.get("status") as "draft" | "published" | "any" | null) ?? undefined;

  if (documentId) {
    const doc = await cmsRuntime[collectionSlug].findById(documentId, { locale, status }, ctx);
    if (!doc) {
      return Response.json({ error: "Not found." }, { status: 404 });
    }

    return Response.json(doc);
  }

  const limit = url.searchParams.get("limit") ? Number(url.searchParams.get("limit")) : 20;
  const offset = url.searchParams.get("offset") ? Number(url.searchParams.get("offset")) : 0;
  const search = url.searchParams.get("search") ?? undefined;
  const availabilityParam = url.searchParams.get("availability");
  const availability = availabilityParam === "exact" || availabilityParam === "missing" ? availabilityParam : undefined;

  const findOptions = {
    where: parseJsonQuery(url.searchParams.get("where")),
    sort: parseJsonQuery(url.searchParams.get("sort")),
    limit,
    offset,
    locale,
    availability,
    status,
    search,
  };

  const [docs, totalDocs] = await Promise.all([
    cmsRuntime[collectionSlug].find(findOptions, ctx),
    cmsRuntime[collectionSlug].count(
      { where: findOptions.where, status: findOptions.status, locale, availability, search },
      ctx,
    ),
  ]);

  if (collectionSlug === "shared-sections") {
    const usageCounts = await loadSharedSectionUsageCounts(
      docs.map((entry: Record<string, unknown>) => String(entry._id)),
      config,
      locals.user,
      cmsRuntime,
      config.locales?.default ?? "en",
      ctx,
    );
    for (const entry of docs as Array<Record<string, unknown>>) {
      entry.__usage = usageCounts[String(entry._id)] ?? 0;
    }
  }

  // The list table's "URL" column is computed, not stored — resolve it here too so
  // client-side re-fetches (sort/search/page changes) keep showing it. Mirrors
  // ListView's own getPagePath, since both run server-side against the same collection config.
  const collection = getCollection(collectionSlug);
  if (collection.preview || collection.pathPrefix) {
    const parents = new Map();
    for (const entry of docs as Array<Record<string, unknown>>) {
      const hasPreview = !!(collection.preview || (collection.pathPrefix && entry.slug));
      const pagePath = hasPreview
        ? typeof collection.preview === "string"
          ? collection.preview
          : await cmsRuntime.meta.resolveRoute(collectionSlug, entry, { parents })
        : null;
      if (pagePath) {
        entry._pageHref = getPageHref(pagePath, !collection.drafts || entry._status === "published");
      }
      entry.__page = formatPagePath(pagePath);
    }
  }

  const page = Math.floor(offset / limit) + 1;
  const totalPages = Math.ceil(totalDocs / limit);

  return Response.json({ docs, totalDocs, limit, offset, page, totalPages });
};

export const POST: CmsRoute = async ({ params, request, locals, cache }) => {
  const collectionSlug = params.collection;
  if (!collectionSlug) {
    return Response.json({ error: "Collection is required." }, { status: 400 });
  }
  const unknown = unknownCollection(collectionSlug);
  if (unknown) return unknown;

  const ctx = getRuntimeContext(locals, cache);
  const pathSegments = getSegments(params.path);
  const documentId = pathSegments[0];
  const pathAction = pathSegments[1];

  if (isFormRequest(request)) {
    return handleHtmlMutation(collectionSlug, documentId, request, locals, cache);
  }

  const collectionApi = cmsRuntime[collectionSlug];

  if (pathAction === "publish" && documentId) {
    if (!(await publishAllowed(getCollection(collectionSlug), documentId, locals))) {
      return Response.json({ error: "Needs review approval before publishing." }, { status: 403 });
    }
    return Response.json(await collectionApi.publish(documentId, ctx));
  }

  if (pathAction === "unpublish" && documentId) {
    return Response.json(await collectionApi.unpublish(documentId, ctx));
  }

  if (pathAction === "schedule" && documentId) {
    if (!(await publishAllowed(getCollection(collectionSlug), documentId, locals))) {
      return Response.json({ error: "Needs review approval before scheduling." }, { status: 403 });
    }
    const body = await request.json();
    return Response.json(await collectionApi.schedule(documentId, body.publishAt, body.unpublishAt ?? null, ctx));
  }

  if (pathAction === "duplicate" && documentId) {
    const collection = getCollection(collectionSlug);
    if (collection.auth) {
      // Duplicating a user would copy its password hash onto a new account —
      // never useful, and not something field-stripping alone can make safe.
      return Response.json({ error: "Auth collections can't be duplicated." }, { status: 400 });
    }
    const original = await collectionApi.findById(documentId, { status: "any" }, ctx);
    if (!original) {
      return Response.json({ error: "Not found." }, { status: 404 });
    }

    // Strip system fields and unique values that would conflict
    const stripFields = (source: Record<string, any>) => {
      const out: Record<string, any> = {};
      for (const [key, value] of Object.entries(source)) {
        if (key.startsWith("_")) continue;
        const fieldDef = collection.fields[key];
        if (!fieldDef) continue;
        if ("unique" in fieldDef && fieldDef.unique) continue;
        if (fieldDef.type === "slug") continue;
        out[key] = value;
      }
      return out;
    };

    const data = stripFields(original);
    if (typeof data.title === "string") data.title = `Copy of ${data.title}`;
    else if (typeof data.name === "string") data.name = `Copy of ${data.name}`;

    const created = await collectionApi.create(data, ctx);

    // Copy translations if the collection supports them
    if (collectionApi.getTranslations && collectionApi.upsertTranslation) {
      try {
        const translations = await collectionApi.getTranslations(documentId, ctx);
        if (translations && typeof translations === "object") {
          for (const [locale, translationData] of Object.entries(translations)) {
            if (!translationData || typeof translationData !== "object") continue;
            const translatedData = stripFields(translationData as Record<string, any>);
            if (typeof translatedData.title === "string") translatedData.title = `Copy of ${translatedData.title}`;
            else if (typeof translatedData.name === "string") translatedData.name = `Copy of ${translatedData.name}`;
            await collectionApi.upsertTranslation(created._id, locale, translatedData, ctx);
          }
        }
      } catch {
        // Translations are optional — ignore errors
      }
    }

    return Response.json(created, { status: 201 });
  }

  const body = await request.json();
  const created = await collectionApi.create(body, ctx);
  return Response.json(created, { status: 201 });
};

export const PATCH: CmsRoute = async ({ params, request, locals, cache }) => {
  const collectionSlug = params.collection;
  if (!collectionSlug) {
    return Response.json({ error: "Collection is required." }, { status: 400 });
  }
  const unknown = unknownCollection(collectionSlug);
  if (unknown) return unknown;

  const ctx = getRuntimeContext(locals, cache);
  const pathSegments = getSegments(params.path);
  const documentId = pathSegments[0];
  if (!documentId) {
    return Response.json({ error: "Document id is required." }, { status: 400 });
  }

  const body = await request.json();
  const updated = await cmsRuntime[collectionSlug].update(documentId, body, ctx);
  return Response.json(updated);
};

export const DELETE: CmsRoute = async ({ params, locals, cache }) => {
  const collectionSlug = params.collection;
  if (!collectionSlug) {
    return new Response(null, { status: 400 });
  }
  const unknown = unknownCollection(collectionSlug);
  if (unknown) return unknown;

  const ctx = getRuntimeContext(locals, cache);
  const pathSegments = getSegments(params.path);
  const documentId = pathSegments[0];
  if (!documentId) {
    return new Response(null, { status: 400 });
  }

  await cmsRuntime[collectionSlug].delete(documentId, ctx);
  return new Response(null, { status: 204 });
};
