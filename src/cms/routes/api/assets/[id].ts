import type { CmsLocals, CmsRoute } from "../../context";
import config from "virtual:kide/config";
import { AssetInUseError, assets } from "virtual:kide/runtime";

export const prerender = false;

export const GET: CmsRoute = async ({ params }) => {
  const id = params.id;
  if (!id) return Response.json({ error: "Asset ID is required." }, { status: 400 });

  const asset = await assets.findById(id);
  if (!asset) return Response.json({ error: "Not found." }, { status: 404 });

  return Response.json(asset);
};

const getActor = (locals: CmsLocals) => {
  const user = locals.user;
  return user ? { id: user.id, email: user.email, role: user.role } : null;
};

export const PATCH: CmsRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return Response.json({ error: "Asset ID is required." }, { status: 400 });

  const body = await request.json();
  const data: {
    alt?: string;
    filename?: string;
    folder?: string | null;
    focalX?: number | null;
    focalY?: number | null;
  } = {};
  if (typeof body.alt === "string") data.alt = body.alt;
  if (typeof body.filename === "string") data.filename = body.filename;
  if (body.folder === null || typeof body.folder === "string") data.folder = body.folder;
  if (body.focalX === null || typeof body.focalX === "number") data.focalX = body.focalX;
  if (body.focalY === null || typeof body.focalY === "number") data.focalY = body.focalY;

  const result = await assets.update(id, data, { actor: getActor(locals) });
  if (!result) return Response.json({ error: "Not found." }, { status: 404 });

  return Response.json(result);
};

export const DELETE: CmsRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return new Response(null, { status: 400 });

  const force = new URL(request.url).searchParams.get("force") === "1";

  try {
    await assets.delete(id, { actor: getActor(locals), force, config });
  } catch (error) {
    if (error instanceof AssetInUseError) {
      return Response.json({ error: error.message, usage: error.usage, incomplete: error.incomplete }, { status: 409 });
    }
    throw error;
  }

  return new Response(null, { status: 204 });
};

export const POST: CmsRoute = async ({ params, request, locals }) => {
  const id = params.id;
  if (!id) return new Response(null, { status: 400 });

  const formData = new URLSearchParams(await request.text());
  const method = formData.get("_method");
  const action = formData.get("_action");
  const actor = getActor(locals);
  // Keep the side-panel (iframe) layout across the redirect.
  const embed = formData.get("_embed") === "1" ? "&_embed=1" : "";

  if (method === "DELETE" || action === "delete") {
    try {
      await assets.delete(id, { actor, force: formData.get("_force") === "1", config });
    } catch (error) {
      if (error instanceof AssetInUseError) {
        return new Response(null, {
          status: 303,
          headers: { Location: `/admin/assets/${id}?_toast=error&_msg=${encodeURIComponent(error.message)}${embed}` },
        });
      }
      throw error;
    }
    return new Response(null, {
      status: 303,
      headers: { Location: `/admin/assets?_toast=success&_msg=Asset+deleted${embed}` },
    });
  }

  if (action === "update") {
    const alt = formData.get("alt");
    const folder = formData.get("folder");
    const focalX = formData.get("focalX");
    const focalY = formData.get("focalY");
    await assets.update(
      id,
      {
        alt: alt !== null ? alt : undefined,
        folder: folder !== null ? (folder === "" ? null : folder) : undefined,
        focalX: focalX !== null ? (focalX === "" ? null : Number(focalX)) : undefined,
        focalY: focalY !== null ? (focalY === "" ? null : Number(focalY)) : undefined,
      },
      { actor },
    );
    return new Response(null, {
      status: 303,
      headers: { Location: `/admin/assets/${id}?_toast=success&_msg=Asset+updated${embed}` },
    });
  }

  return new Response(null, { status: 400 });
};
