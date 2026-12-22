import { expect, test } from '@playwright/test';

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`profile edit toggles without discarding the closing form (${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    const accountId = '1795c0de-7908-4ab5-9bed-4c4f1cf9c211';
    let writes = 0;
    await page.route('**/api/**', route => {
      if (!['GET', 'HEAD'].includes(route.request().method())) writes++;
      const path = new URL(route.request().url()).pathname;
      const data = path === '/api/auth/me' ? { id: accountId, email: 'profile@example.test', role: 'CANDIDATE' }
        : path === `/api/profile/${accountId}` ? {
          fullName: 'Profile Fixture',
          experiences: [{ id: 'experience-001', companyName: 'TechVision', position: 'Developer', startDate: '2022-01-01', isCurrent: true }],
          educations: [{ id: 'education-001', school: 'University', startDate: '2018-01-01' }],
          projects: [{ id: 'project-001', name: 'Project' }],
          certificates: [{ id: 'certificate-001', name: 'Certificate', issuer: 'Institute', issuedAt: '2024-01-01' }],
          skills: [{ id: 'skill-001', name: 'React', level: 'Thành thạo' }],
        } : [];
      return route.fulfill({ json: { data, meta: null } });
    });
    await page.goto('/candidate/profile', { waitUntil: 'domcontentloaded' });
    for (const name of ['Kinh nghiệm', 'Học vấn', 'Dự án', 'Chứng chỉ', 'Kỹ năng']) {
      const section = page.getByRole('region', { name, exact: true });
      const button = section.locator(name === 'Kỹ năng' ? '.chip-label-button' : '.item-edit-button').first();
      if (name === 'Kỹ năng') await expect(button).toHaveText('React');
      await button.click();
      if (name === 'Kỹ năng') await expect(section.getByLabel('Mức độ')).toHaveCount(0);
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      const id = await button.getAttribute('aria-controls');
      const panel = page.locator(`[id="${id}"]`);
      await expect.poll(() => panel.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(40);
      const input = panel.locator('input').first();
      const previous = await input.inputValue();
      await input.fill('Temporary draft');
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await expect.poll(() => panel.evaluate(el => el.getBoundingClientRect().height)).toBe(0);
      expect(await panel.evaluate(el => (el as HTMLElement).inert)).toBe(true);
      await expect(input).toBeDisabled();
      await button.click();
      await expect(input).toHaveValue(previous);
      await button.click();
    }
    expect(writes).toBe(0);
  });
}
