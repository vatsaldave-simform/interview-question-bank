import type { PendingQuestion, Question, Viewer } from "@iqb/shared";
import { questionPageSize } from "@/features/questions/question-pages.schema";
import { currentSession, replaceSession } from "@/platform/session";
import { aSignedInAuthor, answersWith, fakeApi, theCategories, type FakeApi } from "./fake-api";

/** How a test answers the question list; `aPageOf` builds the usual answer. */
type AnswerTheList = (asked: URL) => Response | Promise<Response>;

export function aPageOf(questions: Question[], asked: URL): Response {
  return answersWith({
    questions,
    limit: Number(asked.searchParams.get("limit") ?? questionPageSize),
    offset: Number(asked.searchParams.get("offset") ?? 0),
  });
}

/** The Pending queue's answer, which names each Question's author as the API does. */
export function aQueueOf(questions: Question[], asked: URL): Response {
  const { id, email } = aSignedInAuthor.viewer;
  const queued = questions.map((question): PendingQuestion => {
    if (question.authorId !== id) {
      throw new Error(`The fake queue knows no author ${question.authorId}.`);
    }
    return { ...question, author: { id, email } };
  });
  return aPageOf(queued, asked);
}

/** How a test answers any other path. `undefined` leaves it to the usual answer. */
type AnswerTheRest = (
  request: Request,
  asked: URL,
) => Response | undefined | Promise<Response | undefined>;

/**
 * A fake API for a signed-in test: the list answers as the test says, and every other
 * path answers the way the bank would, so a test names only the part it is about.
 */
export function fakeBank(
  answerTheList: AnswerTheList,
  answerTheRest: AnswerTheRest = () => undefined,
): FakeApi {
  return fakeApi(async (request) => {
    const asked = new URL(request.url);
    const answered = await answerTheRest(request, asked);
    if (answered !== undefined) return answered;
    if (asked.pathname === "/api/questions") return answerTheList(asked);
    if (asked.pathname === "/api/questions/pending") return aQueueOf([], asked);
    if (asked.pathname === "/api/questions/own") return aPageOf([], asked);
    // No Related Questions, so the section hides and leaves the page as a test expects it.
    if (asked.pathname.endsWith("/related")) return answersWith({ questions: [] });
    if (asked.pathname === "/api/categories") return answersWith(theCategories);
    if (asked.pathname === "/api/viewers") return answersWith({ viewers: [] });
    if (asked.pathname === "/api/clients") return answersWith({ clients: [] });
    if (asked.pathname === "/api/role-requests") return answersWith({ roleRequests: [] });
    if (asked.pathname === "/api/role-requests/mine") return answersWith({ roleRequests: [] });
    if (asked.pathname === "/api/auth/logout") return new Response(null, { status: 204 });
    if (asked.pathname === "/api/auth/me") {
      const session = currentSession();
      const viewer = session.status === "signed-in" ? session.viewer : aSignedInAuthor.viewer;
      return answersWith({ viewer });
    }
    return answersWith(aSignedInAuthor);
  });
}

/** Serves each Question on its own page with an empty history, and all of them in the list. */
export function aBankHolding(questions: Question[]): FakeApi {
  return fakeBank(
    (asked) => aPageOf(questions, asked),
    (_request, asked) => {
      const one = questions.find(({ id }) => asked.pathname === `/api/questions/${id}`);
      if (one !== undefined) return answersWith({ question: one });
      if (asked.pathname.endsWith("/history")) return answersWith({ events: [] });
      return undefined;
    },
  );
}

/** The list requests the client sent, in order, as URLs a test can read. */
export function listRequests(api: FakeApi): URL[] {
  return api.sent
    .map((request) => new URL(request.url))
    .filter((asked) => asked.pathname === "/api/questions");
}

export function signInAs(viewer: Viewer = aSignedInAuthor.viewer): void {
  replaceSession({ status: "signed-in", accessToken: aSignedInAuthor.accessToken, viewer });
}
