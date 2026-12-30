import assert from "node:assert/strict";
import test from "node:test";
import { allowSubmission } from "../lib/form-limit.ts";

const MINUTE = 60_000;
const from = (ip) => new Headers({ "cf-connecting-ip": ip });

test("one address gets at most three mails an hour, whoever asks", () => {
  const now = 1_000 * MINUTE;
  for (const ip of ["1.1.1.1", "1.1.1.2", "1.1.1.3"]) {
    assert.equal(allowSubmission(from(ip), "a@example.com", now), true);
  }
  assert.equal(allowSubmission(from("1.1.1.4"), " A@Example.com ", now), false);
  assert.equal(allowSubmission(from("1.1.1.4"), "b@example.com", now), true);
  assert.equal(allowSubmission(from("1.1.1.4"), "a@example.com", now + 60 * MINUTE), true);
});

test("one visitor can send ten forms in ten minutes", () => {
  const now = 2_000 * MINUTE;
  for (let i = 0; i < 10; i++) {
    assert.equal(allowSubmission(from("2.2.2.2"), `v${i}@example.com`, now), true);
  }
  assert.equal(allowSubmission(from("2.2.2.2"), "v10@example.com", now), false);
  assert.equal(allowSubmission(from("2.2.2.2"), "v10@example.com", now + 10 * MINUTE), true);
});

test("all visitors together stop at a hundred an hour, and refused tries don't count", () => {
  const now = 3_000 * MINUTE;
  for (let i = 0; i < 100; i++) {
    assert.equal(allowSubmission(from(`3.3.3.${i}`), `w${i}@example.com`, now), true);
  }
  for (let i = 0; i < 5; i++) {
    assert.equal(allowSubmission(from("4.4.4.4"), "late@example.com", now + 59 * MINUTE), false);
  }
  assert.equal(allowSubmission(from("4.4.4.4"), "late@example.com", now + 60 * MINUTE), true);
});
