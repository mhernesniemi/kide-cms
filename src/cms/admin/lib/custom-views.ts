import { humanize, readLimitedFormData } from "../../core";
import type { CustomViewContext, CustomViewServer } from "../../core";
import type { CmsContext } from "../../routes/context";

export type CustomViewModules = Record<string, { component: unknown; server: Partial<CustomViewServer> }>;

type User = CmsContext["locals"]["user"];

const MAX_ACTION_BYTES = 1024 * 1024;

/** Project admin pages from src/cms/views: routing, access, sidebar entries and form actions. */
export const createCustomViews = (views: CustomViewModules, collectionSlugs: string[]) => {
  const roles = (name: string) => views[name]?.server.roles ?? ["admin"];
  const allowed = (name: string, user: User) => !!user && roles(name).includes(user.role);
  const label = (name: string) => views[name].server.label ?? humanize(name);
  const context = (cms: CmsContext): CustomViewContext => ({
    user: cms.locals.user!,
    request: cms.request,
    url: cms.url,
  });

  /** The view a catch-all `/admin/[...path]` names, if any. Collections own their slugs, so a clash is an error. */
  const at = (path: string | undefined) => {
    const segments = (path ?? "").split("/").filter(Boolean);
    const name = segments.length === 1 ? segments[0] : null;
    if (!name || !Object.hasOwn(views, name)) return null;
    if (collectionSlugs.includes(name)) {
      throw new Error(
        `[kide] src/cms/views/${name}.tsx has the same path as the "${name}" collection. Rename the view.`,
      );
    }
    return name;
  };

  const nav = (user: User) =>
    Object.keys(views)
      .filter((name) => allowed(name, user))
      .map((name) => ({
        label: label(name),
        href: `/admin/${name}`,
        icon: views[name].server.icon,
        weight: views[name].server.weight,
        group: views[name].server.group,
      }));

  const load = async (name: string, cms: CmsContext) => (await views[name].server.load?.(context(cms))) ?? {};

  /** Runs `<form method="post" action="?/name">` and redirects back to the view with a toast. */
  const act = async (name: string, cms: CmsContext): Promise<Response> => {
    if (!allowed(name, cms.locals.user)) return new Response("Forbidden", { status: 403 });
    const actionName = [...cms.url.searchParams.keys()].find((key) => key.startsWith("/"))?.slice(1);
    const action = actionName ? views[name].server.actions?.[actionName] : undefined;
    if (!action) return new Response("Unknown action", { status: 404 });

    const back = new URLSearchParams();
    try {
      const form = await readLimitedFormData(cms.request, MAX_ACTION_BYTES);
      const result = (await action({ ...context(cms), form })) || {};
      back.set("_toast", result.error ? "error" : "success");
      const message = result.error ?? result.message;
      if (message) back.set("_msg", message);
    } catch (error) {
      console.error(`[kide] action "${actionName}" of view "${name}" failed`, error);
      back.set("_toast", "error");
    }
    return cms.redirect(`/admin/${name}?${back}`, 303);
  };

  return { at, allowed, label, nav, load, act };
};
