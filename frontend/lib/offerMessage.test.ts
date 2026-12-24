import assert from "node:assert/strict";
import test from "node:test";
import {
  formatOfferNegotiateMessage,
  offerMessageHref,
  parseOfferLinkMessage,
  stripOfferLinkTag,
} from "./offerMessage";

const OFFER_ID = "11111111-1111-4111-8111-111111111111";
const APP_ID = "22222222-2222-4222-8222-222222222222";

test("formatOfferNegotiateMessage embeds parseable offer link and clean preview text", () => {
  const raw = formatOfferNegotiateMessage({
    offerId: OFFER_ID,
    applicationId: APP_ID,
    jobTitle: "Backend Engineer",
    formattedSalary: "25.000.000 VNĐ",
  });
  const parsed = parseOfferLinkMessage(raw);
  assert.deepEqual(parsed.offerLink, { offerId: OFFER_ID, applicationId: APP_ID });
  assert.equal(parsed.text.includes("[OFFER_LINK:"), false);
  assert.equal(parsed.text.includes("Backend Engineer"), true);
  assert.equal(stripOfferLinkTag(raw), parsed.text);
});

test("offerMessageHref routes recruiter to offer editor and candidate to offer detail", () => {
  assert.equal(
    offerMessageHref("RECRUITER", OFFER_ID, APP_ID),
    `/recruiter/applications/${APP_ID}/offer?edit=1`,
  );
  assert.equal(
    offerMessageHref("CANDIDATE", OFFER_ID, APP_ID),
    `/candidate/offers/${OFFER_ID}`,
  );
});
