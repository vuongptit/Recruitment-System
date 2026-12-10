import assert from "node:assert/strict";
import test from "node:test";
import { callParticipantName } from "./callIdentity";
test("call tiles and screen sharing use company identity for employees and candidate name for candidates", () => {
  const names = { employee: "Công ty ABC", colleague: "Công ty ABC", candidate: "Minh Anh" };
  assert.equal(callParticipantName("employee", "Employee personal name", false, names), "Công ty ABC");
  assert.equal(callParticipantName("colleague", undefined, true, names), "Công ty ABC");
  assert.equal(callParticipantName("candidate", "", false, names), "Minh Anh");
});
test("legacy calls retain valid names and never display raw or truncated identity", () => {
  assert.equal(callParticipantName("user-id", "An", false, {}), "An");
  assert.equal(callParticipantName("user-id", "user-id", false, {}), "Người tham gia");
  assert.equal(callParticipantName("user-id", "1795c0de", false, {}), "Người tham gia");
  assert.equal(callParticipantName("user-id", "1795c0de-7908-4ab5-9bed-4c4f1cf9c211", true, {}), "Bạn");
  assert.equal(callParticipantName("employee", "Private personal name", false, { "*": "scoped" }), "Người tham gia");
});
