import type { Page } from "@playwright/test";
import { api, expect, test } from "./fixtures";

/** What another app does when the person picks Tidex in its share sheet: a multipart POST of one image. */
async function shareImageFromAnotherApp(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 48;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3B82F6";
    context.fillRect(0, 0, 64, 48);
    const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));
    const input = document.createElement("input");
    input.type = "file";
    input.name = "image";
    const files = new DataTransfer();
    files.items.add(new File([png], "shared.png", { type: "image/png" }));
    input.files = files.files;
    const form = Object.assign(document.createElement("form"), { method: "POST", action: "/share-target", enctype: "multipart/form-data" });
    form.append(input);
    document.body.append(form);
    form.submit();
  });
}

test("a photo shared from another app goes to the chosen friend, also from a signed-out browser", async ({ page, accounts }, info) => {
  test.skip(info.project.name !== "desktop", "The worker and the screen don't depend on the viewport, and each run creates Clerk users.");
  const [ada, bea] = await Promise.all([accounts.create({ firstName: "Ada" }), accounts.create({ firstName: "Bea" })]);
  const { aId } = await accounts.seed(ada, (convexA, aId) =>
    accounts.seed(bea, async (convexB, bId) => {
      await convexB.mutation(api.sharing.shareBack, { recipient_id: aId, show_earnings: false });
      await convexA.mutation(api.sharing.shareBack, { recipient_id: bId, show_earnings: false });
      return { aId };
    }),
  );

  // Signed out: the worker keeps the image and the browser lands on Log in.
  await page.goto("/sign-in");
  await shareImageFromAnotherApp(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await accounts.signIn(page, ada);
  await expect(page).toHaveURL(/\/share$/);
  await expect(page.getByRole("img", { name: "Image to send" })).toBeVisible();

  const send = page.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeDisabled();
  await page.getByRole("button", { name: /Bea/ }).click();
  await page.getByRole("textbox", { name: "Add a message" }).fill("Look at this");
  await send.click();
  await expect(page).toHaveURL(/\/friends\/chat\//);
  await expect(page.getByTestId("chat-scroller").getByText("Look at this")).toBeVisible();

  const threadId = new URL(page.url()).pathname.split("/").pop()!;
  const received = await accounts.seed(bea, async (convexB) => {
    const { messages } = (await convexB.query(api.messages.list, { thread_id: threadId })) as { messages: { sender_user_id: string; body: string | null; attachments: { mime_type: string }[] }[] };
    return messages.filter((m) => m.sender_user_id === aId).map((m) => ({ body: m.body, images: m.attachments.length }));
  });
  expect(received).toEqual([{ body: "Look at this", images: 1 }]);

  // The image is gone once sent, so opening the screen again has nothing to send.
  await page.goto("/share");
  await expect(page.getByText("Only image sharing is supported right now.")).toBeVisible();
});
