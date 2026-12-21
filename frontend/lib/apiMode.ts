// Keep workspace/navigation bundles independent from the full recruiting API.
export const person2ApiMode = "gateway";
// Demo adapters are enabled only by the explicit local mock runner.
export const isDemoPerson2Api = process.env.NEXT_PUBLIC_MOCK_API === "true";
