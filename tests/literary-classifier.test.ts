import assert from "node:assert/strict";
import test from "node:test";
import { classifyIntroduction } from "../src/literary-classifier";

test("classifies clear writer, poet, and both introductions", () => {
  assert.equal(
    classifyIntroduction("I'm a writer who enjoys writing short stories."),
    "WRITER",
  );
  assert.equal(classifyIntroduction("I'm a poet and I write poetry."), "POET");
  assert.equal(
    classifyIntroduction("I write both short stories and poetry."),
    "BOTH",
  );
  assert.equal(classifyIntroduction("I am a writer and poet."), "BOTH");
});

test("does not classify reading-only or ambiguous introductions", () => {
  assert.equal(classifyIntroduction("I enjoy reading poems."), "UNCLASSIFIED");
  assert.equal(classifyIntroduction("I love books and authors."), "UNCLASSIFIED");
});
