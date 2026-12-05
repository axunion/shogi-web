import { expect, test } from "@playwright/test";

const ENGINE_ERROR = "エンジンを起動できませんでした";

// Regression coverage for a real production incident: a deployment missing
// the required cross-origin isolation headers made the engine fail to
// launch silently until the user started a game and hit the 30s search
// timeout. Aborting the engine script request reproduces that failure
// class without needing a real broken deployment.
test("shows an error on the title screen when the engine fails to launch", async ({
  page,
}) => {
  await page.route("**/engine/yaneuraou.k-p.js", (route) => route.abort());

  await page.goto("/");

  await expect(page.getByRole("button", { name: "再試行" })).toBeVisible();
  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();
});

test("hides the engine error when switching to face-to-face mode", async ({
  page,
}) => {
  await page.route("**/engine/yaneuraou.k-p.js", (route) => route.abort());

  await page.goto("/");

  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();

  await page.getByRole("button", { name: "対面対局" }).click();
  await expect(page.getByText(ENGINE_ERROR)).not.toBeVisible();

  await page.getByRole("button", { name: "AI対戦" }).click();
  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();
});

// The saved mode determines whether a launch failure blocks with a game
// "error" status, but the failure itself is recorded regardless of mode, so
// picking 対戦 later still warns instead of silently failing at search time.
test("warns about a prior engine failure when switching from a saved face-to-face mode", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "shogi-web:settings",
      JSON.stringify({ mode: "human" }),
    );
  });
  await page.route("**/engine/yaneuraou.k-p.js", (route) => route.abort());

  await page.goto("/");

  await expect(page.getByText(ENGINE_ERROR)).not.toBeVisible();

  await page.getByRole("button", { name: "AI対戦" }).click();
  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();
});

// newGame()/undo() clear the per-game errorMessage on every new game, so the
// launch failure must be tracked separately or playing one unrelated
// face-to-face game would silently erase this warning.
test("still warns about a prior engine failure after playing a face-to-face game", async ({
  page,
}) => {
  await page.route("**/engine/yaneuraou.k-p.js", (route) => route.abort());

  await page.goto("/");

  await page.getByRole("button", { name: "対面対局" }).click();
  await page.getByRole("button", { name: "対局を始める" }).click();
  await page.getByRole("button", { name: "タイトルへ", exact: true }).click();
  await page
    .getByRole("button", { name: "タイトルへ戻る", exact: true })
    .click();

  await page.getByRole("button", { name: "AI対戦" }).click();
  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();
});

// An AI game against an engine that failed to launch would stall every move
// for the 30s search timeout, so the start is blocked until a retry brings the
// engine up.
test("blocks AI games after a failed launch until a retry succeeds", async ({
  page,
}) => {
  let attempts = 0;
  await page.route("**/engine/yaneuraou.k-p.js", (route) => {
    attempts++;
    return attempts === 1 ? route.abort() : route.continue();
  });

  await page.goto("/");

  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "対局を始める" }),
  ).not.toBeVisible();

  await page.getByRole("button", { name: "再試行" }).click();

  await expect(page.getByText(ENGINE_ERROR)).not.toBeVisible();
  const start = page.getByRole("button", { name: "対局を始める" });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await start.click();

  await page.getByRole("button", { name: "7七 先手 歩" }).click();
  await page.getByRole("button", { name: "7六 空" }).click();
  await expect(page.getByText("あなたの番です")).toBeVisible({
    timeout: 30_000,
  });
});

// A saved AI game the failure blocks can only show the error, so the title
// offers 再試行 alone while it is blocked.
test("hides 続きから while a launch failure blocks the saved AI game", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "shogi-web:settings",
      JSON.stringify({ mode: "engine" }),
    );
    localStorage.setItem(
      "shogi-web:game",
      JSON.stringify({
        version: 1,
        usiMoves: ["7g7f", "3c3d"],
        savedAt: new Date().toISOString(),
      }),
    );
    localStorage.setItem("shogi-web:screen", "title");
  });
  let attempts = 0;
  await page.route("**/engine/yaneuraou.k-p.js", (route) => {
    attempts++;
    return attempts === 1 ? route.abort() : route.continue();
  });

  await page.goto("/");

  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "続きから" }),
  ).not.toBeVisible();

  // The blocked game is still in progress, so a face-to-face start asks first.
  await page.getByRole("button", { name: "対面対局" }).click();
  await page.getByRole("button", { name: "対局を始める" }).click();
  await expect(page.getByText("対局が進行中です")).toBeVisible();
  // Escape resumes the saved game, which shows the failure; back to the title.
  await page.keyboard.press("Escape");
  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();
  await page.getByRole("button", { name: "タイトルへ", exact: true }).click();
  await page
    .getByRole("button", { name: "タイトルへ戻る", exact: true })
    .click();
  await page.getByRole("button", { name: "AI対戦" }).click();

  await page.getByRole("button", { name: "再試行" }).click();

  const resume = page.getByRole("button", { name: "続きから" });
  await expect(resume).toBeVisible({ timeout: 30_000 });
  await resume.click();
  await expect(page.getByText("あなたの番です")).toBeVisible({
    timeout: 30_000,
  });
});

test("keeps face-to-face games available after a failed launch", async ({
  page,
}) => {
  await page.route("**/engine/yaneuraou.k-p.js", (route) => route.abort());

  await page.goto("/");
  await expect(page.getByText(ENGINE_ERROR)).toBeVisible();

  await page.getByRole("button", { name: "対面対局" }).click();
  await page.getByRole("button", { name: "対局を始める" }).click();

  await expect(page.getByRole("button", { name: "7七 先手 歩" })).toBeVisible();
});
