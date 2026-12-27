import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ReadOnlyImage } from "../ReadOnlyImage";

const render = (value?: string) => renderToStaticMarkup(createElement(ReadOnlyImage, { name: "image", value }));

it("shows the picture and still submits the stored path", () => {
  const html = render("/uploads/a.webp");
  expect(html).toMatch(/<img src="[^"]*\/uploads\/a\.webp/);
  expect(html).toContain('type="hidden" name="image" value="/uploads/a.webp"');
});

it("says when there is no image", () => {
  expect(render()).toContain("No image");
  expect(render("")).not.toContain("<img");
});
