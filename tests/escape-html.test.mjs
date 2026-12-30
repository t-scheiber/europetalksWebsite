import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { escapeHtml } from "../lib/escape-html.ts";

test("escapes markup and leaves ordinary text alone", () => {
  assert.equal(
    escapeHtml(`<a href="https://x.example" title='y'>Tom & Jo</a>`),
    "&lt;a href=&quot;https://x.example&quot; title=&#39;y&#39;&gt;Tom &amp; Jo&lt;/a&gt;",
  );
  assert.equal(escapeHtml("Zoë Müller, 12"), "Zoë Müller, 12");
  assert.equal(escapeHtml(undefined), "");
});

test("mail bodies never insert raw visitor input", async () => {
  for (const route of ["events/signup", "contact"]) {
    const source = await readFile(new URL(`../app/api/${route}/route.ts`, import.meta.url), "utf8");
    const bodies = source.match(/html: `[\s\S]*?`,\n/g) ?? source.match(/html: `[\s\S]*?`,\r\n/g);
    assert.equal(bodies.length, 2);
    for (const body of bodies)
      assert.doesNotMatch(body, /\$\{\s*(value|name|fullName|email|subject|message|eventId|event\.title)\b/);
  }
});
