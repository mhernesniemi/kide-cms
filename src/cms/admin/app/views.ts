import type { ComponentType } from "react";
import { customViews } from "virtual:kide/custom-views";
import type { ViewKind, ViewRef } from "./AdminApp";

const loaders: Record<Exclude<ViewKind, "custom">, (() => Promise<ComponentType<any>>) | null> = {
  recent: () => import("../views/RecentView").then((mod) => mod.RecentView),
  "needs-you": () => import("../views/NeedsYouView").then((mod) => mod.NeedsYouView),
  singles: () => import("../views/SinglesView").then((mod) => mod.SinglesView),
  denied: () => import("../views/AccessDeniedView").then((mod) => mod.AccessDeniedView),
  list: () => import("../views/ListView").then((mod) => mod.ListView),
  edit: () => import("../views/EditView").then((mod) => mod.EditView),
  assets: () => import("../views/AssetsView").then((mod) => mod.AssetsView),
  asset: () => import("../views/AssetView").then((mod) => mod.AssetView),
  account: () => import("../views/AccountView").then((mod) => mod.AccountView),
  none: null,
};

const keyOf = (view: ViewRef) => (view.kind === "custom" ? `custom:${view.name}` : view.kind);

const loaderFor = (view: ViewRef) =>
  view.kind === "custom" ? (view.name ? customViews[view.name] : undefined) : loaders[view.kind];

const loaded = new Map<string, ComponentType<any>>();

/** Each view is its own chunk: the list pages never download the editors. */
export const loadView = async (view: ViewRef) => {
  const load = loaderFor(view);
  if (load && !loaded.has(keyOf(view))) loaded.set(keyOf(view), await load());
};

export const resolveView = (view: ViewRef) => loaded.get(keyOf(view)) ?? null;
