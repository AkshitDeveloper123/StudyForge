import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// Build a clean 2-page digital PDF buffer for E2E upload without external fixtures
function buildTwoPagePdfBuffer(): Buffer {
  const p1Stream =
    "BT /F1 14 Tf 50 720 Td (Page 1: Glycolysis Overview) Tj 0 -24 Td /F1 11 Tf (Glycolysis splits glucose into two pyruvate molecules inside the cytoplasm.) Tj ET";
  const p2Stream =
    "BT /F1 14 Tf 50 720 Td (Page 2: Oxidative Phosphorylation) Tj 0 -24 Td /F1 11 Tf (ATP synthase uses the mitochondrial proton gradient to phosphorylate ADP into ATP.) Tj ET";

  const objs = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 7 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${Buffer.byteLength(p1Stream)} >> stream\n${p1Stream}\nendstream endobj\n`,
    "5 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >> endobj\n",
    `6 0 obj << /Length ${Buffer.byteLength(p2Stream)} >> stream\n${p2Stream}\nendstream endobj\n`,
    "7 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

test("StudyForge full end-to-end learning journey", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  const tempPdf = path.join(testInfo.outputDir, "biology_e2e.pdf");
  fs.mkdirSync(testInfo.outputDir, { recursive: true });
  fs.writeFileSync(tempPdf, buildTwoPagePdfBuffer());

  const uniqueEmail = `e2e_${Date.now()}@studyforge.dev`;

  // 1. Register & enter dashboard
  await page.goto("/register");
  await page.getByLabel(/Full name/i).fill("E2E Student");
  await page.getByLabel(/Email address/i).fill(uniqueEmail);
  await page.getByLabel(/Password/i).fill("StrongPass123!");
  await page.getByRole("button", { name: /Create account/i }).click();

  await expect(
    page.getByRole("heading", { name: /Welcome back, E2E Student/i })
  ).toBeVisible();

  // 2. Upload real PDF & wait for PyMuPDF + MiniLM + ChromaDB indexing
  await page.getByRole("link", { name: "My Documents" }).click();
  await page.locator("#pdfUpload").setInputFiles(tempPdf);
  await page.getByRole("button", { name: /Upload & Process PDF/i }).click();

  await expect(page.getByRole("heading", { name: "biology_e2e" })).toBeVisible();
  await expect(page.locator("span", { hasText: /^ready$/ }).first()).toBeVisible({
    timeout: 60000,
  });

  // 3. Open interactive PDF reader & verify semantic search + citation page jump
  await page.getByRole("link", { name: /Open Reader/i }).first().click();
  await expect(page.getByRole("heading", { name: "biology_e2e" })).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();

  await page.getByRole("button", { name: "Search & Citations" }).click();
  const searchInput = page.getByPlaceholder(/Search concepts or phrases in this PDF/i);
  await searchInput.fill("ATP synthase mitochondrial proton gradient");
  await searchInput.press("Enter");

  const page2Btn = page.getByRole("button", { name: /^Page 2$/i }).first();
  await expect(page2Btn).toBeVisible();
  await page2Btn.click();
  await expect(page.getByLabel("Current page")).toHaveValue("2");

  // 4. Test fine-tuned DistilBERT Extractive QA tab
  await page.getByRole("button", { name: "DistilBERT QA" }).click();
  await page
    .getByPlaceholder(/Ask a direct factual question/i)
    .fill("What uses the mitochondrial proton gradient?");
  await page.getByRole("button", { name: /Extract Span/i }).click();
  await expect(page.getByText(/Confidence:/i)).toBeVisible({ timeout: 45000 });

  // 5. Switch to AI Tutor tab, test Direct/Socratic toggle & AI response
  await page.getByRole("button", { name: "AI Tutor" }).click();
  await page.getByRole("button", { name: /Socratic Mode/i }).click();
  const tutorQuestion = "Why does glycolysis happen in cytoplasm?";
  await page
    .getByPlaceholder(/Ask a question or explain your reasoning/i)
    .fill(tutorQuestion);
  const tutorResponsePromise = page.waitForResponse(
    (res) =>
      res.request().method() === "POST" &&
      /\/conversations\/[a-f0-9]{24}\/messages$/.test(new URL(res.url()).pathname)
  );
  await page.getByRole("button", { name: /Send/i }).click();
  const tutorResponse = await tutorResponsePromise;

  if (tutorResponse.status() === 201) {
    // AI provider is configured: verify the assistant response was rendered.
    await expect(page.getByText(tutorQuestion).last()).toBeVisible({
      timeout: 60000,
    });
    await expect(
      page.getByText(/gemini|ollama|openai_compatible/i).last()
    ).toBeVisible({ timeout: 60000 });
  } else {
    // No provider configured: verify the honest, actionable setup guidance.
    await expect(
      page.getByText(/not configured|LLM_NOT_CONFIGURED|setup/i).first()
    ).toBeVisible({ timeout: 30000 });
  }

  // 6. Load explicitly labeled Demo Data in Settings, then test Flashcards, Knowledge Map, Progress & Export
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: /Load Demo Data/i }).click();
  await expect(
    page.getByText(/Loaded explicitly labeled \[DEMO\] sample data/i)
  ).toBeVisible();

  await page.getByRole("link", { name: "Flashcards", exact: true }).click();
  await expect(page.getByText(/\[DEMO\] State the First Law/i).first()).toBeVisible();
  await page.getByRole("button", { name: /Flip Card/i }).click();
  await page.getByRole("button", { name: /Good \(4\)/i }).click();

  await page.getByRole("link", { name: "Knowledge Map", exact: true }).click();
  await expect(page.getByText("First Law").first()).toBeVisible();
  await page.getByText("First Law").first().click();
  await expect(page.getByText(/Connected Notes/i)).toBeVisible();

  await page.getByRole("link", { name: "Progress", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Learning Progress & Revision Intelligence/i })
  ).toBeVisible();

  // Verify real PDF export download from Progress page
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /^PDF$/i }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain(".pdf");

  // 7. Delete uploaded PDF via cascade confirmation modal
  await page.getByRole("link", { name: "My Documents", exact: true }).click();
  await page.getByRole("button", { name: /Delete biology_e2e/i }).click();
  await page.getByRole("button", { name: /Delete Document/i }).click();
  await expect(page.getByRole("heading", { name: "biology_e2e" })).toHaveCount(0);

  // 8. Verify responsive mobile navigation layout
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /Open navigation menu/i }).click();
  await expect(page.getByRole("link", { name: "AI Tutor", exact: true })).toBeVisible();

  expect(pageErrors).toEqual([]);
});
