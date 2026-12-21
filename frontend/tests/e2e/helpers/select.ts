import type { Locator } from "@playwright/test";

/** Exercise the visible control, supporting both native and Radix selects. */
export async function chooseSelect(control: Locator, option: string | { label: string }) {
  if (await control.evaluate(element => element.tagName === "SELECT")) {
    await control.selectOption(option);
    return;
  }
  await control.click();
  const listbox = control.page().getByRole("listbox");
  if (typeof option === "string") await listbox.locator(`[data-option-value=${JSON.stringify(option)}]`).click();
  else await listbox.getByRole("option", { name: option.label, exact: true }).click();
}

export async function nativeSelect(control: Locator): Promise<Locator> {
  return await control.evaluate(element => element.tagName === "SELECT") ? control
    : control.locator('xpath=following-sibling::select[contains(@class,"styled-select-native")]');
}
