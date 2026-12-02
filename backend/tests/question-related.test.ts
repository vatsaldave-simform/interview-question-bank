import { relatedQuestionsResponseSchema, type Question } from "@iqb/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { logIn, logInAsAnother, seededViewer } from "./helpers/auth.ts";
import {
  addAQuestion,
  postReviewAct,
  resetTheQuestions,
  seedTheBank,
  seededQuestionIds,
  unknownQuestionId,
} from "./helpers/question-bank.ts";
import { startTestApi, statusAndBody, type TestApi } from "./helpers/test-api.ts";

function getRelated(api: TestApi, id: string, token: string): Promise<Response> {
  return api.request(`/api/questions/${id}/related`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

/** A Question the Viewer may not see answers exactly as one that does not exist, so the list
 * cannot tell anyone it is there (ADR-0002). */
describe("the Related Questions of a Question, over HTTP", () => {
  let api: TestApi;
  /** Author of every seeded Question. */
  let authorToken: string;
  let otherAuthorToken: string;
  let reviewerToken: string;

  beforeAll(async () => {
    api = await startTestApi();
    await seedTheBank(api.database);
    authorToken = await logIn(api, seededViewer("author"));
    otherAuthorToken = await logInAsAnother(api, "author");
    reviewerToken = await logIn(api, seededViewer("reviewer"));
  });
  beforeEach(async () => {
    await resetTheQuestions(api.database);
  });
  afterAll(async () => {
    await api.stop();
  });

  /** Added by the seeded Author and Published by the Reviewer, as a real Question gets there. */
  async function aPublishedQuestion(text: string): Promise<string> {
    const id = await addAQuestion(api, { text }, authorToken);
    const published = await postReviewAct(api, id, "publish", reviewerToken);
    if (published.status !== 200) throw new Error(`Publishing failed: ${published.status}.`);
    return id;
  }

  async function relatedTo(id: string, token: string): Promise<Question[]> {
    const response = await getRelated(api, id, token);
    if (response.status !== 200) throw new Error(`Answered ${await statusAndBody(response)}.`);
    return relatedQuestionsResponseSchema.parse(await response.json()).questions;
  }

  it("lists each Related Question with its Upvotes, read beside the list", async () => {
    const onThePage = await aPublishedQuestion("How does a quokka hold its zeppelin?");
    const sharing = await aPublishedQuestion("Why would a quokka float?");

    const questions = await relatedTo(onThePage, otherAuthorToken);

    expect(questions.map((question) => question.id)).toEqual([sharing]);
    // Publishing gives the Author's own Upvote (ADR-0053).
    expect(questions[0]?.upvotes).toEqual({ count: 1, mine: false });
  });

  it("answers an empty list for a Question with no Related Questions", async () => {
    const alone = await aPublishedQuestion("How does a quokka hold its zeppelin?");

    expect(await relatedTo(alone, otherAuthorToken)).toEqual([]);
  });

  async function looksLikeNothingThere(id: string, token: string): Promise<void> {
    const hidden = await getRelated(api, id, token);
    const nothing = await getRelated(api, unknownQuestionId, token);

    expect(await statusAndBody(hidden)).toBe(await statusAndBody(nothing));
    expect(hidden.status).toBe(404);
  }

  it("answers another Author asking about a Pending Question as if it were not there", async () => {
    await looksLikeNothingThere(seededQuestionIds.aboutDisagreeing, otherAuthorToken);
  });

  it("answers another Author asking about a Rejected Question the same way", async () => {
    await looksLikeNothingThere(seededQuestionIds.aboutTwoPlusTwo, otherAuthorToken);
  });

  it("answers an id that is not a uuid as one that names nothing", async () => {
    const malformed = await getRelated(api, "not-a-uuid", authorToken);
    const unknown = await getRelated(api, unknownQuestionId, authorToken);

    expect(await statusAndBody(malformed)).toBe(await statusAndBody(unknown));
    expect(malformed.status).toBe(404);
  });

  it("really is refusing a list that somebody else can read", async () => {
    // Without this, the 404s above would be satisfied by a Question nobody can reach.
    const refused = await getRelated(api, seededQuestionIds.aboutDisagreeing, otherAuthorToken);
    const allowed = await getRelated(api, seededQuestionIds.aboutDisagreeing, authorToken);

    expect(refused.status).toBe(404);
    expect(allowed.status).toBe(200);
  });
});
