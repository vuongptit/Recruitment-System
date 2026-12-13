import assert from "node:assert/strict";
import test from "node:test";
import { parseInlineMarkdown, parseMarkdownBlocks } from "./aiChatMarkdown";

test("parseInlineMarkdown parses bold, italic, and inline code without leaking **", () => {
  const tokens = parseInlineMarkdown(
    "**CareerHub** là *nền tảng* hỗ trợ `Odoo` và **tìm việc**.",
  );
  assert.deepEqual(tokens, [
    { type: "bold", value: "CareerHub" },
    { type: "text", value: " là " },
    { type: "italic", value: "nền tảng" },
    { type: "text", value: " hỗ trợ " },
    { type: "code", value: "Odoo" },
    { type: "text", value: " và " },
    { type: "bold", value: "tìm việc" },
    { type: "text", value: "." },
  ]);
});

test("parseInlineMarkdown handles unclosed streaming bold gracefully", () => {
  const tokens = parseInlineMarkdown("**CareerHub đang gõ");
  assert.deepEqual(tokens, [{ type: "text", value: "**CareerHub đang gõ" }]);
});

test("parseMarkdownBlocks parses paragraphs, ordered lists, and bullet lists", () => {
  const blocks = parseMarkdownBlocks(
    [
      "**CareerHub** là nền tảng tuyển dụng:",
      "",
      "1. **Tìm kiếm việc làm:** Dễ dàng lọc theo lương.",
      "2. **Quản lý hồ sơ:** Tạo CV nhanh.",
      "",
      "- Hỗ trợ *3 vai trò*.",
    ].join("\n"),
  );

  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, "paragraph");
  assert.equal(blocks[1].type, "ol");
  if (blocks[1].type === "ol") {
    assert.equal(blocks[1].start, 1);
    assert.equal(blocks[1].items.length, 2);
    assert.deepEqual(blocks[1].items[0][0], {
      type: "bold",
      value: "Tìm kiếm việc làm:",
    });
  }
  assert.equal(blocks[2].type, "ul");
});
