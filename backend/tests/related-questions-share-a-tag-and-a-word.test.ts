import type { PublicationState, QuestionTag, Viewer } from "@iqb/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedClient } from "../src/features/clients/clients.seed.ts";
import { findQuestionsRelatedToVisibleQuestion } from "../src/features/questions/questions.repository.ts";
import type { Database } from "../src/platform/database.ts";
import {
  aViewer,
  clientIdNamed,
  resetTheQuestions,
  seedTheBank,
  viewerByRole,
} from "./helpers/question-bank.ts";
import { createTestDatabase } from "./helpers/test-database.ts";

// The words here are made up, so nothing in the seeded bank shares them by chance.
describe("the Related Questions of a Question", () => {
  let database: Database;

  beforeAll(async () => {
    database = createTestDatabase();
    await seedTheBank(database);
  });
  beforeEach(async () => {
    await resetTheQuestions(database);
  });
  afterAll(async () => {
    await database.$disconnect();
  });

  async function related(id: string, asking?: Viewer): Promise<string[]> {
    const viewer = asking ?? (await viewerByRole(database, "reviewer"));
    const found = await findQuestionsRelatedToVisibleQuestion(database, viewer, id);
    if (found === null) throw new Error("The Question on the page was not Visible.");
    return found.map((question) => question.id);
  }

  async function aQuestion(
    text: string,
    {
      state = "published",
      tags = [],
      answerNotes = "Only here to be compared against.",
      createdAt,
      id,
    }: {
      id?: string;
      state?: PublicationState;
      tags?: readonly QuestionTag[];
      answerNotes?: string;
      createdAt?: Date;
    } = {},
  ): Promise<string> {
    const author = await viewerByRole(database, "author");
    const tagIds = await Promise.all(
      tags.map(async ({ category, tag }) => {
        const row = await database.tag.findFirstOrThrow({
          where: { value: tag, category: { name: category } },
          select: { id: true },
        });
        return row.id;
      }),
    );
    const question = await database.question.create({
      data: {
        ...(id === undefined ? {} : { id }),
        text,
        answerNotes,
        authorId: author.id,
        publicationState: state,
        provenance: "original",
        ...(createdAt === undefined ? {} : { createdAt }),
        tags: { create: tagIds.map((tagId) => ({ tagId })) },
      },
      select: { id: true },
    });
    return question.id;
  }

  it("lists a Published Question that shares a subject word", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");
    const sharing = await aQuestion("Why would a quokka float?");

    expect(await related(onThePage)).toEqual([sharing]);
  });

  it("lists only Published Questions, even to a Reviewer", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");
    const published = await aQuestion("Why would a quokka float?");
    await aQuestion("Where does a quokka sleep?", { state: "pending" });
    await aQuestion("When does a quokka eat?", { state: "rejected" });

    expect(await related(onThePage)).toEqual([published]);
  });

  it("leaves out an Author's own Pending Question, though they may see it", async () => {
    const author = await viewerByRole(database, "author");
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");
    const published = await aQuestion("Why would a quokka float?");
    await aQuestion("Where does a quokka sleep?", { state: "pending" });

    expect(await related(onThePage, author)).toEqual([published]);
  });

  it("lists a Question that names a Client to a Viewer of any role", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");
    const namingAClient = await aQuestion("Why would a quokka float?");
    const clientId = await clientIdNamed(database, seedClient.name);
    await database.questionClient.create({ data: { questionId: namingAClient, clientId } });

    expect(await related(onThePage, await aViewer(database, "author"))).toEqual([namingAClient]);
  });

  it("lists Published Questions on the page of a Pending or Rejected Question too", async () => {
    const pending = await aQuestion("How does a quokka hold its zeppelin?", { state: "pending" });
    const rejected = await aQuestion("Can a quokka steer a zeppelin?", { state: "rejected" });
    const published = await aQuestion("Why would a quokka float?");

    expect(await related(pending)).toEqual([published]);
    expect(await related(rejected)).toEqual([published]);
  });

  it("leaves out the Question on the page", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");

    expect(await related(onThePage)).toEqual([]);
  });

  it("lists only Questions sharing a technology Tag, when the Question on the page has one", async () => {
    const react = { category: "technology", tag: "react" } as const;
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?", { tags: [react] });
    const sameTechnology = await aQuestion("Why would a quokka float?", {
      tags: [react, { category: "technology", tag: "python" }],
    });
    await aQuestion("Where does a quokka sleep?", {
      tags: [{ category: "technology", tag: "python" }],
    });
    await aQuestion("When does a quokka eat?");

    expect(await related(onThePage)).toEqual([sameTechnology]);
  });

  it("skips the technology Tag condition when the Question on the page has none", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");
    const withATechnology = await aQuestion("Why would a quokka float?", {
      tags: [{ category: "technology", tag: "python" }],
      createdAt: new Date("2026-01-02"),
    });
    const withNone = await aQuestion("Where does a quokka sleep?", {
      createdAt: new Date("2026-01-01"),
    });

    expect(await related(onThePage)).toEqual([withATechnology, withNone]);
  });

  it("does not count a shared seniority or question type Tag as a shared technology", async () => {
    const senior = { category: "seniority", tag: "senior" } as const;
    const conceptual = { category: "question-type", tag: "conceptual" } as const;
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?", {
      tags: [{ category: "technology", tag: "react" }, senior, conceptual],
    });
    await aQuestion("Why would a quokka float?", {
      tags: [{ category: "technology", tag: "python" }, senior, conceptual],
    });

    expect(await related(onThePage)).toEqual([]);
  });

  it("skips the condition for a Question carrying only seniority and question type Tags", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?", {
      tags: [
        { category: "seniority", tag: "senior" },
        { category: "question-type", tag: "conceptual" },
      ],
    });
    const sharing = await aQuestion("Why would a quokka float?", {
      tags: [
        { category: "seniority", tag: "junior" },
        { category: "question-type", tag: "practical" },
      ],
    });

    expect(await related(onThePage)).toEqual([sharing]);
  });

  it("leaves out a Question sharing a technology Tag but no subject word", async () => {
    const react = { category: "technology", tag: "react" } as const;
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?", { tags: [react] });
    await aQuestion("Why would a platypus float?", { tags: [react] });

    expect(await related(onThePage)).toEqual([]);
  });

  it("does not count the words a Question is asked with as shared", async () => {
    const onThePage = await aQuestion("Explain and describe the quokka.");
    await aQuestion("Explain and describe the platypus.");

    expect(await related(onThePage)).toEqual([]);
  });

  it("lists nothing for a Question with no subject words", async () => {
    const onThePage = await aQuestion("What is it?");
    await aQuestion("Explain what it is.");

    expect(await related(onThePage)).toEqual([]);
  });

  it("finds a shared word in the other Question's Answer Notes", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");
    const inItsNotes = await aQuestion("Why would a platypus float?", {
      answerNotes: "Compare it with a quokka.",
    });

    expect(await related(onThePage)).toEqual([inItsNotes]);
  });

  it("takes subject words from the page Question's text, not its Answer Notes", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?", {
      answerNotes: "Compare it with a platypus.",
    });
    await aQuestion("Why would a platypus float?");

    expect(await related(onThePage)).toEqual([]);
  });

  it("orders by most shared words, then newest, then id", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin near a wombat?");
    const sameDay = new Date("2026-01-01");
    const lowerId = await aQuestion("Why would a quokka float?", {
      id: "c0000000-0000-4000-8000-000000000001",
      createdAt: sameDay,
    });
    const higherId = await aQuestion("Why would a zeppelin float?", {
      id: "c0000000-0000-4000-8000-000000000002",
      createdAt: sameDay,
    });
    const newer = await aQuestion("Why would a wombat float?", {
      createdAt: new Date("2026-03-01"),
    });
    const moreShared = await aQuestion("Can a quokka steer a zeppelin?", {
      createdAt: new Date("2025-01-01"),
    });

    expect(await related(onThePage)).toEqual([moreShared, newer, higherId, lowerId]);
  });

  it("lists at most 5", async () => {
    const onThePage = await aQuestion("How does a quokka hold its zeppelin?");
    const newestFive = [];
    for (let day = 10; day >= 1; day -= 1) {
      const id = await aQuestion(`Why would quokka number ${day} float?`, {
        createdAt: new Date(2026, 0, day),
      });
      if (day > 5) newestFive.push(id);
    }

    expect(await related(onThePage)).toEqual(newestFive);
  });

  it("answers null for a Question the Viewer may not see", async () => {
    const pending = await aQuestion("How does a quokka hold its zeppelin?", { state: "pending" });
    await aQuestion("Why would a quokka float?");
    const anotherAuthor = await aViewer(database, "author");

    expect(
      await findQuestionsRelatedToVisibleQuestion(database, anotherAuthor, pending),
    ).toBeNull();
  });
});
