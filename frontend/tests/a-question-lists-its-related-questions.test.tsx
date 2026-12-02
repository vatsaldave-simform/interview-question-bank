import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stopRenewingSession } from "@/features/auth/sign-in";
import { replaceSession } from "@/platform/session";
import { aQuestion, answersWith, refusesWith } from "./helpers/fake-api";
import { aPageOf, fakeBank, signInAs } from "./helpers/fake-bank";
import { renderTheWholeClient } from "./helpers/the-whole-client";

beforeEach(() => {
  replaceSession({ status: "unknown" });
  signInAs();
});

afterEach(() => {
  stopRenewingSession();
  vi.unstubAllGlobals();
});

const question = aQuestion();
const related = aQuestion({
  id: "a0000000-0000-4000-8000-000000000002",
  text: "When would you reach for a type assertion instead?",
  tags: [
    { category: "technology", tag: "typescript" },
    { category: "seniority", tag: "mid" },
  ],
  upvotes: { count: 3, mine: false },
});

function aBankWhoseRelatedQuestionsAre(answer: () => Response | Promise<Response>): void {
  fakeBank(
    (asked) => aPageOf([], asked),
    (_request, asked) => {
      if (asked.pathname === `/api/questions/${question.id}`) return answersWith({ question });
      if (asked.pathname === `/api/questions/${question.id}/history`) {
        return answersWith({ events: [] });
      }
      if (asked.pathname === `/api/questions/${question.id}/related`) return answer();
      return undefined;
    },
  );
}

function relatedSection(): HTMLElement {
  return screen.getByRole("region", { name: "Related Questions" });
}

/** Waits on the text, which is quick to find, then looks for the link inside the section
 * alone, since searching the whole page by role is slow enough to time out under load. */
async function relatedLink(text: string): Promise<HTMLElement> {
  await screen.findByText(text);
  return within(relatedSection()).getByRole("link", { name: text });
}

describe("a Question's Related Questions", () => {
  it("lists each one as a card with its text, Tags and Upvotes, linking to its page", async () => {
    aBankWhoseRelatedQuestionsAre(() => answersWith({ questions: [related] }));

    renderTheWholeClient(`/questions/${question.id}`);

    const link = await relatedLink(related.text);
    expect(link).toHaveAttribute("href", `/questions/${related.id}`);
    const [card] = within(relatedSection()).getAllByRole("article");
    expect(card).toHaveTextContent("typescript");
    expect(card).toHaveTextContent("mid");
    expect(within(card!).getByText("3 Upvotes")).toBeInTheDocument();
  });

  it("sits below the Answer Notes", async () => {
    aBankWhoseRelatedQuestionsAre(() => answersWith({ questions: [related] }));

    renderTheWholeClient(`/questions/${question.id}`);

    await relatedLink(related.text);
    const answerNotes = screen.getByRole("region", { name: "Answer Notes" });
    expect(
      answerNotes.compareDocumentPosition(relatedSection()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows the Question at once and placeholder cards while the list loads", async () => {
    aBankWhoseRelatedQuestionsAre(() => new Promise<Response>(() => {}));

    renderTheWholeClient(`/questions/${question.id}`);

    expect(await screen.findByRole("heading", { name: question.text })).toBeVisible();
    const status = await screen.findByText("Loading the Related Questions…");
    expect(status).toHaveClass("sr-only");
    const shapes = status.closest('[role="status"]')?.querySelectorAll('[data-slot="skeleton"]');
    expect(shapes?.length).toBeGreaterThan(0);
  });

  it("reports a list that could not be loaded, keeps the Question, and tries again", async () => {
    const answers = [
      refusesWith(500, "internal_error", "Something went wrong on our side."),
      answersWith({ questions: [related] }),
    ];
    aBankWhoseRelatedQuestionsAre(() => answers.shift()!);

    renderTheWholeClient(`/questions/${question.id}`);

    expect(await screen.findByText("The Related Questions could not be loaded")).toBeVisible();
    expect(screen.getByRole("heading", { name: question.text })).toBeVisible();
    expect(screen.getByText(question.answerNotes)).toBeVisible();

    await userEvent.click(within(relatedSection()).getByRole("button", { name: "Try again" }));
    expect(await relatedLink(related.text)).toBeVisible();
  });

  it("hides the whole section when there are none", async () => {
    aBankWhoseRelatedQuestionsAre(() => answersWith({ questions: [] }));

    renderTheWholeClient(`/questions/${question.id}`);

    expect(await screen.findByRole("heading", { name: question.text })).toBeVisible();
    // Wait for the list to have answered before looking for what it left out.
    await vi.waitFor(() =>
      expect(screen.queryByText("Loading the Related Questions…")).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("heading", { name: "Related Questions" })).not.toBeInTheDocument();
  });
});
